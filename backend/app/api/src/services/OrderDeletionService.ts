import type { Organization } from '@stamhoofd/models';
import { BalanceItem, BalanceItemPayment, Order, Payment } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import {
    OFFLINE_PAYMENT_METHODS,
    OrderStatus,
    PaymentStatus,
    PaymentType,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { BalanceItemService } from './BalanceItemService.js';
import { PaymentService } from './PaymentService.js';

/**
 * Deleting an order anonymizes it. Its balance items and payments are financial records: they are
 * kept unchanged until the end of the retention period, and only what is still unpaid is dropped.
 */
export class OrderDeletionService {
    /**
     * Call after the order was saved with the Deleted status, outside the webshop-stock queue:
     * payment updates can take that queue themselves. Calling it again changes nothing.
     */
    static async updateBalanceForDeletedOrder(order: Order, organization: Organization) {
        if (!(await this.isDeleted(order.id))) {
            return;
        }
        const balanceItems = await BalanceItem.where({ orderId: order.id });
        if (balanceItems.length === 0) {
            return;
        }
        const balanceItemIds = balanceItems.map((item) => item.id);

        await this.failOpenOfflinePayments(order.id, balanceItemIds, organization);

        await BalanceItemService.runLocked(balanceItemIds, async (lockedItems) => {
            if (!(await this.isDeleted(order.id))) {
                return;
            }
            const unpaidItems: BalanceItem[] = [];
            for (const item of lockedItems) {
                const paidOrPending =
                    await BalanceItemService.lowerPriceToPaymentsForDeletedOrder(item);
                if (paidOrPending === 0) {
                    unpaidItems.push(item);
                }
            }
            await BalanceItem.deleteItems(unpaidItems);
        });

        await BalanceItemService.updatePaidAndPending(balanceItems);
    }

    /**
     * Nobody should still pay for a deleted order, so open payments that don't go through a payment
     * provider (transfers, payments at the point of sale and other manual payments) are marked as
     * failed. Online payments are left to the payment provider, and a payment that also pays for
     * something else is left alone.
     */
    private static async failOpenOfflinePayments(
        orderId: string,
        balanceItemIds: string[],
        organization: Organization,
    ) {
        const links = await BalanceItemPayment.where({
            balanceItemId: { sign: 'IN', value: balanceItemIds },
        });
        const paymentIds = Formatter.uniqueArray(links.map((link) => link.paymentId));
        if (paymentIds.length === 0) {
            return;
        }

        const payments = (await Payment.getByIDs(...paymentIds)).filter((payment) =>
            this.shouldFail(payment),
        );

        for (const { id } of payments) {
            await QueueHandler.schedule({
                queue: 'payments',
                id,
                handler: async () => {
                    // The payment can have changed while waiting for the queue
                    const payment = await Payment.getByID(id);
                    if (!payment || !this.shouldFail(payment)) {
                        return;
                    }
                    if (!(await this.isDeleted(orderId))) {
                        return;
                    }

                    const paymentLinks = await BalanceItemPayment.where({ paymentId: id });
                    if (paymentLinks.some((link) => !balanceItemIds.includes(link.balanceItemId))) {
                        return;
                    }

                    await PaymentService.handlePaymentStatusUpdate({
                        payment,
                        organization,
                        status: PaymentStatus.Failed,
                    });
                },
            });
        }
    }

    /**
     * The order can be restored in the meantime (by another patch, or by a payment that succeeds).
     * Changing the status of an order doesn't take the balance item locks, so checking this before
     * every step makes that window small, but doesn't close it.
     */
    private static async isDeleted(orderId: string) {
        const order = await Order.getByID(orderId);
        return order?.status === OrderStatus.Deleted;
    }

    private static shouldFail(payment: Payment) {
        // Refunds and chargebacks don't pay for the order: money that is still owed stays owed
        if (payment.type !== PaymentType.Payment) {
            return false;
        }
        if (payment.status !== PaymentStatus.Created && payment.status !== PaymentStatus.Pending) {
            return false;
        }
        if (!OFFLINE_PAYMENT_METHODS.includes(payment.method)) {
            return false;
        }
        // An invoiced payment cannot fail
        if (payment.invoiceId) {
            return false;
        }
        return true;
    }
}
