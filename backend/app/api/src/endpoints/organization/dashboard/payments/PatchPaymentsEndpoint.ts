import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, patchObject, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization } from '@stamhoofd/models';
import { BalanceItem, BalanceItemPayment, Payment, User } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { Company } from '@stamhoofd/structures';
import {
    PaymentCustomer,
    PaymentGeneral,
    PaymentMethod,
    PaymentStatus,
    Payment as PaymentStruct,
    PaymentType,
} from '@stamhoofd/structures';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { BalanceItemService } from '../../../../services/BalanceItemService.js';
import { PaymentService } from '../../../../services/PaymentService.js';
import { VATService } from '../../../../services/VATService.js';
import { ViesService } from '@stamhoofd/vies';

type Params = Record<string, never>;
type Query = undefined;
type Body = PatchableArrayAutoEncoder<PaymentGeneral>;
type ResponseBody = PaymentGeneral[];

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class PatchPaymentsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new PatchableArrayDecoder(
        PaymentGeneral as Decoder<PaymentGeneral>,
        PaymentStruct.patchType() as Decoder<AutoEncoderPatchType<PaymentGeneral>>,
        StringDecoder,
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/organization/payments', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        const { user } = await Context.authenticate();

        if (!(await Context.auth.hasSomeAccess(organization.id))) {
            throw Context.auth.error();
        }

        const changedPayments: Payment[] = [];

        // Modify payments
        for (const { put } of request.body.getPuts()) {
            // Create a new payment
            if (put.balanceItemPayments.length === 0) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'You need to add at least one balance item payment',
                    human: $t('%Em'),
                    field: 'balanceItemPayments',
                });
            }

            // A put with a reversingPaymentId creates a refund via the API of the payment
            // provider of that payment (instead of registering a manual payment)
            if (put.reversingPaymentId !== null) {
                changedPayments.push(await this.createOnlineRefund(organization, user, put));
                continue;
            }

            if (
                ![
                    PaymentMethod.Unknown,
                    PaymentMethod.Transfer,
                    PaymentMethod.PointOfSale,
                ].includes(put.method)
            ) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Invalid payment method',
                    human: $t('%En'),
                    field: 'method',
                });
            }

            Context.assertNotImpersonating();

            const payment = new Payment();
            payment.organizationId = organization.id;
            payment.status = PaymentStatus.Created;
            payment.method = put.method;
            payment.customer = put.customer;
            payment.adminUserId = user.id;

            const payingOrganizationId =
                put.payingOrganizationId ?? put.payingOrganization?.id ?? null;

            if (payingOrganizationId) {
                if (Context.auth.hasSomePlatformAccess()) {
                    if (
                        await Context.auth.hasFullAccess(payingOrganizationId, PermissionLevel.Full)
                    ) {
                        payment.payingOrganizationId = payingOrganizationId;
                    } else {
                        // silently ignore
                    }
                }
            }

            if (put.payingUserId) {
                const user = await User.getByID(put.payingUserId);
                if (!user) {
                    throw new SimpleError({
                        code: 'user_not_found',
                        message: 'User not found',
                        field: 'payingUserId',
                    });
                }
                if (await Context.auth.canAccessUser(user, PermissionLevel.Full)) {
                    // Allowed
                    payment.payingUserId = put.payingUserId;
                }
            }

            payment.type = put.type;

            if (payment.type === PaymentType.Reallocation) {
                payment.method = PaymentMethod.Unknown;
            }

            if (payment.method === PaymentMethod.Transfer) {
                if (!put.transferSettings) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Transfer settings are required',
                        human: $t('%Eo'),
                        field: 'transferSettings',
                    });
                }

                payment.transferSettings = put.transferSettings;

                if (!put.transferDescription) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Transfer description is required',
                        human: $t('%Ep'),
                        field: 'transferDescription',
                    });
                }

                payment.transferDescription = put.transferDescription;
            }

            const balanceItems: BalanceItem[] = [];
            const balanceItemPayments: BalanceItemPayment[] = [];

            for (const item of put.balanceItemPayments) {
                const balanceItem = await BalanceItem.getByID(item.balanceItem.id);
                if (!balanceItem || balanceItem.organizationId !== organization.id) {
                    throw Context.auth.notFoundOrNoAccess($t('%Eq'));
                }
                balanceItems.push(balanceItem);

                // Create payment
                const balanceItemPayment = new BalanceItemPayment();
                balanceItemPayment.organizationId = organization.id;
                balanceItemPayment.balanceItemId = balanceItem.id;
                balanceItemPayment.price = item.price;

                if (item.price !== 0) {
                    // Otherwise skip
                    balanceItemPayments.push(balanceItemPayment);
                }
            }

            // Check permissions
            if (!(await Context.auth.canAccessBalanceItems(balanceItems, PermissionLevel.Write))) {
                throw Context.auth.error($t('%Er'));
            }

            if (payment.customer?.company) {
                await this.checkCustomerCompany(payment.customer.company, balanceItems);
            }

            // Check total price
            const totalPrice = balanceItemPayments.reduce((total, item) => total + item.price, 0);
            payment.price = totalPrice;
            PaymentService.roundPayment(payment);

            switch (payment.type) {
                case PaymentType.Payment: {
                    if (totalPrice <= 0) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'The price should be greater than zero',
                            human: $t('%Es'),
                            field: 'price',
                        });
                    }
                    break;
                }

                case PaymentType.Chargeback:
                case PaymentType.Refund: {
                    if (totalPrice >= 0) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'The price should be smaller than zero',
                            human: $t('%Et'),
                            field: 'price',
                        });
                    }
                    break;
                }

                case PaymentType.Reallocation: {
                    if (totalPrice !== 0) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Total price should be zero',
                            human: $t('%Eu'),
                            field: 'price',
                        });
                    }

                    if (balanceItemPayments.length < 2) {
                        throw new SimpleError({
                            code: 'missing_items',
                            message: 'At least two items are required for a reallocation',
                            human: $t('%Ev'),
                        });
                    }
                    break;
                }
            }

            // Save payment
            await payment.save();

            // Save balance item payments
            for (const balanceItemPayment of balanceItemPayments) {
                balanceItemPayment.paymentId = payment.id;
                await balanceItemPayment.save();
            }

            // Mark paid or failed
            if (put.status !== PaymentStatus.Created && put.status !== PaymentStatus.Pending) {
                await PaymentService.handlePaymentStatusUpdate({
                    payment,
                    organization,
                    status: put.status,
                    paidAt:
                        put.status === PaymentStatus.Succeeded
                            ? (put.paidAt ?? undefined)
                            : undefined,
                });
            } else {
                await PaymentService.handlePaymentCreated(payment, organization);
            }

            changedPayments.push(payment);
        }

        // Modify payments
        for (const patch of request.body.getPatches()) {
            const patchPayment = async () => {
                const payment = await Payment.getByID(patch.id);
                if (
                    !payment ||
                    !(await Context.auth.canAccessPayment(payment, PermissionLevel.Write))
                ) {
                    throw new SimpleError({
                        code: 'not_found',
                        message: 'Payment not found',
                        human: $t('%Ew'),
                    });
                }

                if (patch.method || patch.paidAt !== undefined) {
                    if (
                        ![
                            PaymentMethod.Unknown,
                            PaymentMethod.Transfer,
                            PaymentMethod.PointOfSale,
                        ].includes(payment.method)
                    ) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid payment method',
                            human: $t('%Ex'),
                        });
                    }
                }

                if (patch.status !== undefined && patch.status !== payment.status) {
                    if (!payment.canChangeStatus) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid payment method',
                            human: $t('%Ex'),
                        });
                    }
                }

                if (patch.transferSettings && payment.method == PaymentMethod.Transfer) {
                    if (patch.transferSettings.isPut()) {
                        payment.transferSettings = patch.transferSettings;
                    } else if (payment.transferSettings !== null) {
                        payment.transferSettings = payment.transferSettings.patch(
                            patch.transferSettings,
                        );
                    }
                }

                if (patch.method) {
                    if (
                        ![
                            PaymentMethod.Unknown,
                            PaymentMethod.Transfer,
                            PaymentMethod.PointOfSale,
                        ].includes(patch.method)
                    ) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid payment method',
                            human: $t('%Ey'),
                            field: 'method',
                        });
                    }
                    payment.method = patch.method;

                    if (
                        payment.method === PaymentMethod.Transfer &&
                        patch.transferDescription === undefined &&
                        !payment.transferDescription
                    ) {
                        payment.transferSettings =
                            payment.transferSettings ?? organization.meta.transferSettings;
                        // TODO: fill in description!
                        payment.generateDescription(organization, '');
                    }
                }

                if (patch.transferDescription && payment.method == PaymentMethod.Transfer) {
                    payment.transferDescription = patch.transferDescription;
                }

                if (patch.paidAt && payment.paidAt !== null) {
                    // Only allow to set the date if it is already set
                    payment.paidAt = patch.paidAt;
                }

                if (patch.customer !== undefined) {
                    payment.customer = patchObject(payment.customer, patch.customer, {
                        getDefaultValue: () => PaymentCustomer.create({}),
                    });

                    if (payment.customer?.company && patch.customer?.company) {
                        const { balanceItems } = await Payment.loadBalanceItems([payment]);
                        await this.checkCustomerCompany(payment.customer.company, balanceItems);
                    }
                }

                const payingOrganizationId =
                    patch.payingOrganizationId ?? patch.payingOrganization?.id ?? null;

                if (payingOrganizationId) {
                    if (Context.auth.hasSomePlatformAccess()) {
                        if (
                            await Context.auth.hasFullAccess(
                                payingOrganizationId,
                                PermissionLevel.Full,
                            )
                        ) {
                            payment.payingOrganizationId = payingOrganizationId;
                        } else {
                            // silently ignore
                        }
                    }
                }

                if (patch.payingUserId) {
                    const user = await User.getByID(patch.payingUserId);
                    if (!user) {
                        throw new SimpleError({
                            code: 'user_not_found',
                            message: 'User not found',
                            field: 'payingUserId',
                        });
                    }
                    if (await Context.auth.canAccessUser(user, PermissionLevel.Full)) {
                        // Allowed
                        payment.payingUserId = patch.payingUserId;
                    }
                }

                await payment.save();

                if (patch.status && patch.status !== payment.status) {
                    await PaymentService.handlePaymentStatusUpdate({
                        payment,
                        organization,
                        status: patch.status,
                    });
                } else {
                    await PaymentService.handlePaymentUpdated(payment, organization);
                }

                changedPayments.push(payment);
            };
            await QueueHandler.schedule({ queue: 'payments', id: patch.id, handler: patchPayment });
        }

        // Update balances before we return the up to date versions
        await BalanceItemService.flushCaches(organization.id);

        return new Response(await AuthenticatedStructures.paymentsGeneral(changedPayments, true));
    }

    /**
     * Create a refund via the API of the payment provider (currently only Mollie).
     *
     * The put contains the new (negative) payment to create, with `reversingPaymentId` set to the
     * existing online payment that will be (partially) refunded via the payment provider. The
     * balance items of the new payment can differ from the balance items of the source payment.
     */
    private async createOnlineRefund(
        organization: Organization,
        user: User,
        put: PaymentGeneral,
    ): Promise<Payment> {
        if (put.type !== PaymentType.Refund) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Only payments of type Refund can reverse another payment',
                human: $t('%Zab'),
                field: 'type',
            });
        }

        const sourcePayment = await Payment.getByID(put.reversingPaymentId!);
        if (
            !sourcePayment ||
            sourcePayment.organizationId !== organization.id ||
            !(await Context.auth.canAccessPayment(sourcePayment, PermissionLevel.Write))
        ) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Payment not found',
                human: $t('%ZZy'),
                field: 'reversingPaymentId',
            });
        }

        if (sourcePayment.type !== PaymentType.Payment) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Can only refund payments of type Payment',
                human: $t('%ZaJ'),
                field: 'reversingPaymentId',
            });
        }

        const balanceItems = new Map<BalanceItem, number>();

        for (const item of put.balanceItemPayments) {
            const balanceItem = await BalanceItem.getByID(item.balanceItem.id);
            if (!balanceItem || balanceItem.organizationId !== organization.id) {
                throw Context.auth.notFoundOrNoAccess($t('%Za2'));
            }
            balanceItems.set(balanceItem, (balanceItems.get(balanceItem) ?? 0) + item.price);
        }

        // Check permissions
        if (
            !(await Context.auth.canAccessBalanceItems(
                [...balanceItems.keys()],
                PermissionLevel.Write,
            ))
        ) {
            throw Context.auth.error($t('%Za9'));
        }

        return await PaymentService.createRefund({
            organization,
            sourcePayment,
            balanceItems,
            adminUserId: user.id,
            customer: put.customer,
        });
    }

    /** An administrator fills in the customer, so don't rely on an older answer of VIES. */
    private async checkCustomerCompany(company: Company, balanceItems: BalanceItem[]) {
        await ViesService.checkCompany(company, null, {
            alwaysValidatePeppolId: true,
            returnCacheWithoutChecking: false,
            // Reverse charged VAT needs a VAT number
            convertVATNumberToCompanyNumberWhenNotLiable:
                !VATService.isReverseCharged(balanceItems),
        });
    }
}
