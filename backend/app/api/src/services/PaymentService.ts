import { logs, SeverityNumber } from '@opentelemetry/api';
import {
    errorDiagnostics,
    isSimpleError,
    isSimpleErrors,
    reportException,
    SimpleError,
} from '@stamhoofd/common-errors';
import type { Member, User } from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemPayment,
    Group,
    MolliePayment,
    Organization,
    PayconiqPayment,
    Payment,
    Platform,
    UsedRegisterCode,
} from '@stamhoofd/models';
import { sendEmailTemplate } from '../helpers/EmailBuilder.js';
import { QueueHandler } from '@stamhoofd/queues';
import type {
    Checkoutable,
    PaymentConfiguration,
    PrivatePaymentConfiguration,
} from '@stamhoofd/structures';
import {
    AuditLogSource,
    BalanceItemPaymentDetailed,
    BalanceItemType,
    EmailTemplateType,
    Invoice,
    PaymentCustomer,
    PaymentGeneral,
    PaymentMethod,
    PaymentMethodHelper,
    PaymentProvider,
    PaymentStatus,
    PaymentType,
    Recipient,
    Replacement,
    VATExcemptReason,
    Version,
} from '@stamhoofd/structures';
import type { CreateMandateSettings } from '@stamhoofd/structures/checkout/CreateMandateSettings.js';
import type { PaymentMandate } from '@stamhoofd/structures/PaymentMandate.js';
import { PaymentMandateStatus, PaymentMandateType } from '@stamhoofd/structures/PaymentMandate.js';
import { Formatter, STMath } from '@stamhoofd/utility';
import {
    buildReplacementOptions,
    getEmailReplacementsForPayment,
} from '../email-replacements/getEmailReplacementsForPayment.js';
import { BuckarooHelper } from '../helpers/BuckarooHelper.js';
import { Context } from '../helpers/Context.js';
import { recordPaymentConfirmation } from '../helpers/PaymentMetrics.js';
import { ServiceFeeHelper } from '../helpers/ServiceFeeHelper.js';
import { StripeHelper } from '../helpers/StripeHelper.js';
import { ViesService } from '@stamhoofd/vies';
import { AuditLogService } from './AuditLogService.js';
import { BalanceItemPaymentService } from './BalanceItemPaymentService.js';
import { BalanceItemService } from './BalanceItemService.js';
import { CreditPaymentService } from './CreditPaymentService.js';
import { CreditService } from './CreditService.js';
import { MollieService } from './MollieService.js';
import { PaymentMandateService } from './PaymentMandateService.js';
import { ReferralService } from './ReferralService.js';
import { VATService } from './VATService.js';
import { STPackageService } from './STPackageService.js';
import { OrganizationAdminService } from './OrganizationAdminService.js';
import { ProFormaInvoiceService } from './ProFormaInvoiceService.js';

const logger = logs.getLogger('@stamhoofd/backend');
/** Only payments still awaiting a result can expire manually. */
export const pendingPaymentStatuses: readonly PaymentStatus[] = [
    PaymentStatus.Created,
    PaymentStatus.Pending,
];
const dayMs = 24 * 60 * 60 * 1000;
export type PaymentExpiryCutoffs = { standard: Date; directDebit: Date };

type LoadedBalanceItemPayment = BalanceItemPayment & { balanceItem: BalanceItem; payment: Payment };

type PaymentStatusUpdate = {
    /** The payment whose current status is used to determine the transition. */
    payment: Payment;
    /** The organization that owns the payment, which may differ from the payer. */
    organization: Organization;
    /** The new status. Reapplying the current status has no effect. */
    status: PaymentStatus;
    /** Effective payment date on success. Defaults to the time the update is applied. */
    paidAt?: Date;
    /**
     * Set only for status checks at the provider. Confirmation timing uses the
     * local commit time, not a backdated `paidAt` or a manual correction.
     */
    source?: 'provider_poll';
};

export class PaymentService {
    static async updateReversedPaymentsFor(payment: Payment) {
        if (payment.reversingPaymentId) {
            await Payment.updateRefundedAmount(payment.reversingPaymentId);
        }
    }

    /**
     * Runs the handler with the balance item payments of the payment, while their balance items are
     * locked (see BalanceItemService.runLocked).
     *
     * The balance items to lock are only known after loading the balance item payments, so they are
     * loaded again after locking. If a reallocation moved them to other balance items in the
     * meantime, those are locked too. Reallocation takes the same locks, so nothing moves them while
     * the handler runs.
     */
    private static async withLockedBalanceItemPayments(
        payment: Payment,
        handler: (balanceItemPayments: LoadedBalanceItemPayment[]) => Promise<void>,
    ) {
        const loadBalanceItemPayments = async () =>
            (await BalanceItemPayment.where({ paymentId: payment.id })).map((r) =>
                r.setRelation(BalanceItemPayment.payment, payment),
            );

        let lockedIds = (await loadBalanceItemPayments()).map((p) => p.balanceItemId);
        // Ends: balance item payments only move between balance items that one reallocation locks
        // together, and every attempt locks at least one more of them
        for (;;) {
            const done = await BalanceItemService.runLocked(lockedIds, async (balanceItems) => {
                const unloaded = await loadBalanceItemPayments();
                const locked = new Set(lockedIds);
                if (unloaded.some((p) => !locked.has(p.balanceItemId))) {
                    lockedIds = Formatter.uniqueArray([
                        ...lockedIds,
                        ...unloaded.map((p) => p.balanceItemId),
                    ]);
                    return false;
                }

                const balanceItemPayments = unloaded.map((balanceItemPayment) => {
                    const balanceItem = balanceItems.find(
                        (b) => b.id === balanceItemPayment.balanceItemId,
                    );
                    if (!balanceItem) {
                        throw new Error('Missing balance item ' + balanceItemPayment.balanceItemId);
                    }
                    return balanceItemPayment.setRelation(
                        BalanceItemPayment.balanceItem,
                        balanceItem,
                    );
                });
                await handler(balanceItemPayments);
                return true;
            });
            if (done) {
                return;
            }
        }
    }

    /**
     * Runs the change for every balance item payment of the payment while their balance items are
     * locked, then updates the balance items, the orders they belong to and the refunded amount. The
     * cached balances are flushed after releasing the locks: reallocation, part of the cache
     * updates, takes them too.
     */
    private static async updateBalanceItemPayments(
        payment: Payment,
        organization: Organization,
        change?: (balanceItemPayment: LoadedBalanceItemPayment) => Promise<void>,
    ) {
        await this.withLockedBalanceItemPayments(payment, async (balanceItemPayments) => {
            // First, so credits are never used for free when a change below fails
            await CreditService.syncUsage(
                payment,
                balanceItemPayments.map((p) => p.balanceItem),
            );

            if (change) {
                for (const balanceItemPayment of balanceItemPayments) {
                    await change(balanceItemPayment);
                }
            }

            await BalanceItemService.updatePaidAndPending(
                balanceItemPayments.map((p) => p.balanceItem),
            );

            await CreditService.syncPurchases(balanceItemPayments.map((p) => p.balanceItem));

            // Make sure clients refetch the orders these balance items belong to
            await BalanceItemService.markOrdersUpdated(
                balanceItemPayments.map((p) => p.balanceItem),
            );

            await this.updateReversedPaymentsFor(payment);
        });

        // Flush caches so data is up to date in response
        await BalanceItemService.flushCaches(organization.id);
    }

    /** Applies a payment status change and updates the linked balances. */
    static async handlePaymentStatusUpdate({
        payment,
        organization,
        status,
        paidAt,
        source,
    }: PaymentStatusUpdate): Promise<void> {
        if (payment.status === status) {
            return;
        }

        if (status === PaymentStatus.Failed && payment.invoiceId) {
            throw new SimpleError({
                code: 'cannot_fail',
                message:
                    'A payment that has been invoiced cannot be marked as failed. Instead create a separate chargeback payment with a negative amount.',
                human: $t('%1RI'),
            });
        }

        if (organization.id !== payment.organizationId) {
            throw new Error(
                'Unexpected organization, expected ' +
                    payment.organizationId +
                    ', received ' +
                    organization.id,
            );
        }

        await AuditLogService.setContext(
            {
                fallbackUserId: payment.payingUserId,
                source: AuditLogSource.Payment,
                fallbackOrganizationId: payment.organizationId,
            },
            async () => {
                if (status === PaymentStatus.Succeeded) {
                    const wasPending =
                        payment.status === PaymentStatus.Created ||
                        payment.status === PaymentStatus.Pending;
                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'Marking payment as succeeded',
                    });
                    payment.status = PaymentStatus.Succeeded;
                    payment.paidAt = paidAt ?? new Date();
                    const saved = await payment.save();
                    if (saved && source === 'provider_poll' && wasPending) {
                        await recordPaymentConfirmation(payment);
                    }

                    await this.updateBalanceItemPayments(
                        payment,
                        organization,
                        (balanceItemPayment) =>
                            BalanceItemPaymentService.markPaid(balanceItemPayment, organization),
                    );

                    if (
                        payment.price >= 100_00 &&
                        payment.organizationId &&
                        payment.payingOrganizationId &&
                        payment.organizationId ===
                            (await Platform.getShared()).membershipOrganizationId
                    ) {
                        // We spend some money
                        const code = await UsedRegisterCode.getFor(payment.payingOrganizationId);
                        if (code && !code.balanceItemId) {
                            logger.emit({
                                severityNumber: SeverityNumber.INFO,
                                body: 'Rewarding register code for payment',
                            });

                            // Deze code werd nog niet beloond
                            await ReferralService.reward(code);
                        }
                    }

                    await this.unblockMandateIfNeeded({
                        payment,
                        sellingOrganization: organization,
                    });

                    // It is possible the mandate succeeds immediately, in which case we might
                    // need to save it as the default payment method
                    await this.saveMandateIfNeeded({
                        payment,
                        sellingOrganizationId: organization.id,
                    });

                    if (payment.type === PaymentType.Chargeback) {
                        await this.handleChargebackCreated(payment, organization);
                    }
                    await ProFormaInvoiceService.handlePaymentStatusUpdated(payment, organization);
                    await CreditPaymentService.handlePaymentStatusUpdated(payment, organization);
                    return;
                }

                const oldStatus = payment.status;

                // Save before updating balance items
                payment.status = status;
                payment.paidAt = null;
                await payment.save();

                // If OLD status was succeeded, we need to revert the actions
                if (oldStatus === PaymentStatus.Succeeded) {
                    // No longer succeeded
                    await this.updateBalanceItemPayments(
                        payment,
                        organization,
                        (balanceItemPayment) =>
                            BalanceItemPaymentService.undoPaid(balanceItemPayment, organization),
                    );
                }

                // Moved to failed
                if (status === PaymentStatus.Failed) {
                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'Marking payment as failed',
                    });
                    await this.updateBalanceItemPayments(
                        payment,
                        organization,
                        (balanceItemPayment) =>
                            BalanceItemPaymentService.markFailed(balanceItemPayment, organization),
                    );

                    if (payment.type === PaymentType.Payment) {
                        await this.handlePaymentFailed(payment, organization);
                    }
                }

                // If OLD status was FAILED, we need to revert the actions
                if (oldStatus === PaymentStatus.Failed) {
                    // OLD FAILED!! -> NOW PENDING
                    await this.updateBalanceItemPayments(
                        payment,
                        organization,
                        (balanceItemPayment) =>
                            BalanceItemPaymentService.undoFailed(balanceItemPayment, organization),
                    );
                }
                await ProFormaInvoiceService.handlePaymentStatusUpdated(payment, organization);
                await CreditPaymentService.handlePaymentStatusUpdated(payment, organization);
            },
        );
    }

    /**
     * Mainly makes sure a change in a payment is reloaded in the webshop orders client cache
     */
    static async handlePaymentCreated(payment: Payment, organization: Organization) {
        await AuditLogService.setContext(
            {
                fallbackUserId: payment.payingUserId,
                source: AuditLogSource.Payment,
                fallbackOrganizationId: payment.organizationId,
            },
            async () => {
                await this.updateBalanceItemPayments(payment, organization);
            },
        );
    }

    /**
     * Mainly makes sure a change in a payment is reloaded in the webshop orders client cache
     */
    static async handlePaymentUpdated(payment: Payment, organization: Organization) {
        await AuditLogService.setContext(
            {
                fallbackUserId: payment.payingUserId,
                source: AuditLogSource.Payment,
                fallbackOrganizationId: payment.organizationId,
            },
            async () => {
                await this.withLockedBalanceItemPayments(payment, async (balanceItemPayments) => {
                    // Make sure clients refetch the orders these balance items belong to
                    await BalanceItemService.markOrdersUpdated(
                        balanceItemPayments.map((p) => p.balanceItem),
                    );
                });
            },
        );
    }

    private static async handleChargebackCreated(payment: Payment, organization: Organization) {
        if (!payment.payingOrganizationId) {
            // For now only for B2B
            return;
        }

        if (payment.mandateId) {
            try {
                await PaymentMandateService.registerChargeback({
                    mandateId: payment.mandateId,
                    sellingOrganization: organization,
                    payingOrganizationId: payment.payingOrganizationId,
                    date: payment.paidAt ?? new Date(),
                });
            } catch (error) {
                void reportException({
                    error,
                    boundary: 'backend.payment.register_mandate_chargeback',
                    logger,
                    body: 'Failed to register mandate chargeback count',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }

            // Prevents an endless loop of automatic charges and chargebacks on the same mandate
            try {
                await PaymentMandateService.blockMandate({
                    mandateId: payment.mandateId,
                    sellingOrganization: organization,
                    payingOrganizationId: payment.payingOrganizationId,
                    paymentId: payment.id,
                });
            } catch (error) {
                void reportException({
                    error,
                    boundary: 'backend.payment.block_mandate_after_chargeback',
                    logger,
                    body: 'Failed to block mandate after chargeback',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
        }

        const payingOrganization = await Organization.getByID(payment.payingOrganizationId, true);

        await sendEmailTemplate(organization, {
            recipients:
                await OrganizationAdminService.getFinanceAdminRecipients(payingOrganization),
            defaultReplacements: [
                Replacement.create({
                    token: 'payingOrganizationName',
                    value: payingOrganization.name,
                }),
                Replacement.create({
                    token: 'paymentUrl',
                    value:
                        'https://' +
                        payingOrganization.getDashboardHost() +
                        '/boekhouding/openstaand/' +
                        organization.uri,
                }),
            ],
            template: {
                type: EmailTemplateType.ChargebackPayingOrganization,
            },
            type: 'transactional',
        });

        await this.deactivatePackagesIfNeeded(payment, organization);
    }

    private static async handlePaymentFailed(payment: Payment, organization: Organization) {
        if (!payment.payingOrganizationId) {
            // For now only for B2B
            return;
        }

        if (!payment.mandateId) {
            return;
        }

        if (!payment.adminUserId && payment.method !== PaymentMethod.DirectDebit) {
            return;
        }

        const payingOrganization = await Organization.getByID(payment.payingOrganizationId, true);

        await sendEmailTemplate(organization, {
            recipients:
                await OrganizationAdminService.getFinanceAdminRecipients(payingOrganization),
            defaultReplacements: [
                Replacement.create({
                    token: 'payingOrganizationName',
                    value: payingOrganization.name,
                }),
                Replacement.create({
                    token: 'paymentUrl',
                    value:
                        'https://' +
                        payingOrganization.getDashboardHost() +
                        '/boekhouding/openstaand/' +
                        organization.uri,
                }),
            ],
            template: {
                type: EmailTemplateType.AutomaticChargeFailedPayingOrganization,
            },
            type: 'transactional',
        });

        await this.deactivatePackagesIfNeeded(payment, organization);
    }

    private static async deactivatePackagesIfNeeded(payment: Payment, organization: Organization) {
        // If admin initiated mandate, then mark packages as failed only
        if (
            (payment.adminUserId || payment.type === PaymentType.Chargeback) &&
            payment.mandateId &&
            STAMHOOFD.userMode === 'organization'
        ) {
            const platform = await Platform.getShared();
            const payingOrganizationId = payment.payingOrganizationId;
            if (payingOrganizationId && organization.id === platform.membershipOrganizationId) {
                await STPackageService.markFailedPayment(payingOrganizationId);
            }
        }
    }

    /**
     * A succeeded payment that created a mandate validated the card or bank account again, so an earlier
     * block (e.g. after a chargeback) is lifted.
     */
    static async unblockMandateIfNeeded({
        payment,
        sellingOrganization,
    }: {
        payment: Payment;
        sellingOrganization: Organization;
    }) {
        if (
            !payment.createMandate ||
            !payment.mandateId ||
            !payment.payingOrganizationId ||
            payment.status !== PaymentStatus.Succeeded
        ) {
            return;
        }

        try {
            await PaymentMandateService.unblockMandate({
                mandateId: payment.mandateId,
                sellingOrganization,
                payingOrganizationId: payment.payingOrganizationId,
            });
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.payment.unblock_mandate',
                logger,
                body: 'Failed to unblock mandate after payment',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }
    }

    static async saveMandateIfNeeded({
        payment,
        sellingOrganizationId,
    }: {
        payment: Payment;
        sellingOrganizationId: string;
    }) {
        // Save as default
        if (payment.createMandate && payment.createMandate.saveAsDefault) {
            if (payment.mandateId && payment.status === PaymentStatus.Succeeded) {
                try {
                    await PaymentMandateService.setDefaultMandate({
                        mandateId: payment.mandateId,
                        payingOrganizationId: payment.payingOrganizationId,
                        sellingOrganizationId,
                        payingUserId: payment.payingUserId,
                    });
                } catch (error) {
                    void reportException({
                        error,
                        boundary: 'backend.payment.set_default_mandate',
                        logger,
                        body: 'Failed to set default mandate',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                }
            }
        }
    }

    /**
     * Reloads the payment inside its process-local queue so consecutive checks see
     * earlier status updates. A returned payment can still be pending or unchanged.
     * `onStripeError` lets the webhook distinguish a caught Stripe check or update
     * failure from a successful check that found no change.
     */
    static async pollStatus(
        paymentId: string,
        org: Organization | null,
        cancel = false,
        options?: { onStripeError?: () => void },
    ): Promise<Payment | undefined> {
        // Prevent polling the same payment multiple times at the same time: create a queue to prevent races
        const updatePaymentStatus = async () => {
            // Get a new copy of the payment (is required to prevent concurreny bugs)
            const payment = await Payment.getByID(paymentId);
            if (!payment) {
                return;
            }

            if (
                org &&
                payment.organizationId !== org.id &&
                org.id !== payment.payingOrganizationId
            ) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Non-matching organization found for payment',
                });
                return;
            }

            // Explicitly set userId to null, because all actions caused by a poll are not caused by the currently signed in user, but the paying user id
            return await AuditLogService.setContext(
                { userId: payment.payingUserId ?? null, source: AuditLogSource.Payment },
                async () => {
                    if (!payment.organizationId) {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Payment without organization not supported',
                        });
                        return;
                    }

                    const organization =
                        org && org.id === payment.organizationId
                            ? org
                            : await Organization.getByID(payment.organizationId);
                    if (!organization) {
                        void reportException({
                            error: new Error('Organization missing while updating payment status'),
                            boundary: 'backend.payment.missing_organization',
                            logger,
                            body: 'Organization not found for payment',
                        });
                        return;
                    }
                    if (
                        org &&
                        org.id !== payment.organizationId &&
                        org.id !== payment.payingOrganizationId
                    ) {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Non-matching organization found for payment',
                        });
                        return;
                    }

                    const testMode =
                        organization.privateMeta.useTestPayments ??
                        STAMHOOFD.environment !== 'production';

                    if (payment.type === PaymentType.Refund) {
                        // Refunds have their own status flow at the provider: they are never
                        // cancelable and can stay pending for days (e.g. bank refunds), so they are
                        // never manually expired either (that would allow refunding twice).
                        if (
                            (payment.status === PaymentStatus.Pending ||
                                payment.status === PaymentStatus.Created) &&
                            payment.provider === PaymentProvider.Mollie
                        ) {
                            try {
                                const mollieService = await MollieService.create({
                                    sellingOrganization: organization,
                                });
                                if (mollieService) {
                                    const { status } = await mollieService.getRefundStatus(payment);
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Updating Mollie refund status',
                                        attributes: { status },
                                    });
                                    await this.handlePaymentStatusUpdate({
                                        payment,
                                        organization,
                                        status,
                                    });
                                } else {
                                    logger.emit({
                                        severityNumber: SeverityNumber.WARN,
                                        body: 'Missing Mollie credentials for refund payment',
                                    });
                                }
                            } catch (error) {
                                void reportException({
                                    error,
                                    boundary: 'backend.payment.poll_mollie_refund',
                                    logger,
                                    body: 'Refund check failed Mollie',
                                    attributes: { errorType: errorDiagnostics(error).errorType },
                                });
                            }
                        }
                    } else if (
                        payment.status === PaymentStatus.Pending ||
                        payment.status === PaymentStatus.Created ||
                        (payment.provider === PaymentProvider.Buckaroo &&
                            payment.status === PaymentStatus.Failed)
                    ) {
                        if (payment.provider === PaymentProvider.Stripe) {
                            try {
                                let status = await StripeHelper.getStatus(
                                    payment,
                                    cancel || this.shouldTryToCancel(payment.status, payment),
                                    testMode,
                                );

                                if (this.isManualExpired(status, payment)) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Manually marking Stripe payment as expired',
                                    });
                                    status = PaymentStatus.Failed;
                                }

                                logger.emit({
                                    severityNumber: SeverityNumber.INFO,
                                    body: 'Updating Stripe payment status',
                                    attributes: { status },
                                });
                                await this.handlePaymentStatusUpdate({
                                    payment,
                                    organization,
                                    status,
                                    source: 'provider_poll',
                                });
                            } catch (error) {
                                options?.onStripeError?.();
                                void reportException({
                                    error,
                                    boundary: 'backend.payment.poll_stripe',
                                    logger,
                                    body: 'Payment check failed Stripe',
                                    attributes: { errorType: errorDiagnostics(error).errorType },
                                });
                                if (this.isManualExpired(payment.status, payment)) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Manually marking Stripe payment as expired',
                                    });
                                    await this.handlePaymentStatusUpdate({
                                        payment,
                                        organization,
                                        status: PaymentStatus.Failed,
                                    });
                                }
                            }
                        } else if (payment.provider === PaymentProvider.Mollie) {
                            try {
                                const mollieClient = await MollieService.create({
                                    sellingOrganization: organization,
                                });
                                if (mollieClient) {
                                    let { status } = await mollieClient.getStatus(
                                        payment,
                                        cancel || this.shouldTryToCancel(payment.status, payment),
                                    );

                                    if (this.isManualExpired(status, payment)) {
                                        logger.emit({
                                            severityNumber: SeverityNumber.INFO,
                                            body: 'Manually marking Mollie payment as expired',
                                        });
                                        status = PaymentStatus.Failed;
                                    }

                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Updating Mollie payment status',
                                        attributes: { status },
                                    });
                                    await this.handlePaymentStatusUpdate({
                                        payment,
                                        organization,
                                        status,
                                        source: 'provider_poll',
                                    });
                                } else {
                                    logger.emit({
                                        severityNumber: SeverityNumber.WARN,
                                        body: 'Missing Mollie Credentials for payment',
                                    });
                                    if (this.isManualExpired(payment.status, payment)) {
                                        logger.emit({
                                            severityNumber: SeverityNumber.INFO,
                                            body: 'Manually marking Mollie payment as expired',
                                        });
                                        await this.handlePaymentStatusUpdate({
                                            payment,
                                            organization,
                                            status: PaymentStatus.Failed,
                                        });
                                    }
                                }
                            } catch (error) {
                                void reportException({
                                    error,
                                    boundary: 'backend.payment.poll_mollie',
                                    logger,
                                    body: 'Payment check failed Mollie',
                                    attributes: { errorType: errorDiagnostics(error).errorType },
                                });
                                if (this.isManualExpired(payment.status, payment)) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Manually marking Mollie payment as expired',
                                    });
                                    await this.handlePaymentStatusUpdate({
                                        payment,
                                        organization,
                                        status: PaymentStatus.Failed,
                                    });
                                }
                            }
                        } else if (payment.provider === PaymentProvider.Buckaroo) {
                            const helper = new BuckarooHelper(
                                organization.privateMeta.buckarooSettings?.key ?? '',
                                organization.privateMeta.buckarooSettings?.secret ?? '',
                                testMode,
                            );
                            try {
                                let status = await helper.getStatus(payment);

                                if (this.isManualExpired(status, payment)) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Manually marking Buckaroo payment as expired',
                                    });
                                    status = PaymentStatus.Failed;
                                }

                                logger.emit({
                                    severityNumber: SeverityNumber.INFO,
                                    body: 'Updating Buckaroo payment status',
                                    attributes: { status },
                                });
                                await this.handlePaymentStatusUpdate({
                                    payment,
                                    organization,
                                    status,
                                    source: 'provider_poll',
                                });
                            } catch (error) {
                                void reportException({
                                    error,
                                    boundary: 'backend.payment.poll_buckaroo',
                                    logger,
                                    body: 'Payment check failed Buckaroo',
                                    attributes: { errorType: errorDiagnostics(error).errorType },
                                });
                                if (this.isManualExpired(payment.status, payment)) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Manually marking Buckaroo payment as expired',
                                    });
                                    await this.handlePaymentStatusUpdate({
                                        payment,
                                        organization,
                                        status: PaymentStatus.Failed,
                                    });
                                }
                            }
                        } else if (payment.provider == PaymentProvider.Payconiq) {
                            // Check status

                            const payconiqPayments = await PayconiqPayment.where(
                                { paymentId: payment.id },
                                { limit: 1 },
                            );
                            if (payconiqPayments.length == 1) {
                                const payconiqPayment = payconiqPayments[0];

                                if (cancel) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Cancelling Payconiq payment on request',
                                    });
                                    await payconiqPayment.cancel(organization);
                                }

                                let status = await payconiqPayment.getStatus(organization, payment);

                                if (!cancel && this.shouldTryToCancel(status, payment)) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Manually cancelling Payconiq payment',
                                    });
                                    if (await payconiqPayment.cancel(organization)) {
                                        status = PaymentStatus.Failed;
                                    } else {
                                        logger.emit({
                                            severityNumber: SeverityNumber.WARN,
                                            body: 'Failed to manually cancel payment',
                                        });
                                    }
                                }

                                if (this.isManualExpired(status, payment)) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Manually marking Payconiq payment as expired',
                                    });
                                    status = PaymentStatus.Failed;
                                }

                                await this.handlePaymentStatusUpdate({
                                    payment,
                                    organization,
                                    status,
                                    source: 'provider_poll',
                                });
                            } else {
                                logger.emit({
                                    severityNumber: SeverityNumber.WARN,
                                    body: 'Payconiq payment is missing while checking payment status',
                                });

                                if (this.isManualExpired(payment.status, payment)) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.INFO,
                                        body: 'Manually marking Payconiq payment as expired because not found',
                                    });
                                    await this.handlePaymentStatusUpdate({
                                        payment,
                                        organization,
                                        status: PaymentStatus.Failed,
                                    });
                                }
                            }
                        } else {
                            logger.emit({
                                severityNumber: SeverityNumber.WARN,
                                body: 'Invalid payment provider',
                            });
                            if (this.isManualExpired(payment.status, payment)) {
                                logger.emit({
                                    severityNumber: SeverityNumber.INFO,
                                    body: 'Manually marking unknown payment as expired',
                                });
                                await this.handlePaymentStatusUpdate({
                                    payment,
                                    organization,
                                    status: PaymentStatus.Failed,
                                });
                            }
                        }
                    } else {
                        // Do a manual update if needed
                        if (payment.status === PaymentStatus.Succeeded) {
                            if (
                                payment.provider === PaymentProvider.Mollie &&
                                STAMHOOFD.environment === 'development'
                            ) {
                                // Update the status
                                await StripeHelper.getStatus(payment, false, testMode);
                            }

                            // Mollie calls the webhook of the original payment when the status of one
                            // of its refunds changes: update refunds that are still pending locally
                            await this.checkPendingRefunds(payment, organization);
                        }
                    }
                    return payment;
                },
            );
        };
        return await QueueHandler.schedule({
            queue: 'payments',
            id: paymentId,
            handler: updatePaymentStatus,
        });
    }

    /**
     * Direct debits can take three weeks to settle. Other methods get one day.
     * Development uses one hour for both so test payments do not linger.
     */
    static manualExpiryCutoffs(now: Date): PaymentExpiryCutoffs {
        const development = STAMHOOFD.environment === 'development';
        const hourMs = 60 * 60 * 1000;
        return {
            standard: new Date(now.getTime() - (development ? hourMs : dayMs)),
            directDebit: new Date(now.getTime() - (development ? hourMs : 21 * dayMs)),
        };
    }

    /**
     * Check the latest provider status, which may differ from the saved payment status.
     * A payment expires only if it was created strictly before the method's cutoff
     * from {@link manualExpiryCutoffs}. At the cutoff it is still pending.
     */
    static isManualExpired(status: PaymentStatus, payment: Payment): boolean {
        if (!pendingPaymentStatuses.includes(status)) return false;
        const cutoffs = this.manualExpiryCutoffs(new Date());
        return (
            payment.createdAt <
            (payment.method === PaymentMethod.DirectDebit ? cutoffs.directDebit : cutoffs.standard)
        );
    }

    /**
     * Try to cancel a payment that is still pending
     */
    static shouldTryToCancel(status: PaymentStatus, payment: Payment): boolean {
        if (
            (status === PaymentStatus.Pending || status === PaymentStatus.Created) &&
            (payment.method !== PaymentMethod.DirectDebit ||
                STAMHOOFD.environment === 'development')
        ) {
            let timeout = STAMHOOFD.environment === 'development' ? 60 * 1000 * 2 : 60 * 1000 * 30;

            // If payconiq and not yet 'identified' (scanned), cancel after 5 minutes
            if (payment.provider === PaymentProvider.Payconiq && status === PaymentStatus.Created) {
                timeout = STAMHOOFD.environment === 'development' ? 60 * 1000 * 1 : 60 * 1000 * 5;
            }

            if (payment.createdAt < new Date(new Date().getTime() - timeout)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Say the total amount to pay is 15,238 because (e.g. because of VAT). In that case,
     * we'll need to round the payment to 1 cent. That can cause issues in the financial statements because
     * the total amount of balances does not match the total amount received/paid.
     *
     * To fix that, we create an extra roundingAmount with the difference. So the rounding always matches.
     * Repeated calls round the original allocation total (`price - roundingAmount`), not the already rounded price.
     */
    static roundPayment(payment: Payment) {
        // Calculate total price of the balance items
        // this fixes issus when the method is called multiple times
        // should be subtracted, not added
        const balanceItemsTotalPrice = payment.price - payment.roundingAmount;

        const { roundingAmount, price } = this.round(balanceItemsTotalPrice);
        payment.roundingAmount = roundingAmount;
        payment.price = price;
    }

    static round(amount: number) {
        const rounded = Payment.roundPrice(amount);
        const difference = rounded - amount;

        if (difference === 0) {
            return {
                price: amount,
                roundingAmount: 0,
            };
        }

        if (difference > 100 || difference < -100) {
            throw new Error(
                'Unexpected rounding difference of ' +
                    difference +
                    ' for price ' +
                    amount.toString(),
            );
        }

        return {
            price: amount + difference,
            roundingAmount: difference,
        };
    }

    static calculateTotalPrice({
        balanceItems,
        organization,
        members,
    }: {
        balanceItems: Map<BalanceItem, number>;
        organization: Organization;
        members?: Member[];
    }) {
        let totalPrice = 0;
        const names: {
            firstName: string;
            lastName: string;
            name: string;
        }[] = [];
        let hasNegative = false;

        for (const [balanceItem, price] of balanceItems) {
            if (organization.id !== balanceItem.organizationId) {
                throw new Error('Unexpected balance item from other organization');
            }

            if (
                price > 0 &&
                price >
                    Math.max(balanceItem.priceOpen, balanceItem.priceDue - balanceItem.pricePaid)
            ) {
                throw new SimpleError({
                    code: 'invalid_data',
                    message: $t('%vv'),
                });
            }

            if (
                price < 0 &&
                price <
                    Math.min(balanceItem.priceOpen, balanceItem.priceDue - balanceItem.pricePaid)
            ) {
                throw new SimpleError({
                    code: 'invalid_data',
                    message: $t('%vw'),
                });
            }

            if (price < 0) {
                hasNegative = true;
            }

            totalPrice += price;

            if (
                price > 0 &&
                balanceItem.memberId &&
                balanceItem.type === BalanceItemType.Registration
            ) {
                const member = members?.find((m) => m.id === balanceItem.memberId);
                if (!member) {
                    throw new SimpleError({
                        code: 'invalid_data',
                        message: $t('%vx'),
                    });
                }
                names.push({
                    firstName: member.firstName,
                    lastName: member.lastName,
                    name: member.details.name,
                });
            }
        }
        const { price, roundingAmount } = this.round(totalPrice);

        if (price < 0) {
            throw new SimpleError({
                code: 'negative_price',
                message: $t('%vl'),
            });
        }

        return { hasNegative, price, roundingAmount, names };
    }

    static validateTotalPrice({
        price,
        roundingAmount,
        checkout,
    }: {
        price: number; // already rounded
        roundingAmount: number;
        checkout: Pick<Checkoutable<never>, 'totalPrice'>;
    }) {
        // total price without rounding
        const balanceItemsPrice = price - roundingAmount;

        // also accept rounding that might have happend in the frontend and that was correct
        if (
            checkout.totalPrice !== null &&
            checkout.totalPrice !== balanceItemsPrice &&
            checkout.totalPrice !== price
        ) {
            throw new SimpleError({
                code: 'changed_price',
                message: $t('%vk', { total: Formatter.price(price) }),
            });
        }
    }

    static async validateCustomer({
        user,
        checkout,
        payingOrganization,
        hasTrustedCompany = false,
    }: {
        user: User | null;
        checkout: Pick<Checkoutable<never>, 'customer'>;
        payingOrganization?: Organization | null;
        /** The company was already validated before, and can differ from the current companies of the organization */
        hasTrustedCompany?: boolean;
    }) {
        // Fill in customer default value
        const customer = PaymentCustomer.create({
            firstName: user?.firstName,
            lastName: user?.lastName,
            email: user?.email,
            phone: checkout.customer?.phone,
        });

        // Use structured transfer description prefix
        let prefix = '';

        if (payingOrganization) {
            if (!checkout.customer) {
                throw new SimpleError({
                    code: 'missing_fields',
                    message: 'customer is required when paying as an organization',
                    human: $t('%vz'),
                });
            }

            if (!checkout.customer.company) {
                throw new SimpleError({
                    code: 'missing_fields',
                    message: 'customer.company is required when paying as an organization',
                    human: $t('%w0'),
                });
            }

            // Search company id
            // this avoids needing to check the VAT number every time
            const id = checkout.customer.company.id;
            let foundCompany = hasTrustedCompany
                ? checkout.customer.company
                : payingOrganization.meta.companies.find((c) => c.id === id);

            if (!foundCompany) {
                if (payingOrganization.meta.companies.length > 0) {
                    throw new SimpleError({
                        code: 'invalid_data',
                        message:
                            'Cannot set company data. Please save the company data to the paying organization meta data before using it.',
                        human: $t('%w1'),
                    });
                }

                // In case of no organizations, we ignore the id of the default, as this changes every time
                // we'll only compare the contents
                foundCompany = payingOrganization.defaultCompanies[0];
            }

            if (!checkout.customer.company.equals(foundCompany)) {
                throw new SimpleError({
                    code: 'invalid_data',
                    message:
                        'Cannot change company data. Please save the company data to the paying organization meta data before using it.',
                    human: $t('%w1'),
                });
            }

            customer.company = foundCompany;

            const orgNumber = parseInt(payingOrganization.uri);

            if (orgNumber !== 0 && !isNaN(orgNumber)) {
                prefix = orgNumber + '';
            }
        } else {
            if (checkout.customer && checkout.customer.company) {
                customer.company = checkout.customer.company.clone();
                await ViesService.checkCompany(customer.company, null, {
                    alwaysValidatePeppolId: true,
                });
            }
        }

        if (customer.company?.VATNumber !== checkout.customer?.company?.VATNumber) {
            // Security check: because previous validation and generation might have used the VATNumber from the checkout
            throw new SimpleError({
                code: 'changed_VAT_number',
                message: 'Unexpected VAT number change',
            });
        }

        return { customer, prefix };
    }

    static async createProForma({
        balanceItems,
        organization,
        user,
        members,
        checkout,
        payingOrganization,
    }: {
        balanceItems: Map<BalanceItem, number>;
        organization: Organization;
        user: User;
        members?: Member[];
        checkout: Pick<
            Checkoutable<never>,
            'totalPrice' | 'customer' | 'cancelUrl' | 'redirectUrl'
        >;
        payingOrganization?: Organization | null;
    }) {
        // Calculate total price to pay
        const { price, roundingAmount } = PaymentService.calculateTotalPrice({
            balanceItems,
            organization,
            members,
        });
        PaymentService.validateTotalPrice({ price, roundingAmount, checkout });

        const { customer } = await PaymentService.validateCustomer({
            user,
            checkout,
            payingOrganization,
        });
        const { seller } = PaymentService.validateVATRates({
            customer,
            sellingOrganization: organization,
            balanceItems,
        });

        // Create invoice instead from fictive PaymentGeneral
        const fakePaymentGeneral = PaymentGeneral.create({
            id: 'pro-forma',
            price,
            customer,
            payingOrganizationId: payingOrganization?.id ?? null,
            method: PaymentMethod.Unknown,
            balanceItemPayments: [...balanceItems.entries()].map(([balanceItem, price]) => {
                return BalanceItemPaymentDetailed.create({
                    id: 'pro-forma-' + balanceItem.id,
                    balanceItem: balanceItem.getStructure(),
                    price,
                });
            }),
        });

        let invoice: Invoice | null = null;

        try {
            invoice = Invoice.create({
                seller,
                customer,
                payments: [fakePaymentGeneral],
            });
            invoice.buildFromPayments();
        } catch (e) {
            if (
                (isSimpleError(e) || isSimpleErrors(e)) &&
                e.hasCode('balance_item_without_vat_percentage')
            ) {
                // ok
                // Missing VAT that prevents invoice from being created
            } else {
                throw e;
            }
        }

        return {
            invoice,
            payment: fakePaymentGeneral,
        };
    }

    static async registerChargeback(payment: Payment, amount: number, date: Date) {
        if (amount !== payment.price) {
            // Creates issues to know what balance item was paid and what was not.
            throw new Error(
                'Cannot register chargeback with different amount than the payment for payment ' +
                    payment.id,
            );
        }

        const chargeback = await this.createReversalPayment({
            payment,
            type: PaymentType.Chargeback,
        });
        const organization = await Organization.getByID(chargeback.organizationId!, true);

        try {
            await this.handlePaymentStatusUpdate({
                payment: chargeback,
                organization,
                status: PaymentStatus.Succeeded,
                paidAt: date,
            });
        } catch (e) {
            await this.deleteReversalPayment(chargeback);
            throw e;
        }
        return chargeback;
    }

    /**
     * Register a refund that already exists at the payment provider (e.g. detected via the
     * mollie-refunds cron because it was created in the provider's own dashboard). The (positive)
     * amount is allocated automatically across the balance items of the original payment.
     *
     * Pass the current status of the refund at the provider: refunds that are still being
     * processed stay pending locally until the provider reports them as executed.
     */
    static async registerRefund(
        payment: Payment,
        amount: number,
        date: Date,
        status: PaymentStatus.Pending | PaymentStatus.Succeeded = PaymentStatus.Succeeded,
    ) {
        const refund = await this.createReversalPayment({
            payment,
            type: PaymentType.Refund,
            amount,
        });
        const organization = await Organization.getByID(refund.organizationId!, true);

        try {
            await this.handlePaymentStatusUpdate({
                payment: refund,
                organization,
                status,
                paidAt: date,
            });
        } catch (e) {
            // Nothing is linked to the provider yet: safe to delete, the cron will retry later
            await this.deleteReversalPayment(refund);
            throw e;
        }
        return refund;
    }

    /**
     * Check the provider status of refunds of a source payment that are still pending locally,
     * and update them when the provider reports a final state (refunded or failed). Called when
     * the source payment is polled (e.g. because the provider called our webhook after a refund
     * status change) and via the mollie-refunds cron.
     */
    static async checkPendingRefunds(payment: Payment, organization: Organization) {
        if (payment.provider !== PaymentProvider.Mollie) {
            return;
        }

        const pendingRefunds = (
            await Payment.select().where('reversingPaymentId', payment.id).fetch()
        ).filter(
            (p) =>
                p.type === PaymentType.Refund &&
                (p.status === PaymentStatus.Pending || p.status === PaymentStatus.Created),
        );

        if (pendingRefunds.length === 0) {
            return;
        }

        const mollieService = await MollieService.create({ sellingOrganization: organization });
        if (!mollieService) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Missing Mollie credentials while checking pending refunds',
            });
            return;
        }

        for (const refund of pendingRefunds) {
            try {
                const { status } = await mollieService.getRefundStatus(refund);
                await this.handlePaymentStatusUpdate({ payment: refund, organization, status });
            } catch (error) {
                void reportException({
                    error,
                    boundary: 'backend.payment.check_pending_refund',
                    logger,
                    body: 'Failed to check pending refund',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
        }
    }

    /**
     * Create a refund via the API of the payment provider of the source payment.
     * The refunded balance items can differ from the balance items of the source payment.
     *
     * Currently only Mollie is supported. Payconiq and Stripe will follow later.
     */
    static async createRefund({
        organization,
        sourcePayment,
        balanceItems,
        adminUserId,
        customer,
    }: {
        organization: Organization;
        sourcePayment: Payment;
        /**
         * The (negative) prices per balance item that will be refunded
         */
        balanceItems: Map<BalanceItem, number>;
        adminUserId?: string | null;
        customer?: PaymentCustomer | null;
    }): Promise<Payment> {
        if (organization.id !== sourcePayment.organizationId) {
            throw new Error(
                'Unexpected organization for source payment, expected ' +
                    sourcePayment.organizationId +
                    ', received ' +
                    organization.id,
            );
        }

        if (sourcePayment.provider !== PaymentProvider.Mollie) {
            throw new SimpleError({
                code: 'refund_not_supported',
                message: 'Refunds are only supported for payments via Mollie for now',
                human: $t('%ZaK'),
            });
        }

        const refund = await this.createReversalPayment({
            payment: sourcePayment,
            type: PaymentType.Refund,
            balanceItems,
            adminUserId,
            customer,
        });

        let mollieRefund: { mollieRefundId: string; createdAt: Date; status: PaymentStatus };

        try {
            const mollieService = await MollieService.create({ sellingOrganization: organization });
            if (!mollieService) {
                throw new SimpleError({
                    code: 'refund_not_supported',
                    message: 'Missing Mollie credentials for organization ' + organization.id,
                    human: $t('%Zag'),
                });
            }

            mollieRefund = await mollieService.createRefund({
                payment: sourcePayment,
                amount: -refund.price,
                description: organization.name + ' ' + refund.id,
                metadata: {
                    refundPaymentId: refund.id,
                },
            });
        } catch (e) {
            // Mollie refused or never received the refund: it is safe to remove the local payment
            await this.deleteReversalPayment(refund);
            throw e;
        }

        // The refund now exists at Mollie and cannot be undone: never delete the local payment
        // from this point on. If one of the steps below fails, the refund stays pending locally
        // and the mollie-refunds cron will reconcile it later (via the link or via the
        // refundPaymentId metadata on the Mollie refund).
        const molliePayment = new MolliePayment();
        molliePayment.paymentId = refund.id;
        molliePayment.mollieId = mollieRefund.mollieRefundId;
        await molliePayment.save();

        // Most refunds are not executed immediately by Mollie (queued/pending/processing): only
        // mark the refund as succeeded once Mollie reports it as refunded. Status changes are
        // picked up via the payment webhook (pollStatus) and the mollie-refunds cron.
        await this.handlePaymentStatusUpdate({
            payment: refund,
            organization,
            status: mollieRefund.status,
            paidAt: mollieRefund.createdAt,
        });

        return refund;
    }

    /**
     * Create a (not yet succeeded) reversal payment (refund or chargeback) for an existing payment.
     * When no explicit balance items are provided, the amount is allocated across the balance items
     * of the original payment (taking into account earlier reversals of that payment).
     */
    static async createReversalPayment({
        payment,
        type,
        amount,
        balanceItems,
        adminUserId,
        customer,
    }: {
        payment: Payment;
        type: PaymentType.Refund | PaymentType.Chargeback;

        /**
         * Positive amount to reverse. Required when no explicit balance items are provided.
         * Ignored when balanceItems is set (the amount is calculated from the items).
         */
        amount?: number;

        /**
         * Optional explicit (negative) prices per balance item
         */
        balanceItems?: Map<BalanceItem, number>;
        adminUserId?: string | null;
        customer?: PaymentCustomer | null;
    }): Promise<Payment> {
        if (payment.status !== PaymentStatus.Succeeded) {
            throw new SimpleError({
                code: 'invalid_payment',
                message: 'Cannot reverse a payment that did not succeed',
                human: $t('%ZZz'),
            });
        }

        if (payment.price <= 0) {
            throw new SimpleError({
                code: 'invalid_payment',
                message: 'Cannot reverse a payment without a positive amount',
                human: $t('%ZaU'),
            });
        }

        // Earlier reversals of this payment (refunds and chargebacks) reduce the remaining
        // refundable amount. Pending reversals are included to prevent refunding twice.
        const previousReversals = (
            await Payment.select().where('reversingPaymentId', payment.id).fetch()
        ).filter((p) => p.status !== PaymentStatus.Failed);

        // Note: prices of reversals are negative
        const reversedAmount = previousReversals.reduce((total, p) => total + p.price, 0);
        const remaining = payment.price + reversedAmount;

        // The (negative) price per balance item id of the reversal we'll create
        const reversalPrices = new Map<string, number>();
        let price: number;
        let roundingAmount: number;
        let items: BalanceItem[];

        if (balanceItems) {
            // Note: individual items can have a positive price (e.g. reversing a discount),
            // only the total of the refund has to be negative
            let total = 0;
            for (const [balanceItem, itemPrice] of balanceItems) {
                if (payment.organizationId !== balanceItem.organizationId) {
                    throw new Error('Unexpected balance item from other organization');
                }

                if (itemPrice !== 0) {
                    reversalPrices.set(
                        balanceItem.id,
                        (reversalPrices.get(balanceItem.id) ?? 0) + itemPrice,
                    );
                }
                total += itemPrice;
            }

            if (total >= 0) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'The total price should be smaller than zero',
                    human: $t('%Zae'),
                    field: 'price',
                });
            }

            ({ price, roundingAmount } = this.round(total));
            items = [...balanceItems.keys()];
        } else if (
            type === PaymentType.Chargeback ||
            (amount === payment.price && previousReversals.length === 0)
        ) {
            // Reverse the original payment exactly: negate all balance item payments
            // (chargebacks always reverse the full amount, validated in registerChargeback)
            const balanceItemPayments = await BalanceItemPayment.select()
                .where('paymentId', payment.id)
                .fetch();

            for (const original of balanceItemPayments) {
                if (original.price !== 0) {
                    reversalPrices.set(
                        original.balanceItemId,
                        (reversalPrices.get(original.balanceItemId) ?? 0) - original.price,
                    );
                }
            }

            price = -payment.price;
            roundingAmount = -payment.roundingAmount;
            items = await BalanceItem.getByIDs(
                ...Formatter.uniqueArray(balanceItemPayments.map((b) => b.balanceItemId)),
            );
        } else {
            if (amount === undefined || amount <= 0) {
                throw new Error(
                    'Amount is required to create a reversal payment without explicit balance items',
                );
            }

            // Partial refund: allocate the amount across the balance items of the original payment,
            // reduced by what was already reversed on those items
            const balanceItemPayments = await BalanceItemPayment.select()
                .where('paymentId', payment.id)
                .fetch();
            const previousItems =
                previousReversals.length > 0
                    ? await BalanceItemPayment.select()
                          .where(
                              'paymentId',
                              previousReversals.map((p) => p.id),
                          )
                          .fetch()
                    : [];

            const available = new Map<string, number>();
            for (const original of balanceItemPayments) {
                available.set(
                    original.balanceItemId,
                    (available.get(original.balanceItemId) ?? 0) + original.price,
                );
            }
            for (const reversed of previousItems) {
                if (available.has(reversed.balanceItemId)) {
                    // Prices of reversals are negative
                    available.set(
                        reversed.balanceItemId,
                        available.get(reversed.balanceItemId)! + reversed.price,
                    );
                }
            }

            let remainingToAllocate = amount;
            for (const [balanceItemId, availableAmount] of available) {
                if (remainingToAllocate <= 0) {
                    break;
                }
                if (availableAmount <= 0) {
                    continue;
                }
                const allocated = Math.min(availableAmount, remainingToAllocate);
                reversalPrices.set(balanceItemId, -allocated);
                remainingToAllocate -= allocated;
            }

            // A small remainder can occur because the original payment was rounded to 1 cent
            if (remainingToAllocate >= 100 || remainingToAllocate <= -100) {
                throw new SimpleError({
                    code: 'refund_allocation_failed',
                    message:
                        'Could not allocate the refund amount across the balance items of payment ' +
                        payment.id,
                    human: $t('%Za5'),
                });
            }

            price = -amount;
            roundingAmount = -remainingToAllocate;
            items = await BalanceItem.getByIDs(
                ...Formatter.uniqueArray([...reversalPrices.keys()]),
            );
        }

        if (type === PaymentType.Refund && -price > remaining) {
            throw new SimpleError({
                code: 'refund_amount_too_high',
                message:
                    'The refund amount is higher than the remaining refundable amount of the payment',
                human: $t('%ZaP', {
                    amount: Formatter.price(-price),
                    remaining: Formatter.price(remaining),
                }),
            });
        }

        // Done validation
        const reversal = new Payment();

        // Who will receive this money?
        reversal.organizationId = payment.organizationId!;

        // Who paid
        reversal.payingUserId = payment.payingUserId;
        reversal.payingOrganizationId = payment.payingOrganizationId;
        // Prefer the customer (company/VAT details) of the payment that is being reversed, so the
        // VAT number cannot change between the payment and the refund. Only when the original
        // payment has no customer, the provided customer is used.
        reversal.customer = payment.customer ?? customer ?? null;

        reversal.status = PaymentStatus.Created;
        reversal.price = price;
        reversal.roundingAmount = roundingAmount;
        reversal.method = payment.method;
        reversal.type = type;
        reversal.mandateId = payment.mandateId;
        reversal.adminUserId = adminUserId !== undefined ? adminUserId : payment.adminUserId;

        reversal.provider = payment.provider;
        reversal.stripeAccountId = payment.stripeAccountId;
        reversal.reversingPaymentId = payment.id;
        await reversal.save();

        for (const [balanceItemId, itemPrice] of reversalPrices) {
            // Create one balance item payment to pay it in one payment
            const balanceItemPayment = new BalanceItemPayment();
            balanceItemPayment.balanceItemId = balanceItemId;
            balanceItemPayment.paymentId = reversal.id;
            balanceItemPayment.organizationId = reversal.organizationId;
            balanceItemPayment.price = itemPrice;
            await balanceItemPayment.save();
        }

        // Update cached balance items pending amount (only created balance items, because those are involved in the payment)
        await BalanceItemService.updatePaidAndPending(items);

        // Make sure clients refetch the orders these balance items belong to
        await BalanceItemService.markOrdersUpdated(items);

        // The reversal is pending: update the pending refund amount of the reversed payment
        await this.updateReversedPaymentsFor(reversal);

        return reversal;
    }

    /**
     * Delete a reversal payment that could not be completed (e.g. the payment provider refused the refund)
     */
    static async deleteReversalPayment(reversal: Payment) {
        try {
            const balanceItemPayments = await BalanceItemPayment.select()
                .where('paymentId', reversal.id)
                .fetch();
            for (const balanceItemPayment of balanceItemPayments) {
                await balanceItemPayment.delete();
            }
            await reversal.delete();

            const items = await BalanceItem.getByIDs(
                ...Formatter.uniqueArray(balanceItemPayments.map((b) => b.balanceItemId)),
            );
            await BalanceItemService.updatePaidAndPending(items);

            // Make sure clients refetch the orders these balance items belong to
            await BalanceItemService.markOrdersUpdated(items);

            // Update the (pending) refund amount of the reversed payment
            await this.updateReversedPaymentsFor(reversal);
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.payment.clean_up_reversal',
                logger,
                body: 'Failed to clean up reversal payment',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }
    }

    static async createPayment({
        balanceItems,
        organization,
        user,
        members,
        checkout,
        payingOrganization,
        serviceFeeType,
        createMandate,
        useMandate,
        paymentConfiguration,
        privatePaymentConfiguration,
        adminUserId,
        skipTransferEmail = false,
        hasTrustedCompany = false,
    }: {
        balanceItems: Map<BalanceItem, number>;
        organization: Organization;
        user: User | null;
        members?: Member[];
        checkout: Pick<
            Checkoutable<never>,
            'paymentMethod' | 'totalPrice' | 'customer' | 'cancelUrl' | 'redirectUrl'
        >;
        payingOrganization?: Organization | null;
        serviceFeeType: 'webshop' | 'members' | 'tickets' | 'system';
        createMandate: CreateMandateSettings | null;
        useMandate: PaymentMandate | null;
        paymentConfiguration: PaymentConfiguration;
        privatePaymentConfiguration: PrivatePaymentConfiguration;
        adminUserId?: string | null;
        skipTransferEmail?: boolean;
        /** See validateCustomer */
        hasTrustedCompany?: boolean;
    }) {
        // Balance items that aren't due yet and that aren't being paid now (amount 0) are not part of
        // this payment: a registration in its trial period is the main example, nothing is due during
        // the trial. They still have to be marked due and valid, so the registration is activated and
        // the amount is billed once the trial ends. Marking them via markPaid means the 'paid' side
        // effects run exactly once (guarded by the paidAt column), also when they are really paid later.
        //
        // Items that the caller does pay (a non-zero amount) are always part of the payment, even when
        // they have a dueAt: balance items that are due soon are part of the outstanding balance and
        // can be paid before their due date (and are charged by direct debit).
        const notDueYetBalanceItems = [...balanceItems.keys()].filter(
            (item) =>
                item.dueAt !== null &&
                item.dueAt > new Date() &&
                (balanceItems.get(item) ?? 0) === 0,
        );
        const payableBalanceItems = new Map(
            [...balanceItems].filter(([item]) => !notDueYetBalanceItems.includes(item)),
        );

        // Passing no payment keeps paid: false, so a trial period isn't shortened.
        const markNotDueYetValid = async () => {
            for (const balanceItem of notDueYetBalanceItems) {
                await BalanceItemService.markPaid(balanceItem, null, organization);
            }
        };

        if (payableBalanceItems.size === 0) {
            // Nothing to pay now, so no payment is created. The not-due-yet items still need to be
            // marked valid, otherwise their registration stays invisible.
            await markNotDueYetValid();
            return null;
        }

        // Calculate total price to pay
        const { price, roundingAmount, hasNegative, names } = this.calculateTotalPrice({
            balanceItems: payableBalanceItems,
            organization,
            members,
        });
        PaymentService.validateTotalPrice({ price, roundingAmount, checkout });

        const { customer, prefix } = await this.validateCustomer({
            user,
            checkout,
            payingOrganization,
            hasTrustedCompany,
        });
        this.validateVATRates({
            customer,
            sellingOrganization: organization,
            balanceItems: payableBalanceItems,
        });

        const { method, type, mandate } = await this.validatePaymentMethod({
            method: checkout.paymentMethod ?? PaymentMethod.Unknown,
            mandate: useMandate,
            createMandate: !!createMandate,
            customer,
            price,
            hasNegative,
            balanceItems: payableBalanceItems,
            paymentConfiguration,
            user,
            payingOrganization: payingOrganization ?? null,
            sellingOrganization: organization,
        });

        // Check URL's set fro online payments
        if (
            method !== PaymentMethod.Transfer &&
            method !== PaymentMethod.PointOfSale &&
            method !== PaymentMethod.Unknown &&
            (!checkout.redirectUrl || !checkout.cancelUrl) &&
            !mandate
        ) {
            throw new SimpleError({
                code: 'missing_fields',
                message:
                    'redirectUrl or cancelUrl is missing and is required for non-zero online payments',
                human: $t('%vq'),
            });
        }

        // Determine the payment provider (throws if invalid)
        const { provider, stripeAccount } = await organization.getPaymentProviderFor(
            method,
            mandate,
            privatePaymentConfiguration,
        );

        if (createMandate && !mandate) {
            if (provider !== PaymentProvider.Mollie) {
                throw new SimpleError({
                    code: 'cannot_create_mandate_for_provider',
                    message: 'Saving a payment method is not yet supported for this payment method',
                    human: $t('%1U0'),
                });
            }
        }

        // Done validation
        const payment = new Payment();

        // Who will receive this money?
        payment.organizationId = organization.id;

        // Who paid
        payment.payingUserId = !payingOrganization ? (user?.id ?? null) : null;
        payment.payingOrganizationId = payingOrganization?.id ?? null;
        payment.customer = customer;

        payment.status = PaymentStatus.Created;
        payment.paidAt = null;
        payment.price = price;
        payment.roundingAmount = roundingAmount;
        payment.method = method;
        payment.type = type;
        payment.createMandate = createMandate;
        payment.mandateId = mandate?.id ?? null;
        payment.adminUserId = adminUserId ?? null;

        if (price === 0) {
            payment.status = PaymentStatus.Succeeded;
            payment.paidAt = new Date();
        }

        payment.provider = provider;
        payment.stripeAccountId = stripeAccount?.id ?? null;
        await ServiceFeeHelper.setServiceFee(
            payment,
            organization,
            serviceFeeType,
            [...payableBalanceItems.entries()].map(([_, p]) => p),
        );
        await ServiceFeeHelper.setTransferFee({ payment, organization, stripeAccount });

        // Add transfer description
        if (payment.method === PaymentMethod.Transfer) {
            // remark: we cannot add the lastnames, these will get added in the frontend when it is decrypted
            payment.transferSettings = organization.mappedTransferSettings;

            if (!payment.transferSettings.iban) {
                throw new SimpleError({
                    code: 'no_iban',
                    message: 'No IBAN',
                    human: $t('%w2'),
                });
            }

            const groupedNames = Formatter.groupNamesByFamily(names);
            payment.generateDescription(
                organization,
                groupedNames,
                new Map([
                    ['name', groupedNames],
                    ['naam', groupedNames],
                    ['email', customer.email ?? user?.email ?? ''],
                    ['prefix', prefix],
                ]),
            );
        }

        await payment.save();

        // Create online payment and balance item payments
        let paymentUrl: string | null = null;
        let paymentQRCode: string | null = null;
        const description = organization.name + ' ' + payment.id;

        try {
            for (const [balanceItem, price] of payableBalanceItems) {
                // Create one balance item payment to pay it in one payment
                const balanceItemPayment = new BalanceItemPayment();
                balanceItemPayment.balanceItemId = balanceItem.id;
                balanceItemPayment.paymentId = payment.id;
                balanceItemPayment.organizationId = payment.organizationId;
                balanceItemPayment.price = price;

                await balanceItemPayment.save();
            }

            // Update cached balance items pending amount (only created balance items, because those are involved in the payment)
            await BalanceItemService.updatePaidAndPending([...payableBalanceItems.keys()]);

            // Update balance items
            if (payment.method === PaymentMethod.Transfer) {
                // Send a small reminder email
                try {
                    if (!skipTransferEmail) {
                        await this.sendTransferEmail(
                            customer,
                            user?.id ?? null,
                            organization,
                            payment,
                        );
                    }
                } catch (error) {
                    void reportException({
                        error,
                        boundary: 'backend.payment.send_transfer_email',
                        logger,
                        body: 'Failed to send transfer email',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                }
            } else if (
                payment.method !== PaymentMethod.PointOfSale &&
                payment.method !== PaymentMethod.Unknown
            ) {
                if ((!checkout.redirectUrl || !checkout.cancelUrl) && !mandate) {
                    throw new Error('Should have been caught earlier');
                }

                const _redirectUrl = new URL(
                    checkout.redirectUrl ?? 'https://' + STAMHOOFD.domains.dashboard,
                );
                _redirectUrl.searchParams.set('paymentId', payment.id);
                _redirectUrl.searchParams.set(
                    'organizationId',
                    payment.payingOrganizationId ?? organization.id,
                ); // makes sure the client uses the token associated with this organization when fetching payment polling status

                const _cancelUrl = new URL(
                    checkout.cancelUrl ?? 'https://' + STAMHOOFD.domains.dashboard,
                );
                _cancelUrl.searchParams.set('paymentId', payment.id);
                _cancelUrl.searchParams.set('cancel', 'true');
                _cancelUrl.searchParams.set(
                    'organizationId',
                    payment.payingOrganizationId ?? organization.id,
                ); // makes sure the client uses the token associated with this organization when fetching payment polling status

                const redirectUrl = _redirectUrl.href;
                const cancelUrl = _cancelUrl.href;

                const webhookUrl =
                    'https://' +
                    organization.getApiHost() +
                    '/v' +
                    Version +
                    '/payments/' +
                    encodeURIComponent(payment.id) +
                    '?exchange=true';

                if (payment.provider === PaymentProvider.Stripe) {
                    if (createMandate || mandate) {
                        // Already checked, but for security
                        throw new Error('Unsupported');
                    }
                    if (!customer.email) {
                        throw new SimpleError({
                            code: 'missing_email',
                            message: 'Email address is required for online payments via Stripe',
                            human: $t('%1SJ'),
                        });
                    }
                    const stripeResult = await StripeHelper.createPayment({
                        payment,
                        stripeAccount,
                        redirectUrl,
                        cancelUrl,
                        statementDescriptor: organization.name,
                        metadata: {
                            organization: organization.id,
                            user: user?.id,
                            payment: payment.id,
                        },
                        i18n: Context.i18n,
                        organization,
                        customer: {
                            name: customer.name ?? names[0]?.name ?? $t('%Gr'),
                            email: customer.email,
                        },
                    });
                    paymentUrl = stripeResult.paymentUrl;
                } else if (payment.provider === PaymentProvider.Mollie) {
                    const mollieResult = await MollieService.createPayment({
                        payment,
                        redirectUrl,
                        cancelUrl,
                        webhookUrl,
                        description,
                        metadata: {
                            organization: organization.id,
                            user: user?.id,
                            payment: payment.id,
                        },
                        sellingOrganization: organization,
                        payingOrganization: payingOrganization ?? null,
                        user,
                        customer,
                        mandate,
                    });
                    paymentUrl = mollieResult.paymentUrl;
                } else if (payment.provider === PaymentProvider.Payconiq) {
                    if (createMandate || mandate) {
                        // Already checked, but for security
                        throw new Error('Unsupported');
                    }
                    ({ paymentUrl, paymentQRCode } = await PayconiqPayment.createPayment(
                        payment,
                        organization,
                        description,
                        redirectUrl,
                        webhookUrl,
                    ));
                } else if (payment.provider === PaymentProvider.Buckaroo) {
                    if (createMandate || mandate) {
                        // Already checked, but for security
                        throw new Error('Unsupported');
                    }

                    // Increase request timeout because buckaroo is super slow (in development)
                    Context.request.request?.setTimeout(60 * 1000);
                    const buckaroo = new BuckarooHelper(
                        organization.privateMeta?.buckarooSettings?.key ?? '',
                        organization.privateMeta?.buckarooSettings?.secret ?? '',
                        organization.privateMeta.useTestPayments ??
                            STAMHOOFD.environment !== 'production',
                    );
                    const ip = Context.request.getIP();
                    paymentUrl = await buckaroo.createPayment(
                        payment,
                        ip,
                        description,
                        redirectUrl,
                        webhookUrl,
                    );
                    await payment.save();

                    // TypeScript doesn't understand that the status can change and isn't a const....
                    if ((payment.status as any) === PaymentStatus.Failed) {
                        throw new SimpleError({
                            code: 'payment_failed',
                            message: $t('%w3', {
                                method: PaymentMethodHelper.getName(payment.method),
                            }),
                        });
                    }
                }
            }
        } catch (e) {
            await PaymentService.handlePaymentStatusUpdate({
                payment,
                organization,
                status: PaymentStatus.Failed,
            });
            throw e;
        }

        // The items that aren't due yet are not paid by this payment, so they are marked valid separately
        await markNotDueYetValid();

        // TypeScript thinks status cannot change to Failed, but it can.
        if (
            payment.status === PaymentStatus.Succeeded ||
            (payment.status as PaymentStatus) === PaymentStatus.Failed
        ) {
            // force update
            const updateTo = payment.status;
            payment.status = PaymentStatus.Created;
            await PaymentService.handlePaymentStatusUpdate({
                payment,
                organization,
                status: updateTo,
            });
        } else if (
            payment.method === PaymentMethod.Transfer ||
            payment.method === PaymentMethod.PointOfSale ||
            payment.method === PaymentMethod.Unknown ||
            (payment.method === PaymentMethod.DirectDebit && mandate)
        ) {
            // Mark valid (not same as paid) if needed
            let hasBundleDiscount = false;
            try {
                for (const [balanceItem] of payableBalanceItems) {
                    // Mark valid
                    await BalanceItemService.markPaid(balanceItem, payment, organization);

                    if (balanceItem.type === BalanceItemType.RegistrationBundleDiscount) {
                        hasBundleDiscount = true;
                    }
                }
            } finally {
                // markPaid makes hidden balance items due and saves them with the pending amount from
                // before this payment, which resets their open amount to the full price: calculate it again
                await BalanceItemService.updatePaidAndPending([...payableBalanceItems.keys()]);
            }

            // Flush balance caches so we return an up-to-date balance
            if (hasBundleDiscount) {
                await BalanceItemService.flushRegistrationDiscountsCache();
            }
        }

        return {
            payment,
            provider,
            stripeAccount,
            paymentUrl,
            paymentQRCode,
        };
    }

    static async sendTransferEmail(
        customer: PaymentCustomer,
        userId: string | null,
        organization: Organization,
        payment: Payment,
    ) {
        const email = customer.dynamicEmail;
        if (!email) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Skipped transfer email because of missing email address',
            });
            return;
        }
        const paymentGeneral = await payment.getGeneralStructure();
        const groupIds = paymentGeneral.groupIds;

        const replacements = getEmailReplacementsForPayment(
            paymentGeneral,
            await buildReplacementOptions([paymentGeneral]),
        );

        const recipients = [
            Recipient.create({
                firstName: customer.firstName,
                lastName: customer.lastName,
                email: email,
                userId,
                replacements,
            }),
        ];

        let group: Group | undefined | null = null;

        if (groupIds.length === 1) {
            group = await Group.getByID(groupIds[0]);
        }

        // Create e-mail builder
        await sendEmailTemplate(organization, {
            template: {
                type: groupIds.length
                    ? EmailTemplateType.RegistrationTransferDetails
                    : EmailTemplateType.RegistrationTransferDetails,
                group,
            },
            type: 'transactional',
            recipients,
        });
    }

    static async validateMandate({
        method,
        paymentConfiguration,
        mandate,
        payingOrganization,
        sellingOrganization,
        user,
    }: {
        method: PaymentMethod;
        paymentConfiguration: PaymentConfiguration;
        mandate: PaymentMandate;
        payingOrganization: Organization | null;
        sellingOrganization: Organization;
        user: User | null;
    }) {
        if (!paymentConfiguration.enableMandates) {
            throw new SimpleError({
                code: 'mandates_disabled',
                message: 'Cannot pay with mandate',
                human: $t('%1SK'),
            });
        }

        // Validate mandate + update payment method based on the mandate
        if (method !== PaymentMethod.Unknown) {
            throw new SimpleError({
                code: 'invalid_data',
                message: 'Cannot combine setting mandate with method',
            });
        }

        const allMandates = await PaymentMandateService.getMandates({
            payingOrganization,
            sellingOrganization,
            user,
        });

        const existingMandate = allMandates.find(
            (m) => m.id === mandate.id && m.provider === mandate.provider,
        );
        if (!existingMandate) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Mandate not found',
                human: $t('%1TQ'),
                field: 'mandateId',
            });
        }

        if (existingMandate.status !== PaymentMandateStatus.Valid) {
            throw new SimpleError({
                code: 'mandate_not_valid',
                message: 'Mandate not valid',
                human: $t('%1QA'),
                field: 'mandateId',
            });
        }

        if (existingMandate.isBlocked) {
            throw new SimpleError({
                code: 'mandate_blocked',
                message: 'Mandate is blocked',
                human: $t('%Zqv'),
                field: 'mandateId',
            });
        }
        return existingMandate;
    }

    static async validatePaymentMethod({
        method,
        customer,
        price,
        hasNegative,
        balanceItems,
        paymentConfiguration,
        mandate,
        payingOrganization,
        sellingOrganization,
        user,
        createMandate,
    }: {
        method: PaymentMethod;
        customer: PaymentCustomer;
        price: number;
        hasNegative: boolean;
        balanceItems: Map<BalanceItem, number>;
        paymentConfiguration: PaymentConfiguration;
        mandate: PaymentMandate | null;
        payingOrganization: Organization | null;
        sellingOrganization: Organization;
        user: User | null;
        createMandate: boolean;
    }) {
        if (price === 0) {
            if (balanceItems.size === 0) {
                throw new Error('Empty payment');
            }

            // We still need to validate the mandate, because
            // we still allow setting a new default payment method
            // for zero payments
            // - e.g. activating a new package with an existing mandate
            const existingMandate = mandate
                ? await this.validateMandate({
                      method,
                      mandate,
                      paymentConfiguration,
                      payingOrganization,
                      sellingOrganization,
                      user,
                  })
                : null;

            if (createMandate && !existingMandate) {
                throw new SimpleError({
                    code: 'cannot_create_mandate_without_payment',
                    message: 'Cannot create saved payment method without payment of a small amount',
                    human: $t('%1Ss'),
                });
            }

            // Create an egalizing payment
            if (hasNegative) {
                return {
                    method: PaymentMethod.Unknown,
                    type: PaymentType.Reallocation,
                    mandate: existingMandate,
                };
            }

            return {
                // Free purchase
                method: PaymentMethod.Unknown,
                type: PaymentType.Payment,
                mandate: existingMandate,
            };
        }

        if (mandate) {
            const existingMandate = await this.validateMandate({
                method,
                mandate,
                paymentConfiguration,
                payingOrganization,
                sellingOrganization,
                user,
            });

            switch (existingMandate.type) {
                case PaymentMandateType.CreditCard:
                    return {
                        mandate: existingMandate,
                        method: PaymentMethod.CreditCard,
                        type: PaymentType.Payment,
                    };
                case PaymentMandateType.DirectDebit:
                    return {
                        mandate: existingMandate,
                        method: PaymentMethod.DirectDebit,
                        type: PaymentType.Payment,
                    };
            }

            throw new Error('Unsupported mandate type');
        }

        if (createMandate) {
            if (!paymentConfiguration.enableMandates) {
                throw new SimpleError({
                    code: 'mandates_disabled',
                    message: 'Cannot pay with mandate',
                    human: $t('%1R1'),
                });
            }
        }

        if (method === PaymentMethod.Unknown) {
            throw new SimpleError({
                code: 'invalid_data',
                message: $t('%vy'),
            });
        }

        // Validate payment method
        const allowedPaymentMethods = paymentConfiguration.getAvailablePaymentMethods({
            amount: price,
            customer: customer,
            forMandate: createMandate,
        });

        if (!allowedPaymentMethods.includes(method)) {
            throw new SimpleError({
                code: 'invalid_payment_method',
                message: $t('%vp'),
            });
        }

        return {
            method,
            type: PaymentType.Payment,
            mandate: null,
        };
    }

    static validateVATRates({
        customer,
        sellingOrganization,
        balanceItems,
    }: {
        customer: PaymentCustomer;
        sellingOrganization: Organization;
        balanceItems: Map<BalanceItem, number>;
    }) {
        // Validate VAT rates for this customer
        const seller = VATService.getDefaultCompanyForOrganization(sellingOrganization);
        const excempt = VATService.isVATExcempt({
            company: customer.company,
            sellingOrganization,
        });

        // Reverse charged vat applicable?
        if (excempt) {
            // Check VAT Exempt is set on each an every balance item with a non-zero price
            for (const [item] of balanceItems) {
                if (item.VATExcempt === VATExcemptReason.MultiPurposeVoucher) {
                    // The VAT is due when the voucher is used
                    continue;
                }
                if (
                    item.VATExcempt !== VATExcemptReason.IntraCommunityServices &&
                    item.VATExcempt !== VATExcemptReason.IntraCommunityGoods
                ) {
                    throw new SimpleError({
                        code: 'VAT_error',
                        message:
                            'Intra community VAT reverse charge not supported for this purchase',
                        human: $t('%1LI'),
                    });
                }

                // We also need to know the VAT rate exactly to be sure the VAT is removed from the purchase
                // If VAT is not included, we don't need to know the VAT percentage until the payment is invoiced
                if (item.VATPercentage === null && item.VATIncluded) {
                    throw new SimpleError({
                        code: 'VAT_error',
                        message:
                            'Intra community VAT reverse charge is not supported for this purchase because of missing VAT rates',
                        human: $t('%1LJ'),
                    });
                }
            }
        } else {
            // Fine to just not have setup VAT rates yet if the price is guaranteed to include VAT
            for (const [item] of balanceItems) {
                if (
                    item.VATExcempt === VATExcemptReason.IntraCommunityGoods ||
                    item.VATExcempt === VATExcemptReason.IntraCommunityServices
                ) {
                    throw new SimpleError({
                        code: 'VAT_error',
                        message: 'Unexpected reverse charge applied',
                        human: $t('%1LK'),
                    });
                }

                if (seller && seller.VATNumber) {
                    if (!item.VATIncluded && item.VATPercentage === null) {
                        throw new SimpleError({
                            code: 'VAT_error',
                            message: 'Missing VAT percentage',
                            human: $t('%1LL'),
                        });
                    }
                }
            }
        }

        /* if (seller && seller.VATNumber && seller.address && customer.company) {
            // B2B validation
            if (!customer.company.address) {
                throw new SimpleError({
                    code: 'missing_field',
                    message: 'Company address missing',
                    human: $t('%1LH'),
                    field: 'customer.company.address',
                });
            }

        }
        else {
            // B2C / C2B / C2C

            // You cannot buy balance items with VAT if you didn't set up a VAT number.
            for (const [item] of balanceItems) {
                if (item.VATExcempt === VATExcemptReason.IntraCommunityGoods || item.VATExcempt === VATExcemptReason.IntraCommunityServices) {
                    throw new SimpleError({
                        code: 'VAT_error',
                        message: 'Unexpected reverse charge applied',
                        human: $t('%1LK'),
                    });
                }

                if (seller && seller.VATNumber) {
                    if (!item.VATIncluded && item.VATPercentage === null) {
                        throw new SimpleError({
                            code: 'VAT_error',
                            message: 'Missing VAT percentage',
                            human: $t('%1LL'),
                        });
                    }
                }
            }
        } */

        return { seller };
    }
}
