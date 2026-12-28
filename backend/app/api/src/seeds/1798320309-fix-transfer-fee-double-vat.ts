import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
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
 * balance item. Lowers the unit price of those balance items to the fees excluding VAT. The VAT
 * settings stay the same, because the balance item can already be invoiced.
 *
 * Organizations that were exempt from VAT at the time of the payment were charged correctly. Their
 * exemption can have changed since, so this is checked per payment, not on the balance item.
 *
 * A balance item is only changed if its price is exactly the sum of the charged fees of that day.
 * After the correction that is no longer the case, so running this again changes nothing and logs
 * the corrected balance items as skipped.
 *
 * A payment that is not invoiced yet can't be invoiced as long as it is higher than the corrected
 * price. That is intended: the invoice is created after the difference is refunded or settled.
 *
 * Balance items with a pending payment are not changed. The balance would end below zero when that
 * payment succeeds, while an earlier failed payment is only cleared at a balance of exactly zero.
 *
 * Payments that are not charged yet get the fee excluding VAT, so the transfer-fees cron charges the
 * correct amount. Payments that are already charged are not changed.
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
    let correct = 0;
    let skipped = 0;
    let pending = 0;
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
                    const unitPrice = await getCorrectUnitPrice(item);
                    if (unitPrice === null) {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Skipped transfer fee balance item: price does not match its payments',
                            attributes: { balanceItemId: item.id },
                        });
                        skipped++;
                        return;
                    }

                    if (unitPrice === item.unitPrice) {
                        correct++;
                        return;
                    }

                    if (item.pricePending !== 0) {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Skipped transfer fee balance item: it has a pending payment',
                            attributes: { balanceItemId: item.id },
                        });
                        pending++;
                        return;
                    }

                    difference += item.unitPrice - unitPrice;
                    item.unitPrice = unitPrice;
                    await item.save();
                    BalanceItemService.scheduleUpdate(item);
                    fixed++;
                });
            }
        },
    });

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: `Finished fixing double VAT on transfer fees: ${fixed} fixed (${Formatter.price(difference)} excl. VAT), ${correct} already correct, ${pending} skipped because of a pending payment, ${skipped} skipped because the price does not match.`,
    });
}

/**
 * The sum of the fees excluding VAT, or null if the balance item can't be matched with its payments.
 */
async function getCorrectUnitPrice(item: BalanceItem): Promise<number | null> {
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
    let correct = 0;

    for (const payment of payments) {
        const fee = getFeeWithoutVAT(payment);
        if (
            payment.transferFeeManualCharged !== addVAT(fee) &&
            payment.transferFeeManualCharged !== fee
        ) {
            return null;
        }

        charged += payment.transferFeeManualCharged;
        correct += fee;
    }

    return item.unitPrice === charged ? correct : null;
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
