import { logs, SeverityNumber } from '@opentelemetry/api';
import { Database, Migration } from '@stamhoofd/node-database';
import { BalanceItem, Payment } from '@stamhoofd/models';
import { QueryableModel } from '@stamhoofd/node-sql';
import {
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    PaymentMethod,
    PaymentProvider,
} from '@stamhoofd/structures';
import { Formatter, STMath } from '@stamhoofd/utility';

import { SeedTools } from '../helpers/SeedTools.js';
import { BalanceItemService } from '../services/BalanceItemService.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * The transfer fees of Buckaroo payments were stored including VAT, and VAT was added again on the
 * balance item. Lowers the unit price of those balance items, and the charged fees of their payments,
 * to the fees excluding VAT. The VAT settings stay the same, because the balance item can already be
 * invoiced.
 *
 * Organizations that were exempt from VAT at the time of the payment were charged correctly. Their
 * exemption can have changed since, so this is checked per payment, not on the balance item.
 *
 * A balance item is only changed if its price is exactly the sum of the charged fees of that day. The
 * balance item and its payments are changed in one transaction, so that stays the case when this
 * stops halfway, and running it again counts the corrected balance items as already correct.
 *
 * A payment that is not invoiced yet can't be invoiced as long as it is higher than the corrected
 * price. That is intended: the invoice is created after the difference is refunded or settled.
 *
 * Payments that are not charged yet get the fee excluding VAT, so the transfer-fees cron charges the
 * correct amount.
 */
export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    await fixUnchargedPayments();
    await fixBalanceItems();
});

async function fixUnchargedPayments() {
    let fixed = 0;

    const { total } = await SeedTools.loopBatched({
        query: Payment.select()
            .where('provider', PaymentProvider.Buckaroo)
            .where('transferFeeManual', '>', 0)
            .where('transferFeeManualCharged', 0),
        batchSize: 100,
        batchAction: async (payments: Payment[]) => {
            for (const payment of payments) {
                if (QueryableModel.shutdownMigrations) {
                    throw new Error('Stopping migration gracefully');
                }

                const fee = getFeeWithoutVAT(payment);
                if (payment.transferFeeManual !== addVAT(fee)) {
                    continue;
                }

                // The cron can charge the payment in the meantime
                const { changedRows } = await Payment.update()
                    .where('id', payment.id)
                    .where('transferFeeManualCharged', 0)
                    .set('transferFeeManual', fee)
                    .update();
                fixed += changedRows;
            }
        },
    });

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: `Finished fixing double VAT on uncharged transfer fees: ${fixed} fixed of ${total} payments.`,
    });
}

async function fixBalanceItems() {
    let fixed = 0;
    let fixedPayments = 0;
    let correct = 0;
    let skipped = 0;
    let difference = 0;

    await SeedTools.loopBatched({
        query: BalanceItem.select()
            .where('type', BalanceItemType.TransferFee)
            .where('status', BalanceItemStatus.Due)
            .where('VATIncluded', false),
        batchSize: 100,
        batchAction: async (items: BalanceItem[]) => {
            for (const { id, relations } of items) {
                if (
                    relations.get(BalanceItemRelationType.PaymentProvider)?.id !==
                    PaymentProvider.Buckaroo
                ) {
                    continue;
                }

                if (QueryableModel.shutdownMigrations) {
                    throw new Error('Stopping migration gracefully');
                }

                await BalanceItemService.runLocked([id], async ([item]) => {
                    const payments = await getChargedPayments(item);
                    if (payments === null) {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Skipped transfer fee balance item: price does not match its payments',
                            attributes: { balanceItemId: item.id },
                        });
                        skipped++;
                        return;
                    }

                    const wrongPayments = payments.filter(
                        (p) => p.transferFeeManualCharged !== getFeeWithoutVAT(p),
                    );
                    if (wrongPayments.length === 0) {
                        correct++;
                        return;
                    }

                    const oldUnitPrice = item.unitPrice;
                    item.unitPrice = payments.reduce((sum, p) => sum + getFeeWithoutVAT(p), 0);

                    await Database.beginTransaction(async () => {
                        await item.save();

                        for (const payment of wrongPayments) {
                            const fee = getFeeWithoutVAT(payment);
                            await Payment.update()
                                .where('id', payment.id)
                                .set('transferFeeManual', fee)
                                .set('transferFeeManualCharged', fee)
                                .update();
                        }
                    });

                    BalanceItemService.scheduleUpdate(item);
                    difference += oldUnitPrice - item.unitPrice;
                    fixed++;
                    fixedPayments += wrongPayments.length;
                });
            }
        },
    });

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: `Finished fixing double VAT on transfer fees: ${fixed} fixed (${Formatter.price(difference)} excl. VAT) with ${fixedPayments} payments, ${correct} already correct, ${skipped} skipped because the price does not match.`,
    });
}

/**
 * The payments whose fees are charged in the balance item, or null if they do not match its price.
 */
async function getChargedPayments(item: BalanceItem): Promise<Payment[] | null> {
    if (!item.payingOrganizationId || !item.startDate || item.quantity !== 1) {
        return null;
    }

    const payments = await Payment.select()
        .where('organizationId', item.payingOrganizationId)
        .where('provider', PaymentProvider.Buckaroo)
        .where('transferFeeManualCharged', '>', 0)
        .where('createdAt', '>=', item.startDate)
        .where('createdAt', '<', Formatter.luxon(item.startDate).plus({ days: 1 }).toJSDate())
        .fetch();

    let charged = 0;

    for (const payment of payments) {
        const fee = getFeeWithoutVAT(payment);
        if (
            payment.transferFeeManualCharged !== addVAT(fee) &&
            payment.transferFeeManualCharged !== fee
        ) {
            return null;
        }

        charged += payment.transferFeeManualCharged;
    }

    return item.unitPrice === charged ? payments : null;
}

/**
 * The fee including VAT, rounded to 1 cent, as it was stored by mistake.
 */
function addVAT(fee: number) {
    return STMath.round((fee * 121) / 100 / 100) * 100;
}

/**
 * These rates never changed in the period of the bug.
 */
function getFeeWithoutVAT(payment: Payment) {
    const price = STMath.round(payment.price / 100);
    const calculateFee = (fixed: number, percentageTimes100: number) =>
        STMath.round(fixed + Math.max(1, (price * percentageTimes100) / 100 / 100)) * 100;

    if (payment.method === PaymentMethod.iDEAL) {
        return calculateFee(21, 20);
    }
    if (payment.method === PaymentMethod.Bancontact) {
        return calculateFee(24, 20);
    }
    return calculateFee(25, 150);
}
