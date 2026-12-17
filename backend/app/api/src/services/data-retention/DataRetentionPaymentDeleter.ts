import { AuditLog, BalanceItem, Invoice, Payment } from '@stamhoofd/models';
import { InvoiceCounter } from '@stamhoofd/models/helpers/InvoiceCounter.js';

import { AuditLogService } from '../AuditLogService.js';
import { BalanceItemService } from '../BalanceItemService.js';
import type { DeletionLogBatch, DeletionLogRef } from '../DeletionLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { InvoiceService } from '../InvoiceService.js';
import { DataRetentionPaymentGroupLoader } from './DataRetentionPaymentGroupLoader.js';

export type PaymentGroupIds = {
    balanceItemIds: string[];
    paymentIds: string[];
    invoiceIds: string[];
};

export function getPaymentGroupDeletionLogEntries(ids: PaymentGroupIds): DeletionLogRef[] {
    return [
        ...ids.invoiceIds.map((id) => ({ type: 'retention-deleted-invoice', id }) as const),
        ...ids.paymentIds.map((id) => ({ type: 'retention-deleted-payment', id }) as const),
        ...ids.balanceItemIds.map(
            (id) => ({ type: 'retention-deleted-balance-item', id }) as const,
        ),
    ];
}

/**
 * Deletes payments, balance items and invoices that belong together, for data retention.
 * Not used by administrators: deleting a balance item by hand only cancels it.
 */
export class DataRetentionPaymentDeleter {
    /**
     * Writes to the deletion log first, so the group is deleted again after a backup is restored.
     *
     * The invoices go first: invoiced_balance_items.balanceItemId is ON DELETE RESTRICT. Their last number is kept,
     * so the numbering continues when every invoice of the organization is gone. Deleting the payments cascades to
     * balance_item_payments and the provider payments, and detaches the payout lines (payment_settlements), fees and
     * charges of Stamhoofd, which stay. The audit log lines of the parts go with them.
     *
     * With onlyIfUnchanged, the group is loaded again while its balance items are locked, and nothing is deleted when it
     * has a part that is not in ids (e.g. a payment that arrived after the plan was checked again). Its parts are then
     * removed from the deletion log again. Returns whether the group was deleted.
     *
     * @param options.log the batch of the deletion log that already holds the parts
     */
    static async delete(
        ids: PaymentGroupIds,
        {
            onlyIfUnchanged = false,
            log: batch,
        }: { onlyIfUnchanged?: boolean; log?: DeletionLogBatch } = {},
    ): Promise<boolean> {
        const entries = getPaymentGroupDeletionLogEntries(ids);
        if (onlyIfUnchanged && !(await this.isUnchanged(ids))) {
            // Checked before writing to the deletion log, and again in the lock below
            await batch?.remove(entries);
            return false;
        }

        const log = await DeletionLogService.addToBatch(entries, batch);

        const balanceItems = await BalanceItemService.runLocked(
            ids.balanceItemIds,
            async (items) => {
                // Paying and reallocating take the same locks, so the group can't change until it is deleted
                if (onlyIfUnchanged && !(await this.isUnchanged(ids))) {
                    return null;
                }
                await AuditLogService.disable(async () => {
                    const invoices =
                        ids.invoiceIds.length > 0
                            ? await Invoice.select().where('id', ids.invoiceIds).fetch()
                            : [];
                    for (const invoice of invoices) {
                        await InvoiceCounter.rememberDeletedNumber(invoice);
                        await InvoiceService.delete(invoice);
                    }
                    if (ids.paymentIds.length > 0) {
                        await Payment.delete().where('id', ids.paymentIds);
                    }
                    if (ids.balanceItemIds.length > 0) {
                        await BalanceItem.delete().where('id', ids.balanceItemIds);
                    }
                    const objectIds = [...ids.balanceItemIds, ...ids.paymentIds, ...ids.invoiceIds];
                    if (objectIds.length > 0) {
                        await AuditLog.delete().where('objectId', objectIds);
                    }
                });
                return items;
            },
        );
        if (!balanceItems) {
            // Otherwise the replay of the deletion log would delete the parts the next night
            await log.remove(entries);
            return false;
        }

        // The cached balances of members, accounts, organizations and registrations no longer include them
        BalanceItemService.scheduleUpdates(balanceItems);
        return true;
    }

    /**
     * Whether every part that is linked to these parts is one of them. Parts that are gone already are fine.
     */
    private static async isUnchanged(ids: PaymentGroupIds): Promise<boolean> {
        const planned = new Set([...ids.balanceItemIds, ...ids.paymentIds, ...ids.invoiceIds]);
        const groups = await DataRetentionPaymentGroupLoader.load(ids);
        return groups.every(
            (group) =>
                !group.tooLarge &&
                [...group.balanceItems, ...group.payments, ...group.invoices].every((part) =>
                    planned.has(part.id),
                ),
        );
    }
}
