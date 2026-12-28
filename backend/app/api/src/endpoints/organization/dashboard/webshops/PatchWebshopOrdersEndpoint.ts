import type {
    AutoEncoderPatchType,
    Data,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import {
    ArrayDecoder,
    PatchableArray,
    PatchableArrayDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import {
    BalanceItem,
    BalanceItemPayment,
    Order,
    Payment,
    Webshop,
    WebshopCounter,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    AuditLogSource,
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    PrivateOrder,
    TranslatedString,
    Webshop as WebshopStruct,
    WebshopTicketType,
} from '@stamhoofd/structures';

import { Context } from '../../../../helpers/Context.js';
import { clearOrderReservations } from '../../../../helpers/clearOrderReservations.js';
import { ServiceFeeHelper } from '../../../../helpers/ServiceFeeHelper.js';
import { AuditLogService } from '../../../../services/AuditLogService.js';
import { BalanceItemService } from '../../../../services/BalanceItemService.js';
import { OrderDeletionService } from '../../../../services/OrderDeletionService.js';
import { OrderService } from '../../../../services/OrderService.js';
import { PaymentService } from '../../../../services/PaymentService.js';
import {
    shouldReserveUitpasNumbers,
    UitpasService,
} from '../../../../services/uitpas/UitpasService.js';
import { Formatter } from '@stamhoofd/utility';

type Params = { id: string };
type Query = undefined;
type Body = AutoEncoderPatchType<PrivateOrder>[] | PatchableArrayAutoEncoder<PrivateOrder>;
type ResponseBody = PrivateOrder[];

class VersionSpecificDecoder<A, B> implements Decoder<A | B> {
    oldDecoder: Decoder<A>;
    version: number;
    newerDecoder: Decoder<B>;

    constructor(oldDecoder: Decoder<A>, version: number, newerDecoder: Decoder<B>) {
        this.oldDecoder = oldDecoder;
        this.version = version;
        this.newerDecoder = newerDecoder;
    }

    decode(data: Data): A | B {
        // Set the version of the decoding context of "data"
        const v = data.context.version;

        if (v >= this.version) {
            return this.newerDecoder.decode(data);
        }

        return this.oldDecoder.decode(data);
    }
}

export class PatchWebshopOrdersEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new VersionSpecificDecoder(
        // Before version 159, accept an array of patches
        new ArrayDecoder(PrivateOrder.patchType() as Decoder<AutoEncoderPatchType<PrivateOrder>>),
        159,
        // After or at version 159, accept a patchable array
        new PatchableArrayDecoder(
            PrivateOrder as Decoder<PrivateOrder>,
            PrivateOrder.patchType() as Decoder<AutoEncoderPatchType<PrivateOrder>>,
            StringDecoder,
        ),
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/webshop/@id/orders', { id: String });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        const { user } = await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (!(await Context.auth.hasSomeAccess(organization.id))) {
            throw Context.auth.error();
        }

        let body: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();

        // Migrate old syntax
        if (Array.isArray(request.body)) {
            for (const p of request.body) {
                body.addPatch(p);
            }
        } else {
            body = request.body;
        }

        if (body.changes.length === 0) {
            return new Response([]);
        }

        let clearNumbers = false;

        // Need to happen in the queue because we are updating the webshop stock
        const orders = await QueueHandler.schedule({
            queue: 'webshop-stock',
            id: request.params.id,
            handler: async () => {
                const webshop = await Webshop.getByID(request.params.id);
                if (
                    !webshop ||
                    !(await Context.auth.canAccessWebshop(webshop, PermissionLevel.Write))
                ) {
                    throw Context.auth.notFoundOrNoAccess();
                }

                const orders =
                    body.getPatches().length > 0
                        ? await Order.where({
                              webshopId: webshop.id,
                              id: {
                                  sign: 'IN',
                                  value: body.getPatches().map((o) => o.id),
                              },
                          })
                        : [];

                // We use a getter because we need to have an up to date webshop struct
                // otherwise we won't validate orders on the latest webshop with the latest stock information
                const webshopGetter = {
                    get struct() {
                        return WebshopStruct.create(webshop);
                    },
                };

                // TODO: handle order creation here
                for (const put of body.getPuts()) {
                    const struct = put.put;
                    const model = new Order();
                    model.webshopId = webshop.id;
                    model.organizationId = webshop.organizationId;
                    model.status = struct.status;
                    model.data = struct.data;

                    // Manually created orders have no customer request language, so use the webshop's
                    // default language for any future emails to this order.
                    model.consumerLanguage =
                        webshop.meta.defaultLanguage ?? organization.language ?? $getLanguage();

                    // For now, we don't invalidate tickets, because they will get invalidated at scan time (the order status is checked)
                    // This allows you to revalidate a ticket without needing to generate a new one (e.g. when accidentally canceling an order)
                    // -> the user doesn't need to download the ticket again
                    // + added benefit: we can inform the user that the ticket was canceled, instead of throwing an 'invalid ticket' error

                    if (model.status === OrderStatus.Deleted) {
                        model.data.removePersonalData();
                    }

                    const order = model.setRelation(
                        Order.webshop,
                        webshop.setRelation(Webshop.organization, organization),
                    );

                    clearOrderReservations(order.data);

                    // TODO: validate before updating stock
                    order.data.validate(
                        webshopGetter.struct,
                        organization.meta,
                        request.i18n,
                        true,
                    );
                    order.data.cart = await UitpasService.validateCart(
                        organization.id,
                        webshop.id,
                        order.data.cart,
                    );

                    try {
                        await order.updateStock(null, true);
                        const totalPrice = order.data.totalPrice;

                        if (totalPrice === 0) {
                            // Force unknown payment method
                            order.data.paymentMethod = PaymentMethod.Unknown;

                            // Mark this order as paid
                            await OrderService.markPaid(order, null, organization, webshop);
                            await order.save();
                        } else {
                            Context.assertNotImpersonating();
                            const payment = new Payment();
                            payment.organizationId = organization.id;
                            payment.method = struct.data.paymentMethod;

                            // quick throw to prevent payment from being saved
                            if (payment.method === PaymentMethod.Transfer) {
                                // will throw if iban is missing
                                order.getTransferSettings({ shouldThrowIfNoIban: true });
                            }

                            payment.status = PaymentStatus.Created;
                            payment.price = totalPrice;
                            PaymentService.roundPayment(payment);
                            payment.paidAt = null;
                            payment.adminUserId = user.id;
                            payment.customer = order.data.customer.toPaymentCustomer();

                            // Determine the payment provider (always null because no online payments here)
                            payment.provider = null;

                            if (!webshop.meta.noServiceFees) {
                                await ServiceFeeHelper.setServiceFee(
                                    payment,
                                    organization,
                                    webshop.meta.ticketType === WebshopTicketType.None
                                        ? 'webshop'
                                        : 'tickets',
                                    order.data.cart.items.flatMap((i) =>
                                        i.calculatedPrices.map((p) => p.discountedPrice),
                                    ),
                                );
                            }
                            await ServiceFeeHelper.setTransferFee({
                                payment,
                                organization,
                                stripeAccount: null,
                            });
                            await payment.save();

                            order.paymentId = payment.id;
                            order.setRelation(Order.payment, payment);

                            // Save order because we need the id
                            await order.save();

                            // Create balance item
                            const balanceItem = new BalanceItem();
                            balanceItem.orderId = order.id;
                            balanceItem.type = BalanceItemType.Order;
                            balanceItem.unitPrice = totalPrice;
                            balanceItem.name = webshop.meta.name;
                            balanceItem.pricePaid = 0;
                            balanceItem.organizationId = organization.id;
                            balanceItem.status = BalanceItemStatus.Due;
                            balanceItem.relations = new Map([
                                [
                                    BalanceItemRelationType.Webshop,
                                    BalanceItemRelation.create({
                                        id: webshop.id,
                                        name: new TranslatedString(webshop.meta.name),
                                    }),
                                ],
                            ]);
                            await balanceItem.save();

                            // Create one balance item payment to pay it in one payment
                            const balanceItemPayment = new BalanceItemPayment();
                            balanceItemPayment.balanceItemId = balanceItem.id;
                            balanceItemPayment.paymentId = payment.id;
                            balanceItemPayment.organizationId = payment.organizationId;
                            balanceItemPayment.price = balanceItem.price;
                            await balanceItemPayment.save();

                            if (payment.method === PaymentMethod.Transfer) {
                                await OrderService.markValid(order, payment, []);
                                await payment.save();
                                await order.save();
                            } else if (payment.method === PaymentMethod.PointOfSale) {
                                // Not really paid, but needed to create the tickets if needed
                                await OrderService.markPaid(order, payment, organization, webshop);
                                await payment.save();
                                await order.save();
                            } else {
                                throw new Error('Unsupported payment method');
                            }

                            balanceItem.name = order.generateBalanceDescription(webshop);
                            await balanceItem.save();

                            // Update the cached pricePending of the balance item, so the unresolved payment is visible
                            await BalanceItemService.updatePaidAndPending([balanceItem]);
                        }
                    } catch (e) {
                        await order.deleteOrderBecauseOfCreationError();
                        throw e;
                    }

                    orders.push(order);
                }

                for (const patch of body.getPatches()) {
                    const model = orders.find((p) => p.id === patch.id);
                    if (!model) {
                        throw new SimpleError({
                            code: 'not_found',
                            message: 'Order with id ' + patch.id + ' does not exist',
                        });
                    }
                    const previousToPay = model.totalToPay;
                    const previousStatus = model.status;

                    const shouldReserveBefore = shouldReserveUitpasNumbers(model.status);

                    model.status = patch.status ?? model.status;

                    // For now, we don't invalidate tickets, because they will get invalidated at scan time (the order status is checked)
                    // This allows you to revalidate a ticket without needing to generate a new one (e.g. when accidentally canceling an order)
                    // -> the user doesn't need to download the ticket again
                    // + added benefit: we can inform the user that the ticket was canceled, instead of throwing an 'invalid ticket' error

                    const previousData = model.data.clone();
                    if (patch.data) {
                        model.data.patchOrPut(patch.data);
                        if (model.status !== OrderStatus.Deleted) {
                            const usedCodes = model.data.discountCodes.map((c) => c.code);
                            const uniqueCodes = Formatter.uniqueArray(usedCodes);
                            if (uniqueCodes.length !== usedCodes.length) {
                                // Duplicate code usage is not allowed
                                throw new SimpleError({
                                    code: 'duplicate_codes',
                                    message: 'Duplicate usage of discount codes',
                                    human: $t('%w7'),
                                    field: 'cart.discountCodes',
                                });
                            }

                            // Make sure all data is up to date and validated (= possible corrections happen here too)
                            model.data.validate(
                                webshopGetter.struct,
                                organization.meta,
                                request.i18n,
                                true,
                            );
                        }
                    }

                    if (
                        (patch.data || !shouldReserveBefore) &&
                        shouldReserveUitpasNumbers(model.status)
                    ) {
                        model.data.cart = await UitpasService.validateCart(
                            organization.id,
                            webshop.id,
                            model.data.cart,
                            model.id,
                            { replaceOutdatedTariffs: !!patch.data },
                        );
                        if (patch.data) {
                            // The tariff of UiTPAS can differ from the estimate
                            model.data.update(webshopGetter.struct);
                        }
                    }

                    if (model.status === OrderStatus.Deleted) {
                        model.data.removePersonalData();

                        if (model.number !== null) {
                            model.number = OrderService.createDeletedNumber();
                        }
                        clearNumbers = true;
                    }

                    if (model.status === OrderStatus.Deleted) {
                        // The balance items are updated after the queue, see below
                        model.markUpdated();
                    } else if (model.status === OrderStatus.Canceled) {
                        model.markUpdated();
                        await BalanceItem.deleteForDeletedOrders([model.id]);
                    } else {
                        if (
                            previousStatus === OrderStatus.Canceled ||
                            previousStatus === OrderStatus.Deleted
                        ) {
                            model.markUpdated();
                            // Undo deletion
                            await BalanceItem.undoForDeletedOrders([model.id]);
                        }
                    }

                    // Update balance item prices for this order if price has changed.
                    // The balance items of a deleted order are updated after the queue instead.
                    if (
                        model.status !== OrderStatus.Deleted &&
                        previousToPay !== model.totalToPay
                    ) {
                        const items = await BalanceItem.where({ orderId: model.id });
                        if (items.length >= 1) {
                            model.markUpdated();

                            const paidItem =
                                items.find(
                                    (i) => i.status === BalanceItemStatus.Due && i.pricePaid !== 0,
                                ) ?? items[0];

                            BalanceItemService.setFullOrderPrice(paidItem, model);

                            if (model.isDue) {
                                paidItem.status = BalanceItemStatus.Due;
                            } else {
                                paidItem.status = BalanceItemStatus.Canceled;
                            }
                            // Never put the random number a deleted order got in the name
                            if (!OrderService.hasDeletedNumber(model)) {
                                paidItem.name = model.generateBalanceDescription(webshop);
                            }
                            await paidItem.save();

                            // Zero out the other items
                            const otherItems = items.filter((i) => i.id !== paidItem.id);
                            await BalanceItem.deleteItems(otherItems);

                            // priceOpen is only updated by this query
                            await BalanceItemService.updatePaidAndPending(items);
                        } else if (items.length === 0 && model.totalToPay > 0) {
                            model.markUpdated();
                            const balanceItem = new BalanceItem();
                            balanceItem.orderId = model.id;
                            balanceItem.type = BalanceItemType.Order;
                            balanceItem.unitPrice = model.data.totalPrice;
                            balanceItem.amount = 1;
                            balanceItem.status = BalanceItemStatus.Due;
                            balanceItem.name = model.generateBalanceDescription(webshop);
                            balanceItem.pricePaid = 0;
                            balanceItem.organizationId = organization.id;
                            balanceItem.relations = new Map([
                                [
                                    BalanceItemRelationType.Webshop,
                                    BalanceItemRelation.create({
                                        id: webshop.id,
                                        name: new TranslatedString(webshop.meta.name),
                                    }),
                                ],
                            ]);
                            await balanceItem.save();
                        }
                    }

                    await AuditLogService.setContext(
                        { source: AuditLogSource.System },
                        async () => {
                            await model
                                .setRelation(Order.webshop, webshop)
                                .updateStock(previousData, true);
                            await model.setRelation(Order.webshop, webshop).updateTickets();
                        },
                    );
                    await model.save();
                }

                const mapped = orders.map((order) => order.setRelation(Order.webshop, webshop));
                return mapped;
            },
        });

        // Payment updates run in the payments queue, which can take the webshop-stock queue in turn.
        // Running them inside the webshop-stock queue above could deadlock.
        // This runs again on every patch of a deleted order, so a failed attempt is retried.
        for (const order of orders) {
            if (order.status === OrderStatus.Deleted) {
                await OrderDeletionService.updateBalanceForDeletedOrder(order, organization);
            }
        }

        if (clearNumbers) {
            await WebshopCounter.resetNumbers(request.params.id);
        }

        return new Response(await Order.getPrivateStructures(orders));
    }
}
