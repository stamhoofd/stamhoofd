import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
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

const logger = logs.getLogger('@stamhoofd/backend');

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
        const balanceItems = await BalanceItem.select('id').where('orderId', order.id).fetch();
        await this.keepPaidOrPending(
            balanceItems.map((item) => item.id),
            organization,
            isDeleted,
        );
    }

    /**
     * Deletes the webshop, and its orders with it. Their balance items and payments are kept like
     * those of a deleted order.
     *
     * Failing the open offline payments takes a few milliseconds per payment, so a webshop with
     * thousands of unpaid orders could outlast the request. Updating the balance items and failing
     * their open payments continues in the background after the webshop is deleted. It is not
     * resumed after a restart or an error: the balance items it didn't reach keep their price and
     * their open payments.
     */
    static async deleteWebshop(webshop: Webshop, organization: Organization) {
        const balanceItemIds = await this.markOrdersOfWebshopDeleted(webshop);
        await webshop.delete();

        QueueHandler.schedule({
            queue: 'webshop-deletion',
            id: webshop.id,
            handler: async ({ abort }) => {
                // On shutdown, stop before the next payment or batch
                let errorType: string | undefined;
                try {
                    await this.keepPaidOrPending(
                        balanceItemIds,
                        organization,
                        async () => !abort.isAborted,
                    );
                } catch (error) {
                    if (!abort.isAborted) {
                        throw error;
                    }
                    // Shutdown also cancels the queues a running payment update waits for
                    errorType = errorDiagnostics(error).errorType;
                }
                if (abort.isAborted) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Stopped updating the balance items of a deleted webshop on shutdown',
                        attributes: { webshopId: webshop.id, ...(errorType ? { errorType } : {}) },
                    });
                }
            },
        }).catch((error: unknown) => {
            void reportException({
                error,
                boundary: 'backend.webshop.delete_orders',
                logger,
                body: 'Failed to update the balance items of a deleted webshop',
                attributes: { webshopId: webshop.id },
            });
        });
    }

    /**
     * Like deleting each order: their payments then no longer change their stock or tickets. The
     * orders are removed with the webshop, so they are not anonymized. Returns the ids of their
     * balance items.
     */
    private static async markOrdersOfWebshopDeleted(webshop: Webshop): Promise<string[]> {
        // Orders can still be placed while this runs, and an order gets its balance item only
        // after it is saved: those are found in the next round
        const balanceItemIds = new Set<string>();
        for (let round = 0; round < 5; round++) {
            const orders = await Order.select('id').where('webshopId', webshop.id).fetch();
            const orderIds = orders.map((order) => order.id);

            const now = new Date();
            now.setMilliseconds(0);
            for (const batch of this.batches(orderIds)) {
                await Order.update()
                    .set('status', OrderStatus.Deleted)
                    .set('updatedAt', now)
                    .where('id', batch)
                    .update();
            }

            let foundNewItems = false;
            for (const batch of this.batches(orderIds)) {
                const items = await BalanceItem.select('id').where('orderId', batch).fetch();
                for (const item of items) {
                    if (!balanceItemIds.has(item.id)) {
                        balanceItemIds.add(item.id);
                        foundNewItems = true;
                    }
                }
            }
            if (!foundNewItems) {
                break;
            }
        }
        return [...balanceItemIds];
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
     * is pending, and cancels the ones without any money. Stops when shouldContinue returns false:
     * the order can be restored in the meantime, or the server is shutting down.
     */
    private static async keepPaidOrPending(
        balanceItemIds: string[],
        organization: Organization,
        shouldContinue: () => Promise<boolean>,
    ) {
        if (balanceItemIds.length === 0) {
            return;
        }
        try {
            await this.failOpenOfflinePayments(balanceItemIds, organization, shouldContinue);
        } finally {
            // Also when a payment could not be failed: its money then still counts as pending
            await this.lowerToPaidOrPending(balanceItemIds, shouldContinue);
        }
    }

    /**
     * Lowers the price of the balance items to what was paid or is pending, and cancels the ones
     * without any money.
     */
    private static async lowerToPaidOrPending(
        balanceItemIds: string[],
        shouldContinue: () => Promise<boolean>,
    ) {
        // In batches: a webshop can have thousands of balance items, and each one is locked
        for (const batch of this.batches(balanceItemIds)) {
            if (!(await shouldContinue())) {
                return;
            }
            await BalanceItemService.runLocked(batch, async (lockedItems) => {
                // Checked again: the order can be restored while waiting for the locks
                if (!(await shouldContinue())) {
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
     * something else is left alone. When one payment fails to update, the others are still updated
     * before the first error is thrown.
     */
    private static async failOpenOfflinePayments(
        balanceItemIds: string[],
        organization: Organization,
        shouldContinue: () => Promise<boolean>,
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

        const openPaymentIds: string[] = [];
        for (const batch of this.batches(paymentIds)) {
            const batchPayments = await Payment.getByIDs(...batch);
            for (const payment of batchPayments) {
                if (this.shouldFail(payment)) {
                    openPaymentIds.push(payment.id);
                }
            }
        }
        const balanceItemIdSet = new Set(balanceItemIds);

        let firstError: unknown = null;
        let failedCount = 0;
        for (const id of openPaymentIds) {
            if (!(await shouldContinue())) {
                break;
            }
            try {
                await this.failPayment(id, balanceItemIdSet, organization, shouldContinue);
            } catch (error) {
                firstError ??= error;
                failedCount++;
            }
        }
        if (failedCount > 0) {
            if (failedCount > 1) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Could not fail several open payments of deleted orders',
                    attributes: { failedCount },
                });
            }
            throw firstError;
        }
    }

    private static async failPayment(
        id: string,
        balanceItemIds: Set<string>,
        organization: Organization,
        shouldContinue: () => Promise<boolean>,
    ) {
        await QueueHandler.schedule({
            queue: 'payments',
            id,
            handler: async () => {
                // The payment can have changed while waiting for the queue
                const payment = await Payment.getByID(id);
                if (!payment || !this.shouldFail(payment)) {
                    return;
                }
                if (!(await shouldContinue())) {
                    return;
                }

                const paymentLinks = await BalanceItemPayment.where({ paymentId: id });
                if (paymentLinks.some((link) => !balanceItemIds.has(link.balanceItemId))) {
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
