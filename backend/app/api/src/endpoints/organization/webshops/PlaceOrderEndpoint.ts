import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { isSimpleError, SimpleError } from '@stamhoofd/common-errors';
import { I18n } from '@stamhoofd/backend-i18n';
import { Email } from '@stamhoofd/email';
import {
    BalanceItem,
    BalanceItemPayment,
    MolliePayment,
    Order,
    PayconiqPayment,
    Payment,
    RateLimiter,
    Webshop,
    WebshopDiscountCode,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import {
    AuditLogSource,
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    OrderData,
    OrderResponse,
    Order as OrderStruct,
    PaymentCustomer,
    PaymentMethod,
    PaymentMethodHelper,
    PaymentProvider,
    PaymentStatus,
    Payment as PaymentStruct,
    TranslatedString,
    Version,
    Webshop as WebshopStruct,
    WebshopTicketType,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { BuckarooHelper } from '../../../helpers/BuckarooHelper.js';
import { recordWebshopCheckout } from '../../../helpers/CheckoutMetrics.js';
import { Context } from '../../../helpers/Context.js';
import { clearOrderReservations } from '../../../helpers/clearOrderReservations.js';
import { ServiceFeeHelper } from '../../../helpers/ServiceFeeHelper.js';
import { StripeHelper } from '../../../helpers/StripeHelper.js';
import { AuditLogService } from '../../../services/AuditLogService.js';
import { BalanceItemService } from '../../../services/BalanceItemService.js';
import { MollieService } from '../../../services/MollieService.js';
import { OrderService } from '../../../services/OrderService.js';
import { PaymentService } from '../../../services/PaymentService.js';
import { uitpasNumberIPLimiter } from '../../../services/uitpas/uitpasNumberLimiter.js';
import { UitpasService } from '../../../services/uitpas/UitpasService.js';
import { WebshopCustomerService } from '../../../services/WebshopCustomerService.js';
import { WebshopAuthHelper } from './WebshopAuthHelper.js';

type Params = { id: string };
type Query = undefined;
type Body = OrderData;
type ResponseBody = OrderResponse;

export const demoOrderLimiter = new RateLimiter({
    limits: [
        {
            // Max 10 per hour
            limit: STAMHOOFD.environment === 'development' ? 100 : 10,
            duration: 60 * 1000 * 60,
        },
        {
            // Max 20 a day
            limit: STAMHOOFD.environment === 'development' ? 1000 : 20,
            duration: 24 * 60 * 1000 * 60,
        },
    ],
});

/**
 * Stops scripts that place the same order many times in a row. Orders created by admins
 * in the dashboard use another endpoint and are not limited.
 *
 * The key is the email address as sent, before validation. A script that sends a different
 * email address every time is not stopped, also not when the webshop discards the address.
 */
export const customerOrderLimiter = new RateLimiter({
    limits: [
        {
            limit: 50,
            duration: 60 * 60 * 1000,
        },
    ],
});

function trackCustomerOrder(webshopId: string, request: DecodedRequest<Params, Query, Body>) {
    // A signed in user's email address replaces the one in the order, so count that one
    const email = (Context.user?.email ?? request.body.customer.email).trim().toLowerCase();
    const customerKey = email ? 'email:' + email : 'ip:' + request.request.getIP();

    try {
        customerOrderLimiter.track(webshopId + '/' + customerKey);
    } catch (e) {
        if (!isSimpleError(e) || e.code !== 'rate_limit') {
            throw e;
        }
        const retryAfter = (e.meta as { retryAfter?: number } | undefined)?.retryAfter ?? 60;
        throw new SimpleError({
            code: 'too_many_orders',
            message: 'Too many orders placed by the same customer',
            human: $t('%a7b', { minutes: Math.max(1, Math.ceil(retryAfter / 60)).toString() }),
            statusCode: 429,
        });
    }
}

/**
 * Allow to add, patch and delete multiple members simultaneously, which is needed in order to sync relational data that is saved encrypted in multiple members (e.g. parents)
 */
export class PlaceOrderEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = OrderData as Decoder<OrderData>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/webshop/@id/order', { id: String });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    @recordWebshopCheckout
    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        const organization = await Context.setOrganizationScope();

        // Before the stock queue, so rejected requests don't delay other customers
        await Context.optionalAuthenticate();
        trackCustomerOrder(request.params.id, request);
        uitpasNumberIPLimiter.track(
            request.request.getIP(),
            request.body.cart.items.reduce((total, item) => total + item.uitpasNumbers.length, 0),
        );

        // Read + validate + update stock in one go, to prevent race conditions
        const { webshop, order } = await QueueHandler.schedule({
            queue: 'webshop-stock',
            id: request.params.id,
            handler: async () => {
                const usedCodes = request.body.discountCodes.map((c) => c.code);
                const uniqueCodes = Formatter.uniqueArray(usedCodes);

                // At the same time, so the other customers in the queue don't have to wait for it
                const [webshopWithoutOrganization, orderedAmounts, activeCodes] = await Promise.all(
                    [
                        Webshop.getByID(request.params.id),
                        WebshopCustomerService.getOrderedAmounts(request.params.id, Context.user),
                        WebshopDiscountCode.getActiveCodes(request.params.id, uniqueCodes),
                    ],
                );
                if (
                    !webshopWithoutOrganization ||
                    webshopWithoutOrganization.organizationId !== organization.id
                ) {
                    throw new SimpleError({
                        code: 'not_found',
                        message: 'Webshop not found',
                        human: $t('%FX'),
                    });
                }

                // const organization = (await Organization.getByID(webshopWithoutOrganization.organizationId))!
                const webshop = webshopWithoutOrganization.setRelation(
                    Webshop.organization,
                    organization,
                );
                WebshopAuthHelper.assertAuthenticatedForWebshop(webshop);

                // For non paid organizations, the limit is 10
                if (!organization.meta.packages.isPaid && STAMHOOFD.environment !== 'test') {
                    const limiter = demoOrderLimiter;

                    try {
                        limiter.track(organization.id, 1);
                    } catch (e) {
                        Email.sendWebmaster({
                            subject: '[Limiet] Limiet bereikt voor aantal bestellingen',
                            text:
                                'Beste, \nDe limiet werd bereikt voor het aantal bestellingen per dag. \nVereniging: ' +
                                organization.id +
                                ' (' +
                                organization.name +
                                ')' +
                                '\n\n' +
                                e.message +
                                '\n\nStamhoofd',
                        });

                        throw new SimpleError({
                            code: 'too_many_emails_period',
                            message: 'Too many e-mails limited',
                            human: $t('%w6'),
                            field: 'recipients',
                        });
                    }
                }

                let webshopStruct = WebshopStruct.create(webshop);
                webshopStruct.orderedAmounts = webshop.meta.countsEarlierOrders
                    ? orderedAmounts
                    : [];

                if (uniqueCodes.length !== usedCodes.length) {
                    // Duplicate code usage is not allowed
                    throw new SimpleError({
                        code: 'duplicate_codes',
                        message: 'Duplicate usage of discount codes',
                        human: $t('%w7'),
                        field: 'cart.discountCodes',
                    });
                }
                let reservedCodeIds: string[] = [];
                if (uniqueCodes.length > 0) {
                    // Update them
                    const codeModels = activeCodes.filter((c) =>
                        WebshopCustomerService.canUseDiscountCode(webshop, c, Context.user),
                    );

                    if (codeModels.length !== uniqueCodes.length) {
                        throw new SimpleError({
                            code: 'invalid_code',
                            message: 'Invalid discount code',
                            human: $t('%w8'),
                            field: 'cart.discountCodes',
                        });
                    }
                    request.body.discountCodes = codeModels.map((c) => c.getStructure());
                    reservedCodeIds = codeModels
                        .filter((c) => WebshopCustomerService.isReserved(webshop, c))
                        .map((c) => c.id);
                    webshopStruct = webshopStruct.withUnlockedProducts(request.body.discountCodes);
                }

                clearOrderReservations(request.body);
                request.body.validate(
                    webshopStruct,
                    organization.meta,
                    request.i18n,
                    false,
                    Context.user?.getStructure(),
                );
                request.body.update(webshopStruct);
                WebshopCustomerService.removeUnusedCodes(
                    webshop,
                    webshopStruct,
                    request.body,
                    reservedCodeIds,
                );

                request.body.cart = await UitpasService.validateCart(
                    organization.id,
                    webshop.id,
                    request.body.cart,
                );

                const order = new Order().setRelation(Order.webshop, webshop);
                order.data = request.body; // TODO: validate

                // Store the language the customer used while placing the order, so future emails to
                // this order are rendered in the same language. Fall back to the webshop's default
                // language when it can't be determined from the request.
                const consumerLanguage =
                    I18n.getLanguageFromRequest(request) ??
                    webshop.meta.defaultLanguage ??
                    organization.language ??
                    $getLanguage();
                order.consumerLanguage = consumerLanguage;

                order.organizationId = organization.id;
                order.createdAt = new Date();
                order.createdAt.setMilliseconds(0);
                order.userId = Context.user?.id ?? null;

                // Always reserve the stock
                await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
                    await order.updateStock(null, true);
                });

                await order.save();

                return { webshop, order, organization };
            },
        });

        // The order now is valid, the stock is reserved for now (until the payment fails or expires)
        let totalPrice = request.body.totalPrice;

        if (totalPrice % 100 !== 0) {
            throw new SimpleError({
                code: 'more_than_2_decimal_places',
                message:
                    'Unexpected total price. The total price should be rounded to maximum 2 decimal places',
            });
        }

        try {
            if (totalPrice === 0) {
                // Force unknown payment method
                order.data.paymentMethod = PaymentMethod.Unknown;

                // Mark this order as paid
                await OrderService.markPaid(order, null, organization, webshop);
                await order.save();
            } else {
                const payment = new Payment();
                payment.organizationId = organization.id;
                payment.method = request.body.paymentMethod;
                payment.status = PaymentStatus.Created;
                payment.price = totalPrice;
                PaymentService.roundPayment(payment);
                totalPrice = payment.price;
                payment.paidAt = null;
                payment.customer = PaymentCustomer.create({
                    firstName: request.body.customer.firstName,
                    lastName: request.body.customer.lastName,
                    email: request.body.customer.email,
                });

                // Determine the payment provider
                // Throws if invalid
                const { provider, stripeAccount } = await organization.getPaymentProviderFor(
                    payment.method,
                    null,
                    webshop.privateMeta.paymentConfiguration,
                );
                payment.provider = provider;
                payment.stripeAccountId = stripeAccount?.id ?? null;

                if (!webshop.meta.noServiceFees) {
                    await ServiceFeeHelper.setServiceFee(
                        payment,
                        organization,
                        webshop.meta.ticketType === WebshopTicketType.None ? 'webshop' : 'tickets',
                        order.data.cart.items.flatMap((i) =>
                            i.calculatedPrices.map((p) => p.discountedPrice),
                        ),
                    );
                }
                await ServiceFeeHelper.setTransferFee({ payment, organization, stripeAccount });
                await payment.save();

                // Deprecated field
                order.paymentId = payment.id;
                order.setRelation(Order.payment, payment);

                // Save order to get the id
                await order.save();

                // Create balance item
                const balanceItem = new BalanceItem();
                balanceItem.type = BalanceItemType.Order;
                balanceItem.orderId = order.id;
                balanceItem.unitPrice = totalPrice;
                balanceItem.name = webshop.meta.name;
                balanceItem.pricePaid = 0;
                balanceItem.organizationId = organization.id;
                balanceItem.status = BalanceItemStatus.Hidden;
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

                let paymentUrl: string | null = null;
                let paymentQRCode: string | null = null;
                const description = webshop.meta.name + ' - ' + organization.name;

                if (payment.method === PaymentMethod.Transfer) {
                    await OrderService.markValid(order, payment, []);

                    if (order.number) {
                        balanceItem.name = order.generateBalanceDescription(webshop);
                    }

                    balanceItem.status = BalanceItemStatus.Due;
                    await balanceItem.save();
                    await payment.save();
                } else if (payment.method === PaymentMethod.PointOfSale) {
                    // Not really paid, but needed to create the tickets if needed
                    await OrderService.markPaid(order, payment, organization, webshop);

                    if (order.number) {
                        balanceItem.name = order.generateBalanceDescription(webshop);
                    }

                    balanceItem.status = BalanceItemStatus.Due;
                    await balanceItem.save();
                    await payment.save();
                } else {
                    const cancelUrl =
                        'https://' +
                        webshop.getHost() +
                        '/payment?id=' +
                        encodeURIComponent(payment.id) +
                        '&cancel=true';
                    const redirectUrl =
                        'https://' +
                        webshop.getHost() +
                        '/payment?id=' +
                        encodeURIComponent(payment.id);
                    const exchangeUrl =
                        'https://' +
                        organization.getApiHost() +
                        '/v' +
                        Version +
                        '/payments/' +
                        encodeURIComponent(payment.id) +
                        '?exchange=true';

                    if (payment.provider === PaymentProvider.Stripe) {
                        const stripeResult = await StripeHelper.createPayment({
                            payment,
                            stripeAccount,
                            redirectUrl,
                            cancelUrl,
                            statementDescriptor: webshop.meta.name,
                            metadata: {
                                order: order.id,
                                organization: organization.id,
                                webshop: webshop.id,
                                payment: payment.id,
                            },
                            i18n: request.i18n,
                            organization,
                            customer: {
                                name: order.data.customer.name,
                                email: order.data.customer.email,
                            },
                        });
                        paymentUrl = stripeResult.paymentUrl;
                    } else if (payment.provider === PaymentProvider.Mollie) {
                        // Mollie payment
                        const mollieService = await MollieService.create({
                            sellingOrganization: organization,
                        });
                        if (!mollieService) {
                            throw new SimpleError({
                                code: '',
                                message: $t('%w3', {
                                    method: PaymentMethodHelper.getName(payment.method),
                                }),
                            });
                        }
                        const profileId = await mollieService.getProfileId(webshop.getHost());
                        if (!profileId) {
                            throw new SimpleError({
                                code: '',
                                message: $t('%w4', {
                                    method: PaymentMethodHelper.getName(payment.method),
                                }),
                            });
                        }
                        const molliePayment = await mollieService.client.payments.create({
                            paymentRequest: {
                                amount: {
                                    currency: 'EUR',
                                    value: (totalPrice / 10000).toFixed(2), // from 4 decimals to 0 decimals
                                },
                                method:
                                    MollieService.paymentMethodToMollie(payment.method) ??
                                    'creditcard',
                                profileId,
                                description,
                                redirectUrl,
                                webhookUrl: exchangeUrl,
                                metadata: {
                                    order: order.id,
                                    organization: organization.id,
                                    webshop: webshop.id,
                                    payment: payment.id,
                                },
                                locale: mollieService.locale,
                            },
                        });
                        paymentUrl = MollieService.getCheckoutUrl(molliePayment);

                        // Save payment
                        const dbPayment = new MolliePayment();
                        dbPayment.paymentId = payment.id;
                        dbPayment.mollieId = molliePayment.id;
                        await dbPayment.save();
                    } else if (payment.provider == PaymentProvider.Payconiq) {
                        ({ paymentUrl, paymentQRCode } = await PayconiqPayment.createPayment(
                            payment,
                            organization,
                            description,
                            redirectUrl,
                            exchangeUrl,
                        ));
                    } else if (payment.provider == PaymentProvider.Buckaroo) {
                        // Increase request timeout because buckaroo is super slow
                        request.request.request?.setTimeout(60 * 1000);
                        const buckaroo = new BuckarooHelper(
                            organization.privateMeta?.buckarooSettings?.key ?? '',
                            organization.privateMeta?.buckarooSettings?.secret ?? '',
                            organization.privateMeta.useTestPayments ??
                                STAMHOOFD.environment !== 'production',
                        );
                        const ip = request.request.getIP();
                        paymentUrl = await buckaroo.createPayment(
                            payment,
                            ip,
                            description,
                            redirectUrl,
                            exchangeUrl,
                        );
                        await payment.save();

                        // Buckaroo can change the initial Created status during createPayment.
                        if ((payment.status as PaymentStatus) === PaymentStatus.Failed) {
                            throw new SimpleError({
                                code: 'payment_failed',
                                message: $t('%w3', {
                                    method: PaymentMethodHelper.getName(payment.method),
                                }),
                            });
                        }
                    } else {
                        throw new Error('Unknown payment provider');
                    }
                }

                // Update the cached pricePending of the balance item, so the unresolved payment is visible
                await BalanceItemService.updatePaidAndPending([balanceItem]);

                return new Response(
                    OrderResponse.create({
                        paymentUrl: paymentUrl,
                        paymentQRCode,
                        order: OrderStruct.create({
                            ...order,
                            payment: PaymentStruct.create(payment),
                        }),
                    }),
                );
            }
        } catch (e) {
            // Mark order as failed to release stock
            if (order) {
                await order.deleteOrderBecauseOfCreationError();
            }
            throw e;
        }

        return new Response(
            OrderResponse.create({
                order: order.getStructureWithoutPayment(),
            }),
        );
    }
}
