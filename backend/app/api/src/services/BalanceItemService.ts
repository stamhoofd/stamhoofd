import { logs, SeverityNumber } from '@opentelemetry/api';
import { Model } from '@stamhoofd/node-database';
import type { Organization } from '@stamhoofd/models';
import {
    BalanceItem,
    CachedBalance,
    MemberUser,
    Order,
    Payment,
    Platform,
    Webshop,
} from '@stamhoofd/models';
import { DocumentService } from './DocumentService.js';
import { SQL } from '@stamhoofd/node-sql';
import { QueueHandler } from '@stamhoofd/queues';
import {
    AuditLogSource,
    BalanceItemStatus,
    BalanceItemType,
    OrderStatus,
    PaymentMethodHelper,
    PaymentStatus,
    PaymentType,
    ReceivableBalanceType,
    VATExcemptReason,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { GroupedThrottledQueue } from '../helpers/GroupedThrottledQueue.js';
import { ThrottledQueue } from '../helpers/ThrottledQueue.js';
import { AuditLogService } from './AuditLogService.js';
import { OrderService } from './OrderService.js';
import type { ReallocationOperations } from './PaymentReallocationService.js';
import { PaymentReallocationService } from './PaymentReallocationService.js';
import { RegistrationService } from './RegistrationService.js';
import { STPackageService } from './STPackageService.js';
import { WebshopCrowdfundingService } from './WebshopCrowdfundingService.js';

const logger = logs.getLogger('@stamhoofd/backend');

// The queues of BalanceItemService.runLocked
const lockQueue = 'balance-item-update';

export const reallocationOperations: ReallocationOperations = {
    runLocked: (balanceItemIds, handler) => BalanceItemService.runLocked(balanceItemIds, handler),
    updatePaidAndPending: (items) => BalanceItemService.updatePaidAndPending(items),
};

const memberUpdateQueue = new GroupedThrottledQueue(
    async (organizationId: string, memberIds: string[]) => {
        await CachedBalance.updateForMembers(organizationId, memberIds);

        for (const memberId of memberIds) {
            await PaymentReallocationService.reallocate(
                organizationId,
                memberId,
                ReceivableBalanceType.member,
                reallocationOperations,
            );
        }

        if (memberIds.length) {
            // Now also include the userIds of the members
            const userMemberIds = (
                await MemberUser.select().where('membersId', memberIds).fetch()
            ).map((m) => m.usersId);
            userUpdateQueue.addItems(organizationId, userMemberIds);
        }
    },
    { maxDelay: 10_000 },
);

const userUpdateQueue = new GroupedThrottledQueue(
    async (organizationId: string, userIds: string[]) => {
        await CachedBalance.updateForUsers(organizationId, userIds);

        for (const userId of userIds) {
            await PaymentReallocationService.reallocate(
                organizationId,
                userId,
                ReceivableBalanceType.user,
                reallocationOperations,
            );
        }
    },
    { maxDelay: 10_000 },
);

const organizationUpdateQueue = new GroupedThrottledQueue(
    async (organizationId: string, organizationIds: string[]) => {
        const results = await CachedBalance.updateForOrganizations(organizationId, organizationIds);

        for (const payingOrganizationId of organizationIds) {
            await PaymentReallocationService.reallocate(
                organizationId,
                payingOrganizationId,
                ReceivableBalanceType.organization,
                reallocationOperations,
            );
        }

        const platform = await Platform.getShared();
        if (organizationId === platform.membershipOrganizationId) {
            // Clear failed payments, also when too much was paid
            for (const [organizationId, result] of results) {
                if (result.amountOpen <= 0 && result.amountPending === 0) {
                    await STPackageService.markBalanceRestored(organizationId);
                }
            }
        }
    },
    { maxDelay: 60_000 },
);

export const registrationUpdateQueue = new GroupedThrottledQueue(
    async (organizationId: string, registrationIds: string[]) => {
        await CachedBalance.updateForRegistrations(organizationId, registrationIds);
        await DocumentService.updateForRegistrations(registrationIds, organizationId);
    },
    { maxDelay: 10_000 },
);

const bundleDiscountsUpdateQueue = new ThrottledQueue(
    async (registrationIds: string[]) => {
        for (const registrationId of registrationIds) {
            await RegistrationService.updateDiscounts(registrationId);
        }
    },
    { maxDelay: 10_000 },
);

export class BalanceItemService {
    static listening = false;

    static listen() {
        if (this.listening) {
            return;
        }
        this.listening = true;
        Model.modelEventBus.addListener(this, async (event) => {
            if (!(event.model instanceof BalanceItem)) {
                return;
            }

            if (event.type === 'created' || event.type === 'deleted') {
                this.scheduleUpdate(event.model);
                return;
            }

            // Check changed:
            // status, unitPrice, dueAt, amount
            if (
                'status' in event.changedFields ||
                'dueAt' in event.changedFields ||
                'priceTotal' in event.changedFields ||
                'memberId' in event.changedFields ||
                'userId' in event.changedFields ||
                'payingOrganizationId' in event.changedFields ||
                'registrationId' in event.changedFields
            ) {
                this.scheduleUpdate(event.model);
            }
        });
    }

    /**
     * Schedule an update for the balance item:
     * - Updates cached outstanding balances for members, users, organizations and registrations
     *
     * Does not execute the update immediately, but schedules it to be run in the background.
     */
    static scheduleUpdate(item: BalanceItem) {
        this.scheduleUpdates([item]);

        // Todo: optimize
        if (item.type === BalanceItemType.RegistrationBundleDiscount) {
            // Save the applied discount to the related registration
            if (item.registrationId) {
                bundleDiscountsUpdateQueue.addItem(item.registrationId);
            }
        }
    }

    /**
     * Call this when a payment or payment balance items have changed.
     * It will also call updateOutstanding automatically, so no need to call that separately again
     */
    static async updatePaidAndPending(items: BalanceItem[]) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Updating paid and pending balances',
            attributes: { itemsCount: items.length },
        });
        await BalanceItem.updatePricePaid(Formatter.uniqueArray(items.map((i) => i.id)));
        this.scheduleUpdates(items);
    }

    /**
     * Call this when a payment or payment balance items have changed.
     * It will also call updateOutstanding automatically, so no need to call that separately again
     */
    static async updateInvoiced(items: (BalanceItem | string)[]) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Updating invoiced balances',
            attributes: { itemsCount: items.length },
        });
        await BalanceItem.updateInvoiced(
            Formatter.uniqueArray(items.map((i) => (typeof i === 'string' ? i : i.id))),
        );
    }

    /**
     * In some situations we need immediate updates
     */
    static async flushRegistrationDiscountsCache() {
        await bundleDiscountsUpdateQueue.flushAndWait();
    }

    /**
     * Make sure all the pending changes for cached balances are run
     */
    static async flushCaches(organizationId: string) {
        this.assertNotLocked();
        await memberUpdateQueue.flushGroupAndWait(organizationId);
        await userUpdateQueue.flushGroupAndWait(organizationId);
        await organizationUpdateQueue.flushGroupAndWait(organizationId);
        await registrationUpdateQueue.flushGroupAndWait(organizationId);
        await bundleDiscountsUpdateQueue.flushAndWait();
    }

    static async flushAll() {
        this.assertNotLocked();
        await memberUpdateQueue.flushAndWait();
        await userUpdateQueue.flushAndWait();
        await organizationUpdateQueue.flushAndWait();
        await registrationUpdateQueue.flushAndWait();
        await bundleDiscountsUpdateQueue.flushAndWait();
    }

    /**
     * Update how many every object in the system owes or needs to be reimbursed
     * and also updates the pricePaid/pricePending cached values in Balance items and members
     */
    static scheduleUpdates(items: BalanceItem[]) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Scheduling outstanding balance update',
            attributes: { itemsCount: items.length },
        });

        for (const item of items) {
            if (item.memberId) {
                memberUpdateQueue.addItem(item.organizationId, item.memberId);
            }

            if (item.userId) {
                userUpdateQueue.addItem(item.organizationId, item.userId);
            }

            if (item.payingOrganizationId) {
                organizationUpdateQueue.addItem(item.organizationId, item.payingOrganizationId);
            }

            if (item.registrationId) {
                registrationUpdateQueue.addItem(item.organizationId, item.registrationId);
            }

            if (item.orderId) {
                WebshopCrowdfundingService.scheduleUpdateForOrder(item.orderId);
            }
        }
    }

    static scheduleUserUpdate(organizationId: string, userId: string) {
        userUpdateQueue.addItem(organizationId, userId);
    }

    static scheduleMemberUpdate(organizationId: string, memberId: string) {
        memberUpdateQueue.addItem(organizationId, memberId);
    }

    static scheduleOrganizationUpdate(organizationId: string, payingOrganizationId: string) {
        organizationUpdateQueue.addItem(organizationId, payingOrganizationId);
    }

    /**
     * The balance updates run reallocation, which takes the locks of runLocked: waiting for them
     * while holding one of those locks never ends.
     */
    private static assertNotLocked() {
        if (QueueHandler.currentQueues().some(({ queue }) => queue === lockQueue)) {
            throw new Error('Waiting for balance updates while holding a balance item lock');
        }
    }

    /**
     * Runs the handler with the given balance items, while no other payment change or balance item
     * edit runs for the same balance items, or for other balance items of the same orders.
     *
     * Balance items of orders only lock their order, so payments for different orders run at the
     * same time. All other balance items lock their organization: their side effects (registrations,
     * packages, memberships...) are not safe to run at the same time within an organization.
     *
     * The balance items are loaded after locking, so the handler receives their latest state.
     * Balance items are always locked before orders and organizations, both in sorted order, so two
     * calls can't wait on each other. The locks only work within one process, until DEV-71 replaces
     * them with database row locks.
     *
     * Never wait for the balance updates (flushCaches, flushAll) inside the handler: the reallocation
     * they run takes these locks too.
     */
    static async runLocked<T>(
        balanceItemIds: string[],
        handler: (balanceItems: BalanceItem[]) => Promise<T>,
    ): Promise<T> {
        const ids = Formatter.uniqueArray(balanceItemIds).sort();

        return await this.runInQueues(
            ids.map((id) => 'item/' + id),
            async () => {
                const balanceItems = await BalanceItem.getByIDs(...ids);
                // Registration fulfilment needs platform settings. Load them before other
                // payments for the organization have to wait for this one.
                if (balanceItems.some((item) => item.registrationId)) {
                    await Platform.preloadForRequest();
                }
                const queues = balanceItems.map((item) =>
                    item.orderId ? 'order/' + item.orderId : 'organization/' + item.organizationId,
                );

                return await this.runInQueues(Formatter.uniqueArray(queues).sort(), () =>
                    handler(balanceItems),
                );
            },
        );
    }

    private static async runInQueues<T>(queues: string[], handler: () => Promise<T>): Promise<T> {
        // The error is thrown after leaving the queues, otherwise every queue logs it
        const outcome = await this.runInQueuesFrom(
            queues,
            0,
            async (): Promise<{ result: T } | { error: unknown }> => {
                try {
                    return { result: await handler() };
                } catch (error) {
                    return { error };
                }
            },
        );

        if ('error' in outcome) {
            throw outcome.error;
        }
        return outcome.result;
    }

    private static async runInQueuesFrom<T>(
        queues: string[],
        index: number,
        handler: () => Promise<T>,
    ): Promise<T> {
        if (index >= queues.length) {
            return await handler();
        }
        return await QueueHandler.schedule({
            queue: lockQueue,
            id: queues[index],
            handler: async () => {
                // Free queues start synchronously: continue on a new stack, or a payment with
                // hundreds of balance items overflows it
                await Promise.resolve();
                return await this.runInQueuesFrom(queues, index + 1, handler);
            },
        });
    }

    static async markDue(balanceItem: BalanceItem) {
        if (balanceItem.status === BalanceItemStatus.Hidden) {
            balanceItem.status = BalanceItemStatus.Due;
            await balanceItem.save();
        }

        // status and pricePaid changes are handled inside balanceitempayment
        if (balanceItem.dependingBalanceItemId) {
            const depending = await BalanceItem.getByID(balanceItem.dependingBalanceItemId);
            if (depending && depending.status === BalanceItemStatus.Hidden) {
                depending.status = BalanceItemStatus.Due;
                await depending.save();
            }
        }
    }

    static async markPaid(
        balanceItem: BalanceItem,
        payment: Payment | null,
        organization: Organization,
    ) {
        if (payment && payment.type === PaymentType.Chargeback) {
            const realPayment = payment.reversingPaymentId
                ? ((await Payment.getByID(payment.reversingPaymentId)) ?? null)
                : null;
            await this.handleChargeback(balanceItem, payment, realPayment, organization);
            return;
        }

        if (payment && payment.price !== 0 && payment.refundedAmount === payment.price) {
            // Charged back, already handled
            // First cancel the chargeback if the payment should resucceed again
            return;
        }

        await this.markDue(balanceItem);
        let shouldMarkUpdated = true;

        // For orders, we should always call markPaid on the order - it is safe to call this multiple times
        // we need to call it multiple times, in case the order was previously marked unpaid, and then paid again - then we'll need to recreate the tickets
        const order = await this.getOrder(balanceItem);
        if (order) {
            const webshop = await Webshop.getByID(order.webshopId);
            shouldMarkUpdated = false;
            const wasDeleted = order.status === OrderStatus.Deleted;
            if (wasDeleted && !this.restoresDeletedOrder(balanceItem, payment)) {
                await this.setPriceToPaymentsForDeletedOrder(balanceItem, order);
            } else {
                await OrderService.markPaid(order, payment, organization, webshop);

                if (wasDeleted && order.status !== OrderStatus.Deleted) {
                    // The payment restored the deleted order. Saved below.
                    this.setFullOrderPrice(balanceItem, order);
                }
            }

            // Save number in balance description, but never the random number a deleted
            // order got. Not saved here: both paths below save the balance item anyway, which
            // saves a query per paid order
            if (order.number !== null && webshop && !OrderService.hasDeletedNumber(order)) {
                balanceItem.name = order.generateBalanceDescription(webshop);
            }
        } else if (balanceItem.type === BalanceItemType.Order) {
            // An order balance item without an order: the order was deleted with its webshop
            await this.setPriceToPaymentsForDeletedOrder(balanceItem, null);
        }

        if (balanceItem.paidAt) {
            // Saves the name set above: this path doesn't reach the save at the end
            await balanceItem.save();

            // Already ran side effects
            // If we for example deleted a related order or registration - and we still have the balance item, mark it as paid again, we don't want to reactivate the order or registration
            if (shouldMarkUpdated) {
                await this.markUpdated(balanceItem, payment, organization);
            }

            if (balanceItem.registrationId) {
                if (
                    balanceItem.type === BalanceItemType.Registration &&
                    !!payment &&
                    payment.status === PaymentStatus.Succeeded
                ) {
                    await RegistrationService.markRepeatedPaid(balanceItem.registrationId);
                }
            }
            return;
        }

        // It is possible this balance item was earlier paid
        // and later the regigstration / order has been canceled and it became a negative balance item - which as some point has been reembursed and marked as 'paid'
        // in that case, we should be careful not to mark the registration as valid again

        // If registration
        if (balanceItem.registrationId) {
            if (balanceItem.type === BalanceItemType.Registration) {
                await RegistrationService.markValid(balanceItem.registrationId, {
                    paid: !!payment && payment.status === PaymentStatus.Succeeded,
                });
            }
        }

        if (balanceItem.packageId) {
            if (balanceItem.type === BalanceItemType.STPackage) {
                await STPackageService.markValid(balanceItem.packageId);
            }
        }

        balanceItem.paidAt = payment?.paidAt ?? new Date();
        await balanceItem.save();
    }

    static async markUpdated(
        balanceItem: BalanceItem,
        payment: Payment | null,
        organization: Organization,
    ) {
        // For orders: mark order as changed (so they are refetched in front ends)
        if (balanceItem.orderId) {
            await AuditLogService.setContext({ source: AuditLogSource.Payment }, async () => {
                if (balanceItem.orderId) {
                    const order = await Order.getByID(balanceItem.orderId);
                    if (order) {
                        await order.paymentChanged(payment, organization);
                    }
                }
            });
        }
    }

    /**
     * Bump the updatedAt of the orders these balance items belong to. Clients keep a local copy
     * of all orders (for offline support) and only pull in orders with a newer updatedAt, so this
     * makes sure changes to the balance items of an order (or their payments) reach the clients.
     */
    static async markOrdersUpdated(items: BalanceItem[]) {
        const orderIds = Formatter.uniqueArray(
            items.flatMap((item) => (item.orderId ? [item.orderId] : [])),
        );

        if (orderIds.length === 0) {
            return;
        }

        // Only updatedAt changes, so the orders don't need to be loaded and saved one by one
        const now = new Date();
        now.setMilliseconds(0);
        await Order.update().set('updatedAt', now).where('id', orderIds).update();
    }

    static async undoPaid(
        balanceItem: BalanceItem,
        payment: Payment | null,
        organization: Organization,
    ) {
        // If order
        if (balanceItem.orderId) {
            const order = await Order.getByID(balanceItem.orderId);
            if (order) {
                // This is safe to run multiple times. Doesn't have side effects
                await order.undoPaid(payment, organization);
            }
        }
    }

    /**
     *
     */
    static async handleChargeback(
        balanceItem: BalanceItem,
        chargeback: Payment | null,
        payment: Payment | null,
        organization: Organization,
    ) {
        if (balanceItem.failedAt) {
            // Already ran side effects
            return;
        }

        // todo

        balanceItem.failedAt = new Date();
        await balanceItem.save();
    }

    static async markFailed(
        balanceItem: BalanceItem,
        payment: Payment,
        organization: Organization,
    ) {
        if (payment.type === PaymentType.Payment) {
            const order = await this.getOrder(balanceItem);
            if (order) {
                await order.onPaymentFailed(payment, organization);

                if (order.status === OrderStatus.Deleted) {
                    await this.lowerPriceAfterFailedPaymentForDeletedOrder(balanceItem);
                }
            } else if (balanceItem.type === BalanceItemType.Order) {
                // An order balance item without an order: the order was deleted with its webshop
                await this.lowerPriceAfterFailedPaymentForDeletedOrder(balanceItem);
            }
        }
        await this.handleChargeback(balanceItem, null, payment, organization);
    }

    /**
     * Without any money paid or on its way, nothing of a deleted order is kept. A canceled item
     * stays canceled: it can still have money to refund.
     */
    private static async lowerPriceAfterFailedPaymentForDeletedOrder(balanceItem: BalanceItem) {
        const paidOrPending = await this.lowerPriceToPaymentsForDeletedOrder(balanceItem);
        if (paidOrPending === 0 && balanceItem.status === BalanceItemStatus.Due) {
            balanceItem.status = BalanceItemStatus.Hidden;
            await balanceItem.save();
        }
    }

    /**
     * A deleted order is anonymized, but the money paid for it stays in the books. This lowers and
     * saves the price of a due balance item of a deleted order to what was paid or is still pending,
     * so its payments cover it exactly.
     *
     * Returns that amount: zero means nothing was paid and nothing is pending.
     *
     * Used when the order is deleted or a payment fails. When a payment succeeds or is pending
     * again, setPriceToPaymentsForDeletedOrder can also raise the price.
     */
    static async lowerPriceToPaymentsForDeletedOrder(balanceItem: BalanceItem): Promise<number> {
        const paidOrPending = await this.refreshPaidOrPending(balanceItem);
        if (
            balanceItem.status === BalanceItemStatus.Due &&
            paidOrPending !== 0 &&
            paidOrPending < balanceItem.price
        ) {
            await this.setPriceOfDeletedOrder(balanceItem, paidOrPending);
        }
        return paidOrPending;
    }

    /**
     * A payment of a deleted order that succeeds, is refunded or is pending again, but doesn't
     * restore the order: the balance item has to cover what was paid or is pending, but never more
     * than the order total. Without any money left, it is canceled like the balance item of a
     * deleted order that was never paid.
     *
     * A canceled balance item is left alone: the order can have been canceled before it was
     * deleted, and then the money paid for it still has to be refunded.
     *
     * Unlike lowerPriceToPaymentsForDeletedOrder, this can raise the price and change the status.
     *
     * Without the order (it was deleted with its webshop), the order total is unknown: then the
     * current price is the maximum, so money paid on top of it shows up as money to refund.
     */
    private static async setPriceToPaymentsForDeletedOrder(
        balanceItem: BalanceItem,
        order: Order | null,
    ) {
        if (balanceItem.status === BalanceItemStatus.Canceled) {
            return;
        }
        const paidOrPending = await this.refreshPaidOrPending(balanceItem);
        if (paidOrPending <= 0) {
            balanceItem.status = BalanceItemStatus.Canceled;
            await balanceItem.save();
            await BalanceItem.updatePricePaid([balanceItem.id]);
            return;
        }
        balanceItem.status = BalanceItemStatus.Due;
        await this.setPriceOfDeletedOrder(
            balanceItem,
            Math.min(paidOrPending, order ? order.data.totalPrice : balanceItem.price),
        );
    }

    /**
     * Reloads what was paid for the balance item and what is still pending, and returns the sum.
     */
    private static async refreshPaidOrPending(balanceItem: BalanceItem): Promise<number> {
        await BalanceItem.updatePricePaid([balanceItem.id]);
        const updated = await BalanceItem.getByID(balanceItem.id);
        if (!updated) {
            return 0;
        }
        balanceItem.pricePaid = updated.pricePaid;
        balanceItem.pricePending = updated.pricePending;
        return balanceItem.pricePaid + balanceItem.pricePending;
    }

    private static async setPriceOfDeletedOrder(balanceItem: BalanceItem, price: number) {
        this.setPriceWithVAT(balanceItem, price);
        await balanceItem.save();

        // priceOpen is only updated by this query
        await BalanceItem.updatePricePaid([balanceItem.id]);
    }

    /**
     * Only an online payment restores a deleted order: the customer paid it through the payment
     * provider, for example after an earlier attempt failed and deleted the order. A payment that
     * is marked as paid or pending by hand (such as a transfer) doesn't undo a deletion, and
     * neither does a refund (it has the method of the payment it refunds).
     *
     * A canceled balance item means the order can have been canceled before it was deleted: then
     * no payment restores it, and its money has to be refunded.
     */
    private static restoresDeletedOrder(balanceItem: BalanceItem, payment: Payment | null) {
        if (balanceItem.status === BalanceItemStatus.Canceled) {
            return false;
        }
        if (!payment || payment.type !== PaymentType.Payment) {
            return false;
        }
        return PaymentMethodHelper.isOnline(payment.method);
    }

    static async undoFailed(
        balanceItem: BalanceItem,
        payment: Payment,
        organization: Organization,
    ) {
        if (payment.type !== PaymentType.Payment) {
            return;
        }
        const order = await this.getOrder(balanceItem);
        if (order) {
            const wasDeleted = order.status === OrderStatus.Deleted;
            if (wasDeleted && !this.restoresDeletedOrder(balanceItem, payment)) {
                await this.setPriceToPaymentsForDeletedOrder(balanceItem, order);
                return;
            }
            await order.undoPaymentFailed(payment, organization);

            if (wasDeleted && order.status !== OrderStatus.Deleted) {
                // The payment is pending again and restored the deleted order
                await this.markDue(balanceItem);
                this.setFullOrderPrice(balanceItem, order);
                await balanceItem.save();
            }
        } else if (balanceItem.type === BalanceItemType.Order) {
            // An order balance item without an order: the order was deleted with its webshop
            await this.setPriceToPaymentsForDeletedOrder(balanceItem, null);
        }
    }

    /**
     * The order of the balance item. The orderId can be outdated: deleting a webshop deletes its
     * orders, and that doesn't lock their balance items.
     */
    private static async getOrder(balanceItem: BalanceItem): Promise<Order | null> {
        if (!balanceItem.orderId) {
            return null;
        }
        return (await Order.getByID(balanceItem.orderId)) ?? null;
    }

    /**
     * Makes the full price of the order due again, for example when a deleted order is restored
     * (deleting it can have canceled the balance item or lowered its price to what was paid).
     * Does not save the balance item.
     */
    static setFullOrderPrice(balanceItem: BalanceItem, order: Order) {
        balanceItem.status = BalanceItemStatus.Due;
        this.setPriceWithVAT(balanceItem, order.data.totalPrice);
    }

    /**
     * Order prices include VAT. The price with VAT has to equal unitPrice: VAT is included in it,
     * unless the item is exempt from VAT (then VAT is zero and must not be subtracted from it).
     */
    private static setPriceWithVAT(balanceItem: BalanceItem, price: number) {
        balanceItem.VATIncluded = balanceItem.VATExcempt === null;
        balanceItem.unitPrice = price;
        balanceItem.amount = 1;
    }

    /**
     * What can be used as a discount without counting on payments that are still pending
     */
    static getReceivedDiscount(item: BalanceItem) {
        return Math.max(0, Math.min(-item.priceOpen, -item.priceOpen - item.pricePending));
    }

    /**
     * The received discount from payments that are invoiced. Other discounts have to be on the same invoice as the
     * payment they come from, which isn't possible for credits and pro forma invoices.
     */
    static getInvoicedDiscount(item: BalanceItem) {
        return Math.max(
            0,
            Math.min(this.getReceivedDiscount(item), item.priceInvoiced - item.priceDue),
        );
    }

    /**
     * Apply discounts to the balance a user is going to checkout
     */
    static async applyDiscountsToCheckout({
        minimumAmount,
        onlyReceived = false,
        onlyInvoiced = false,
        totalPrice,
        balanceItems,
        sellingOrganizationId,
        payingOrganizationId,
        payingUserId,
    }: {
        balanceItems: Map<BalanceItem, number>;
        totalPrice: number;
        minimumAmount?: number;
        /** Ignore discounts that depend on pending payments */
        onlyReceived?: boolean;
        /** Ignore discounts from payments that don't have an invoice yet: those have to be on the same invoice */
        onlyInvoiced?: boolean;
        sellingOrganizationId: string;
        payingOrganizationId?: string | null | undefined;
        payingUserId?: string | null | undefined;
    }) {
        if (totalPrice <= (minimumAmount ?? 0)) {
            return {
                totalPrice,
            };
        }

        if (
            [...balanceItems.keys()].some(
                (item) => item.VATExcempt === VATExcemptReason.MultiPurposeVoucher,
            )
        ) {
            // Has a receipt, so a discount on something else can't be on it
            return {
                totalPrice,
            };
        }

        let items: BalanceItem[];
        if (payingOrganizationId) {
            items = await BalanceItem.select()
                .where('organizationId', sellingOrganizationId)
                .where('payingOrganizationId', payingOrganizationId)
                .whereNot('status', BalanceItemStatus.Hidden)
                .where('priceOpen', '<', 0)
                .fetch();
        } else if (payingUserId) {
            const memberUsers = await MemberUser.select().where('usersId', payingUserId).fetch();
            const memberIds = Formatter.uniqueArray(memberUsers.map((mu) => mu.membersId));

            items = await BalanceItem.select()
                .where('organizationId', sellingOrganizationId)
                .where(SQL.where('userId', payingUserId).or('memberId', memberIds))
                .whereNot('status', BalanceItemStatus.Hidden)
                .where('priceOpen', '<', 0)
                .fetch();
        } else {
            return {
                totalPrice,
            };
        }

        for (const item of items) {
            const discount = onlyInvoiced
                ? this.getInvoicedDiscount(item)
                : onlyReceived
                  ? this.getReceivedDiscount(item)
                  : -item.priceOpen;
            if (discount <= 0) {
                continue;
            }
            const remove = Math.min(totalPrice - (minimumAmount ?? 0), discount);
            if (remove === 0) {
                break;
            }
            balanceItems.set(item, -remove);
            totalPrice -= remove;
        }

        return {
            totalPrice,
        };
    }
}
