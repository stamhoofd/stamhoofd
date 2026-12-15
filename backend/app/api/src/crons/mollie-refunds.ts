import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { registerCron } from '@stamhoofd/crons';
import { MolliePayment, MollieToken, Organization, Payment } from '@stamhoofd/models';
import { PaymentStatus, PaymentType } from '@stamhoofd/structures';
import type { ListRefundResponseStatus } from 'mollie-api-typescript/models';
import { MollieService } from '../services/MollieService.js';
import { PaymentService } from '../services/PaymentService.js';

const logger = logs.getLogger('@stamhoofd/backend');

registerCron('mollie-refunds', checkMollieRefunds);

/**
 * Refunds created before this date are ignored: those were created before
 * refund detection existed and have been handled manually.
 */
export const MOLLIE_REFUNDS_MINIMUM_DATE = new Date('2026-06-22T00:00:00.000Z');

let lastRun: Date | null = null;
export async function checkMollieRefunds() {
    if (STAMHOOFD.environment !== 'development') {
        if (lastRun && new Date().getTime() - lastRun.getTime() < 1000 * 60 * 60 * 12) {
            return;
        }
        lastRun = new Date();
    }
    await doCheckMollieRefunds(false);
}

export async function doCheckMollieRefunds(checkAll = false) {
    if (STAMHOOFD.environment !== 'development') {
        logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Checking Mollie refunds' });
    }

    // Loop all mollie tokens
    for await (const token of MollieToken.select().limit(1).all({}, 'organizationId')) {
        const sellingOrganization = await Organization.getByID(token.id);
        if (sellingOrganization) {
            const service = await MollieService.create({ sellingOrganization });
            if (service) {
                await checkMollieRefundsFor(service, checkAll);
            }
        }
    }
}

export async function checkMollieRefundsFor(service: MollieService, checkAll = false) {
    if (STAMHOOFD.environment !== 'development') {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Checking organization refunds',
        });
    }

    // Check last 7 days
    const offset = new Date(Date.now() - 1000 * 60 * 60 * 24 * 7);

    const pages = await service.client.refunds.all({ sort: 'desc', limit: 250 });

    pagesLoop: for await (const page of pages) {
        for (const refund of page.result.embedded.refunds) {
            const createdAt = new Date(refund.createdAt);

            if (createdAt < MOLLIE_REFUNDS_MINIMUM_DATE) {
                break pagesLoop;
            }

            if (!checkAll && createdAt < offset) {
                break pagesLoop;
            }

            // Check if this refund is already registered (refunds created via the API are linked on
            // creation, so we cannot break here: an older refund created in the Mollie UI could still
            // be unhandled). Registered refunds that are still pending locally are reconciled: Mollie
            // refunds can still fail or be canceled until they are actually executed.
            const existingRefund = await MolliePayment.select()
                .where('mollieId', refund.id)
                .first(false);
            if (existingRefund) {
                await reconcileRefundStatus(existingRefund.paymentId, refund.status, createdAt);
                continue;
            }

            // Refunds that were canceled or failed before we ever registered them can be ignored
            if (refund.status === 'canceled' || refund.status === 'failed') {
                continue;
            }

            // Safety net: when creating a refund via the API succeeded, but saving the link afterwards
            // failed, the local refund payment already exists. Restore the link instead of registering
            // the refund twice (the metadata is set in PaymentService.createRefund).
            const metadata = refund.metadata as { refundPaymentId?: string } | null;
            if (metadata?.refundPaymentId) {
                const localRefund = await Payment.getByID(metadata.refundPaymentId);
                if (
                    localRefund &&
                    localRefund.type === PaymentType.Refund &&
                    localRefund.organizationId === service.sellingOrganization.id
                ) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Restoring missing Mollie refund link',
                    });
                    try {
                        const link = new MolliePayment();
                        link.paymentId = localRefund.id;
                        link.mollieId = refund.id;
                        await link.save();

                        await reconcileRefundStatus(localRefund.id, refund.status, createdAt);
                    } catch (error) {
                        void reportException('backend.payment.restore_mollie_refund', error);
                        logger.emit({
                            severityNumber: SeverityNumber.ERROR,
                            body: 'Failed to restore Mollie refund link',
                            attributes: { errorType: errorDiagnostics(error).errorType },
                        });
                    }
                    continue;
                }
            }

            if (refund.paymentId) {
                const molliePayment = await MolliePayment.select()
                    .where('mollieId', refund.paymentId)
                    .first(false);
                if (molliePayment) {
                    const payment = await Payment.getByID(molliePayment.paymentId);
                    if (payment) {
                        try {
                            const amount = Math.round(parseFloat(refund.amount.value) * 100) * 100;
                            const status =
                                MollieService.refundStatusToPaymentStatus(refund.status) ===
                                PaymentStatus.Succeeded
                                    ? PaymentStatus.Succeeded
                                    : PaymentStatus.Pending;
                            const createdPayment = await PaymentService.registerRefund(
                                payment,
                                amount,
                                createdAt,
                                status,
                            );

                            // Link Mollie refund ID (so we don't register it twice and can set the settlement later)
                            const molliePayment = new MolliePayment();
                            molliePayment.paymentId = createdPayment.id;
                            molliePayment.mollieId = refund.id;
                            await molliePayment.save();
                        } catch (error) {
                            void reportException('backend.payment.register_mollie_refund', error);
                            logger.emit({
                                severityNumber: SeverityNumber.ERROR,
                                body: 'Failed to register Mollie refund',
                                attributes: { errorType: errorDiagnostics(error).errorType },
                            });
                        }
                    }
                } else {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Mollie refund payment not found',
                    });
                }
            }
        }
    }

    if (STAMHOOFD.environment !== 'development') {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Finished checking organization refunds',
        });
    }
}

/**
 * Update a locally registered refund that is still pending when Mollie reports a final status
 * (refunded, failed or canceled).
 */
async function reconcileRefundStatus(
    paymentId: string,
    mollieStatus: ListRefundResponseStatus,
    createdAt: Date,
) {
    const payment = await Payment.getByID(paymentId);
    if (!payment || !payment.organizationId) {
        return;
    }

    if (payment.status !== PaymentStatus.Pending && payment.status !== PaymentStatus.Created) {
        return;
    }

    const status = MollieService.refundStatusToPaymentStatus(mollieStatus);
    if (status === payment.status) {
        return;
    }

    const organization = await Organization.getByID(payment.organizationId);
    if (!organization) {
        return;
    }

    try {
        await PaymentService.handlePaymentStatusUpdate({
            payment,
            organization,
            status,
            paidAt: createdAt,
        });
    } catch (error) {
        void reportException('backend.payment.reconcile_mollie_refund', error);
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Failed to reconcile refund status',
            attributes: { errorType: errorDiagnostics(error).errorType },
        });
    }
}
