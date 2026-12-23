import type { Organization, Webshop } from '@stamhoofd/models';
import { BalanceItem, BalanceItemPayment, Order, Payment } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import {
    BalanceItemStatus,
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
    private static readonly batchSize = 100;

    /**
     * Call after the order was saved with the Deleted status, outside the webshop-stock queue:
     * payment updates can take that queue themselves. Calling it again changes nothing.
     */
    static async updateBalanceForDeletedOrder(order: Order, organization: Organization) {
        const isDeleted = () => this.isDeleted(order.id);
        if (!(await isDeleted())) {
            return;
        }
        const balanceItems = await BalanceItem.where({ orderId: order.id });
        await this.keepPaidOrPending(balanceItems, organization, isDeleted);
    }

    /**
     * Deletes the webshop, and its orders with it. Their balance items and payments are kept like
     * those of a deleted order. When it fails part-way, deleting the webshop again finishes the
     * work.
     *
     * Every open offline payment is marked as failed one by one (about 6 ms per order locally), so
     * a webshop with thousands of unpaid orders can outlast the request timeout. The work then still
     * finishes, and running it again at the same time is safe.
     */
    static async deleteWebshop(webshop: Webshop, organization: Organization) {
        // Orders can still be placed while this runs, and an order gets its balance item only
        // after it is saved: those are handled in the next round
        const handledBalanceItemIds = new Set<string>();
        for (let round = 0; round < 5; round++) {
            const orders = await Order.select('id').where('webshopId', webshop.id).fetch();
            const orderIds = orders.map((order) => order.id);

            // Like deleting each order: their payments then no longer change their stock or
            // tickets. The orders are removed with the webshop, so they are not anonymized.
            const now = new Date();
            now.setMilliseconds(0);
            for (const batch of this.batches(orderIds)) {
                await Order.update()
                    .set('status', OrderStatus.Deleted)
                    .set('updatedAt', now)
                    .where('id', batch)
                    .update();
            }

            const balanceItems: BalanceItem[] = [];
            for (const batch of this.batches(orderIds)) {
                const items = await BalanceItem.where({ orderId: { sign: 'IN', value: batch } });
                balanceItems.push(...items.filter((item) => !handledBalanceItemIds.has(item.id)));
            }
            if (balanceItems.length === 0) {
                break;
            }
            for (const item of balanceItems) {
                handledBalanceItemIds.add(item.id);
            }
            await this.keepPaidOrPending(balanceItems, organization, async () => true);
        }

        await webshop.delete();

        // An order that was changed in the meantime can have raised the price of its balance item
        // again. Without the orders, nothing can do that anymore.
        await this.lowerToPaidOrPending([...handledBalanceItemIds], async () => true);
    }

    private static batches<T>(values: T[]): T[][] {
        const batches: T[][] = [];
        for (let i = 0; i < values.length; i += this.batchSize) {
            batches.push(values.slice(i, i + this.batchSize));
        }
        return batches;
    }

    /**
     * Fails the open offline payments of the balance items, lowers their price to what was paid or
     * is pending, and cancels the ones without any money. Stops when isDeleted returns false: the
     * order can be restored in the meantime.
     */
    private static async keepPaidOrPending(
        balanceItems: BalanceItem[],
        organization: Organization,
        isDeleted: () => Promise<boolean>,
    ) {
        if (balanceItems.length === 0) {
            return;
        }
        const balanceItemIds = balanceItems.map((item) => item.id);

        await this.failOpenOfflinePayments(balanceItemIds, organization, isDeleted);
        await this.lowerToPaidOrPending(balanceItemIds, isDeleted);
    }

    /**
     * Lowers the price of the balance items to what was paid or is pending, and cancels the ones
     * without any money.
     */
    private static async lowerToPaidOrPending(
        balanceItemIds: string[],
        isDeleted: () => Promise<boolean>,
    ) {
        // In batches: a webshop can have thousands of balance items, and each one is locked
        for (const batch of this.batches(balanceItemIds)) {
            await BalanceItemService.runLocked(batch, async (lockedItems) => {
                if (!(await isDeleted())) {
                    return;
                }
                // Most items need no change: refresh the batch at once, and only lower the others
                await BalanceItem.updatePricePaid(lockedItems.map((item) => item.id));
                const items = await BalanceItem.getByIDs(...lockedItems.map((item) => item.id));

                const unpaidItems: BalanceItem[] = [];
                for (const item of items) {
                    const paidOrPending = item.pricePaid + item.pricePending;
                    if (paidOrPending === 0) {
                        unpaidItems.push(item);
                    } else if (
                        item.status === BalanceItemStatus.Due &&
                        paidOrPending < item.price
                    ) {
                        await BalanceItemService.lowerPriceToPaymentsForDeletedOrder(item);
                    }
                }
                await BalanceItem.deleteItems(unpaidItems);
                await BalanceItemService.updatePaidAndPending(items);
            });
        }
    }

    /**
     * Nobody should still pay for a deleted order, so open payments that don't go through a payment
     * provider (transfers, payments at the point of sale and other manual payments) are marked as
     * failed. Online payments are left to the payment provider, and a payment that also pays for
     * something else is left alone.
     */
    private static async failOpenOfflinePayments(
        balanceItemIds: string[],
        organization: Organization,
        isDeleted: () => Promise<boolean>,
    ) {
        const links: BalanceItemPayment[] = [];
        for (const batch of this.batches(balanceItemIds)) {
            links.push(
                ...(await BalanceItemPayment.where({
                    balanceItemId: { sign: 'IN', value: batch },
                })),
            );
        }
        const paymentIds = Formatter.uniqueArray(links.map((link) => link.paymentId));

        const payments: Payment[] = [];
        for (const batch of this.batches(paymentIds)) {
            const batchPayments = await Payment.getByIDs(...batch);
            payments.push(...batchPayments.filter((payment) => this.shouldFail(payment)));
        }
        const balanceItemIdSet = new Set(balanceItemIds);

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
                    if (!(await isDeleted())) {
                        return;
                    }

                    const paymentLinks = await BalanceItemPayment.where({ paymentId: id });
                    if (paymentLinks.some((link) => !balanceItemIdSet.has(link.balanceItemId))) {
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
