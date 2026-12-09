import { AuditLog, BalanceItem, Invoice, Payment } from '@stamhoofd/models';
import { InvoiceCounter } from '@stamhoofd/models/helpers/InvoiceCounter.js';

import { AuditLogService } from '../AuditLogService.js';
import { BalanceItemService } from '../BalanceItemService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { InvoiceService } from '../InvoiceService.js';

export type PaymentGroupIds = {
    balanceItemIds: string[];
    paymentIds: string[];
    invoiceIds: string[];
};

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
     */
    static async delete(ids: PaymentGroupIds) {
        for (const id of ids.invoiceIds) {
            await DeletionLogService.add('retention-deleted-invoice', id);
        }
        for (const id of ids.paymentIds) {
            await DeletionLogService.add('retention-deleted-payment', id);
        }
        for (const id of ids.balanceItemIds) {
            await DeletionLogService.add('retention-deleted-balance-item', id);
        }

        const balanceItems = await BalanceItemService.runLocked(ids.balanceItemIds, async (items) => {
            await AuditLogService.disable(async () => {
                const invoices =
                    ids.invoiceIds.length > 0 ? await Invoice.select().where('id', ids.invoiceIds).fetch() : [];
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
        });

        // The cached balances of members, accounts, organizations and registrations no longer include them
        BalanceItemService.scheduleUpdates(balanceItems);
    }
}
