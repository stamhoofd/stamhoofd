import { logs } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import {
    BalanceItem,
    BalanceItemPayment,
    CachedBalance,
    Organization,
    Payment,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { CreditAccount } from '@stamhoofd/models/models/CreditAccount.js';
import { CreditMutation } from '@stamhoofd/models/models/CreditMutation.js';
import { ProFormaInvoice } from '@stamhoofd/models/models/ProFormaInvoice.js';
import { SQL } from '@stamhoofd/node-sql';
import type { STPackage as STPackageStruct } from '@stamhoofd/structures';
import {
    BalanceItemStatus,
    BalanceItemType,
    PaymentCustomer,
    PaymentMethod,
    PaymentStatus,
    PaymentType,
    ReceivableBalanceType,
} from '@stamhoofd/structures';
import { PaymentMandateStatus } from '@stamhoofd/structures/PaymentMandate.js';
import type { CreditType } from '@stamhoofd/structures/billing/CreditBalance.js';
import { MINIMUM_CREDITS_FOR_PACKAGE } from '@stamhoofd/structures/billing/CreditBalance.js';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { BalanceItemService } from './BalanceItemService.js';
import { CreditService } from './CreditService.js';
import { CreditTypeService } from './CreditTypeService.js';
import { OrganizationAdminService } from './OrganizationAdminService.js';
import { PaymentMandateService } from './PaymentMandateService.js';
import { PaymentService } from './PaymentService.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * What remains to be paid in another way, because banks don't accept payments of a few cents
 */
const MINIMUM_OTHER_PRICE = 1_0000;

/**
 * Pays balance items with credits. The bought credits were already invoiced, so these payments are never invoiced.
 */
export class CreditPaymentService {
    /**
     * Everything that uses the credits or the outstanding amounts of an organization automatically waits for each
     * other, so nothing is paid twice. Load the balance items inside the handler.
     */
    static async runLocked<T>(
        sellingOrganization: Organization,
        payingOrganization: Organization,
        handler: () => Promise<T>,
    ) {
        return await QueueHandler.schedule({
            queue: 'pay-with-credits',
            id: sellingOrganization.id + '/' + payingOrganization.id,
            handler,
        });
    }

    static async assertHasCredits(
        sellingOrganization: Organization,
        payingOrganization: Organization,
    ) {
        await CreditService.assertEnabled(sellingOrganization, payingOrganization);

        if (!(await CreditService.hasCredits(sellingOrganization, payingOrganization))) {
            throw this.insufficientCreditsError();
        }
    }

    /**
     * Without a saved payment method, the credits have to pay the future fees of a package
     */
    static async hasCreditsForPackages({
        packages,
        sellingOrganization,
        payingOrganization,
    }: {
        packages: STPackageStruct[];
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }) {
        if (!packages.some((p) => p.meta.requiresMandate)) {
            return true;
        }
        const balance = await CreditService.getBalance(sellingOrganization, payingOrganization);
        if (balance >= MINIMUM_CREDITS_FOR_PACKAGE) {
            return true;
        }
        const mandates = await PaymentMandateService.getMandates({
            sellingOrganization,
            payingOrganization,
            user: null,
        });
        return mandates.some(
            (m) => m.isDefault && !m.isBlocked && m.status === PaymentMandateStatus.Valid,
        );
    }

    static async assertHasCreditsForPackages(
        options: Parameters<typeof CreditPaymentService.hasCreditsForPackages>[0],
    ) {
        if (!(await this.hasCreditsForPackages(options))) {
            throw new SimpleError({
                code: 'insufficient_credits',
                message: 'Not enough credits to activate a package',
                human: $t(
                    'Je hebt minstens {price} credits nodig om een pakket te activeren. Koop credits bij of kies een andere betaalmethode.',
                    { price: Formatter.price(MINIMUM_CREDITS_FOR_PACKAGE) },
                ),
            });
        }
    }

    private static insufficientCreditsError() {
        return new SimpleError({
            code: 'insufficient_credits',
            message: 'Not enough credits',
            human: $t('Er zijn niet genoeg credits meer over om dit te betalen.'),
        });
    }

    /**
     * The available credits, and the part of the price they can pay
     */
    static async getUsable(options: Parameters<typeof CreditPaymentService.findUsable>[0]) {
        const { type: _, ...usable } = await this.findUsable(options);
        return usable;
    }

    private static async findUsable({
        price,
        balanceItems,
        packages = [],
        sellingOrganization,
        payingOrganization,
    }: {
        price: number;
        balanceItems: Map<BalanceItem, number>;
        /** Packages that are activated by this payment */
        packages?: STPackageStruct[];
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }): Promise<{
        creditsBalance: number;
        usableCreditsPrice: number;
        canPayAllWithCredits: boolean;
        type: CreditType | null;
    }> {
        const none = {
            creditsBalance: 0,
            usableCreditsPrice: 0,
            canPayAllWithCredits: false,
            type: null,
        };
        if (
            this.containsPurchase(balanceItems) ||
            !(await CreditService.isEnabled(sellingOrganization, payingOrganization))
        ) {
            return none;
        }

        // Without a price, the credits only have to pay the future fees
        const items = [...balanceItems].filter(([, amount]) => amount !== 0).map(([item]) => item);
        const types =
            items.length > 0
                ? items.map((item) => CreditTypeService.getForItem(item))
                : [CreditTypeService.getForOrganization(sellingOrganization, payingOrganization)];
        const [account] = (await CreditService.getAccounts(sellingOrganization, payingOrganization))
            .filter((a) => a.balance > 0 && types.includes(a.type))
            .sort((a, b) => b.balance - a.balance);
        if (!account) {
            return none;
        }
        const { type, balance: creditsBalance } = account;
        if (
            types.every((t) => t === type) &&
            // Other discounts have to be on an invoice
            [...balanceItems].every(
                ([item, amount]) =>
                    amount >= 0 || -amount <= BalanceItemService.getInvoicedDiscount(item),
            ) &&
            price <= creditsBalance &&
            (await this.hasCreditsForPackages({
                packages,
                sellingOrganization,
                payingOrganization,
            }))
        ) {
            return { type, creditsBalance, usableCreditsPrice: price, canPayAllWithCredits: true };
        }
        const payable = [...balanceItems]
            .filter(([item, amount]) => amount > 0 && CreditTypeService.getForItem(item) === type)
            .reduce((sum, [, amount]) => sum + amount, 0);
        return {
            type,
            creditsBalance,
            canPayAllWithCredits: false,
            usableCreditsPrice: Math.max(
                0,
                Math.min(
                    this.getMaximumPrice(creditsBalance),
                    this.getMaximumPrice(payable),
                    price - MINIMUM_OTHER_PRICE,
                ),
            ),
        };
    }

    /** Payments are rounded to a cent */
    private static getMaximumPrice(credits: number) {
        return Math.floor(credits / 100) * 100;
    }

    /**
     * Pays a part of the balance items with credits, and returns what remains to be paid in another way.
     *
     * The credits stay reserved in a pending payment, so nothing is activated or used when the other payment fails. Call
     * linkOtherPayment when that payment exists, or cancelReservation when it couldn't be created.
     */
    static async payPart({
        creditsPrice,
        balanceItems,
        price,
        reserve,
        ...options
    }: {
        creditsPrice: number;
        balanceItems: Map<BalanceItem, number>;
        /** Total of the balance items, rounded to a cent */
        price: number;
        /** False to pay the part right away, only when that doesn't activate anything */
        reserve: boolean;
        sellingOrganization: Organization;
        payingOrganization: Organization;
        customer: PaymentCustomer;
    }): Promise<{ payment: Payment; remaining: Map<BalanceItem, number> }> {
        if (creditsPrice <= 0 || creditsPrice % 100 !== 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Invalid price to pay with credits',
                field: 'creditsPrice',
            });
        }

        return await this.runLocked(
            options.sellingOrganization,
            options.payingOrganization,
            async () => {
                const { usableCreditsPrice, type } = await this.findUsable({
                    ...options,
                    price,
                    balanceItems,
                });
                if (!type || creditsPrice > usableCreditsPrice || creditsPrice >= price) {
                    throw this.insufficientCreditsError();
                }

                const { covered, remaining } = this.split(balanceItems, creditsPrice, type);
                const payment = await this.createPayment({
                    ...options,
                    balanceItems: covered,
                    reserve,
                });
                return { payment, remaining };
            },
        );
    }

    /**
     * Credits pay the oldest balance items first. Discounts stay part of the other payment.
     */
    private static split(
        balanceItems: Map<BalanceItem, number>,
        creditsPrice: number,
        type: CreditType | null,
    ) {
        const covered = new Map<BalanceItem, number>();
        const remaining = new Map(balanceItems);
        let left = creditsPrice;

        const payable = [...balanceItems]
            .filter(([item, amount]) => amount > 0 && CreditTypeService.getForItem(item) === type)
            .sort(([a], [b]) => Sorter.byDateValue(b.createdAt, a.createdAt));
        for (const [item, amount] of payable) {
            const used = Math.min(amount, left);
            if (used <= 0) {
                break;
            }
            covered.set(item, used);
            left -= used;
            if (used === amount) {
                remaining.delete(item);
            } else {
                remaining.set(item, amount - used);
            }
        }
        return { covered, remaining };
    }

    /** What remains to be paid after `payPart` */
    static async getRemaining({
        creditsPrice,
        ...options
    }: Parameters<typeof CreditPaymentService.findUsable>[0] & { creditsPrice: number }) {
        const { type } = await this.findUsable(options);
        return this.split(options.balanceItems, creditsPrice, type).remaining;
    }

    static async linkOtherPayment(reserved: Payment, other: Payment, organization: Organization) {
        await SQL.update(CreditMutation.table)
            .set('otherPaymentId', other.id)
            .where('paymentId', reserved.id)
            .update();
        // It can be finished already, e.g. with a saved card
        await this.syncReservation(reserved, [other.id], organization);
    }

    static async cancelReservation(reserved: Payment, organization: Organization) {
        await PaymentService.handlePaymentStatusUpdate({
            payment: reserved,
            organization,
            status: PaymentStatus.Failed,
        });
    }

    /**
     * Call this after the status of a payment changed. Never throws: the payment itself is already processed.
     */
    static async handlePaymentStatusUpdated(payment: Payment, organization: Organization) {
        if (!payment.payingOrganizationId || payment.method === PaymentMethod.Credits) {
            return;
        }

        try {
            await this.updateReservation(payment, organization);
            if (payment.status === PaymentStatus.Succeeded) {
                await this.payOutstandingAfterPurchase(payment, organization);
            }
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.credits.payment_updated',
                logger,
                body: 'Failed to update the credits after a payment',
            });
        }
    }

    private static async updateReservation(payment: Payment, organization: Organization) {
        // The transfer of a pro forma invoice can be replaced by an online payment
        const proForma = await ProFormaInvoice.select()
            .where('organizationId', organization.id)
            .where(SQL.where('paymentId', payment.id).or('onlinePaymentId', payment.id))
            .first(false);
        const ids = proForma
            ? [proForma.paymentId, proForma.onlinePaymentId].filter((id) => id !== null)
            : [payment.id];

        const mutation = await CreditMutation.select().where('otherPaymentId', ids).first(false);
        const reserved = mutation?.paymentId ? await Payment.getByID(mutation.paymentId) : null;
        if (reserved) {
            await this.syncReservation(
                reserved,
                ids,
                organization,
                !!proForma?.transferSuspendedAt && !proForma.canceledAt,
            );
        }
    }

    /**
     * The credits follow the other payment. After a failure they are given back: what they paid stays outstanding if the
     * other payment still succeeds later.
     */
    private static async syncReservation(
        reserved: Payment,
        otherPaymentIds: string[],
        organization: Organization,
        isReplacingPayment = false,
    ) {
        const others = await Payment.getByIDs(...otherPaymentIds);
        const status = others.some((p) => p.status === PaymentStatus.Succeeded)
            ? PaymentStatus.Succeeded
            : isReplacingPayment || others.some((p) => p.status !== PaymentStatus.Failed)
              ? PaymentStatus.Pending
              : PaymentStatus.Failed;

        if (reserved.status !== PaymentStatus.Failed) {
            await PaymentService.handlePaymentStatusUpdate({
                payment: reserved,
                organization,
                status,
            });
        }
    }

    /**
     * Repairs payments with credits that were interrupted
     */
    static async repair(sellingOrganization: Organization, payingOrganization: Organization) {
        const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
        const payments = () =>
            Payment.select()
                .where('organizationId', sellingOrganization.id)
                .where('payingOrganizationId', payingOrganization.id)
                .where('method', PaymentMethod.Credits)
                .where('createdAt', '<', hourAgo);

        // Interrupted after changing the status, but before using or returning the credits
        const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const finished = await payments()
            .where('status', [PaymentStatus.Succeeded, PaymentStatus.Failed])
            .where('createdAt', '>', weekAgo)
            .fetch();
        for (const payment of finished) {
            const balanceItemPayments = await BalanceItemPayment.where({ paymentId: payment.id });
            await BalanceItemService.runLocked(
                balanceItemPayments.map((p) => p.balanceItemId),
                async (balanceItems) => await CreditService.syncUsage(payment, balanceItems),
            );
        }
        for (const account of await CreditService.getAccounts(
            sellingOrganization,
            payingOrganization,
        )) {
            await CreditAccount.updateBalance(account.id);
        }

        const pending = await payments()
            .where('status', [PaymentStatus.Created, PaymentStatus.Pending])
            .fetch();
        for (const reserved of pending) {
            const mutation = await CreditMutation.select()
                .where('paymentId', reserved.id)
                .whereNot('otherPaymentId', null)
                .first(false);
            const other = mutation?.otherPaymentId
                ? await Payment.getByID(mutation.otherPaymentId)
                : null;
            if (other) {
                await this.updateReservation(other, sellingOrganization);
            } else {
                await this.cancelReservation(reserved, sellingOrganization);
            }
        }
    }

    /** New credits pay the outstanding amounts right away. After a transfer, the buyer gets an email. */
    private static async payOutstandingAfterPurchase(payment: Payment, organization: Organization) {
        const balanceItemPayments = await BalanceItemPayment.where({ paymentId: payment.id });
        const items = await BalanceItem.getByIDs(
            ...balanceItemPayments.map((p) => p.balanceItemId),
        );
        if (!items.some((item) => item.type === BalanceItemType.CreditPurchase)) {
            return;
        }
        const payingOrganization = await Organization.getByID(payment.payingOrganizationId!, true);

        // Not awaited: this waits for the lock that is held while a payment is started
        void QueueHandler.outsideQueues(() =>
            this.runLocked(organization, payingOrganization, async () => {
                try {
                    await this.payOutstanding({
                        sellingOrganization: organization,
                        payingOrganization,
                    });
                } finally {
                    if (payment.method === PaymentMethod.Transfer) {
                        await CreditService.notifyAvailable(organization, payingOrganization);
                    }
                }
            }),
        ).catch((error) => {
            // Tried again every morning
            void reportException({
                error,
                boundary: 'backend.credits.pay_outstanding',
                logger,
                body: 'Failed to use new credits for the outstanding amounts',
            });
        });
    }

    private static containsPurchase(balanceItems: Map<BalanceItem, number>) {
        // A purchase that was paid twice can still be a discount
        return [...balanceItems].some(
            ([item, amount]) => amount > 0 && item.type === BalanceItemType.CreditPurchase,
        );
    }

    /**
     * Throws when there aren't enough credits
     */
    static async pay(options: {
        balanceItems: Map<BalanceItem, number>;
        sellingOrganization: Organization;
        payingOrganization: Organization;
        customer: PaymentCustomer;
        adminUserId?: string | null;
    }) {
        return await this.runLocked(
            options.sellingOrganization,
            options.payingOrganization,
            async () =>
                await this.createPayment({
                    ...options,
                    balanceItems: await this.reload(options.balanceItems),
                }),
        );
    }

    /**
     * The amounts could be paid in the meantime, while waiting for the lock
     */
    private static async reload(balanceItems: Map<BalanceItem, number>) {
        const models = await BalanceItem.getByIDs(...[...balanceItems.keys()].map((i) => i.id));
        const result = new Map<BalanceItem, number>();
        for (const [{ id }, amount] of balanceItems) {
            const item = models.find((i) => i.id === id);
            // New purchases are hidden until they are paid
            const open =
                item?.status === BalanceItemStatus.Hidden ? item.priceUnpaid : item?.priceOpen;
            if (!item || open === undefined || !this.isOpen(amount, open)) {
                throw new SimpleError({
                    code: 'balance_changed',
                    message: 'The balance items are no longer open',
                    human: $t('%vg'),
                });
            }
            result.set(item, amount);
        }
        return result;
    }

    static isOpen(amount: number, open: number) {
        return (
            amount === 0 ||
            (Math.sign(open) === Math.sign(amount) && Math.abs(amount) <= Math.abs(open))
        );
    }

    /**
     * Gives credits back for balance items that were paid with credits and are canceled or lowered afterwards. Those
     * can't be a discount on a next payment, because that payment is invoiced and the credits already were.
     */
    static async refundOverpaid(
        sellingOrganization: Organization,
        payingOrganization: Organization,
    ) {
        const accounts = await CreditService.getAccounts(sellingOrganization, payingOrganization);
        if (accounts.length === 0) {
            return;
        }

        await this.runLocked(sellingOrganization, payingOrganization, async () => {
            const items = await BalanceItem.select()
                .where('organizationId', sellingOrganization.id)
                .where('payingOrganizationId', payingOrganization.id)
                .whereNot('status', BalanceItemStatus.Hidden)
                .where('priceOpen', '<', 0)
                .fetch();
            if (items.length === 0) {
                return;
            }
            // Credits of a canceled purchase can't be used and be a discount at the same time
            await CreditService.syncCanceledPurchases(items);

            const { balanceItemPayments, payments } = await BalanceItem.loadPayments(items);
            const creditPaymentIds = payments
                .filter(
                    (p) =>
                        p.method === PaymentMethod.Credits && p.status === PaymentStatus.Succeeded,
                )
                .map((p) => p.id);
            if (creditPaymentIds.length === 0) {
                return;
            }
            const mutations = await CreditMutation.select()
                .where('paymentId', creditPaymentIds)
                .fetch();

            // Credits go back to the account they came from, also when the VAT changed in the meantime
            for (const account of accounts) {
                const paymentIds = new Set(
                    mutations.filter((m) => m.accountId === account.id).map((m) => m.paymentId),
                );
                const refunds = new Map<BalanceItem, number>();
                for (const item of items) {
                    const paidWithCredits = balanceItemPayments
                        .filter((p) => p.balanceItemId === item.id && paymentIds.has(p.paymentId))
                        .reduce((sum, p) => sum + p.price, 0);
                    const amount = Math.min(
                        BalanceItemService.getReceivedDiscount(item),
                        paidWithCredits,
                    );
                    if (amount > 0) {
                        refunds.set(item, -amount);
                    }
                }
                if (refunds.size === 0) {
                    continue;
                }

                await this.createPayment({
                    balanceItems: refunds,
                    account,
                    sellingOrganization,
                    payingOrganization,
                    customer: await this.getDefaultCustomer(payingOrganization),
                    type: PaymentType.Refund,
                });
            }
        });
    }

    /**
     * Uses the available credits for the outstanding balance. What remains after that stays outstanding.
     */
    static async payOutstanding({
        sellingOrganization,
        payingOrganization,
        adminUserId,
        includeNotDue = false,
    }: {
        sellingOrganization: Organization;
        payingOrganization: Organization;
        adminUserId?: string | null;
        /** Also pay amounts before their due date */
        includeNotDue?: boolean;
    }): Promise<void> {
        await this.refundOverpaid(sellingOrganization, payingOrganization);

        if (!(await CreditService.isEnabled(sellingOrganization, payingOrganization))) {
            return;
        }

        await this.runLocked(sellingOrganization, payingOrganization, async () => {
            const accounts = (
                await CreditService.getAccounts(sellingOrganization, payingOrganization)
            ).filter((account) => this.getMaximumPrice(account.balance) > 0);
            if (accounts.length === 0) {
                return;
            }

            const outstanding = await CachedBalance.balanceForObjects(
                sellingOrganization.id,
                [payingOrganization.id],
                ReceivableBalanceType.organization,
            );
            for (const account of accounts) {
                const balanceItems = this.divide(
                    outstanding.filter(
                        (item) =>
                            (includeNotDue || item.isAfterDueDate) &&
                            CreditTypeService.getForItem(item) === account.type &&
                            // A purchase that was paid twice is a discount
                            (item.type !== BalanceItemType.CreditPurchase || item.priceOpen < 0),
                    ),
                    this.getMaximumPrice(account.balance),
                );
                if (balanceItems.size === 0) {
                    continue;
                }

                await this.createPayment({
                    balanceItems,
                    account,
                    sellingOrganization,
                    payingOrganization,
                    customer: await this.getDefaultCustomer(payingOrganization),
                    adminUserId,
                });
            }
        });
    }

    /**
     * Discounts are used first, then the oldest balance items are paid. The total is never more than the maximum, or than
     * what is due after all discounts: some discounts have to be used by a payment with an invoice.
     */
    static divide(items: BalanceItem[], maximum: number) {
        const result = new Map<BalanceItem, number>();
        const total = items.reduce(
            (sum, item) =>
                sum +
                (item.priceOpen < 0
                    ? -BalanceItemService.getReceivedDiscount(item)
                    : item.priceOpen),
            0,
        );
        if (total <= 0) {
            return result;
        }

        let left = Math.min(maximum, total);
        for (const item of items) {
            const discount = BalanceItemService.getInvoicedDiscount(item);
            if (discount > 0) {
                result.set(item, -discount);
                left += discount;
            }
        }

        const payable = items
            .filter((item) => item.priceOpen > 0)
            .sort((a, b) => Sorter.byDateValue(b.createdAt, a.createdAt));
        for (const item of payable) {
            const amount = Math.min(item.priceOpen, left);
            if (amount <= 0) {
                break;
            }
            result.set(item, amount);
            left -= amount;
        }
        return result;
    }

    static async getDefaultCustomer(payingOrganization: Organization) {
        const admins = await OrganizationAdminService.getFullAdmins(payingOrganization);
        const admin = admins.length > 0 ? admins[0] : null;

        return PaymentCustomer.create({
            firstName: admin?.firstName,
            lastName: admin?.lastName,
            email:
                admin?.email ??
                (await OrganizationAdminService.getReplyEmails(payingOrganization))[0]?.email ??
                null,
            company: payingOrganization.defaultCompanies[0],
        });
    }

    private static async createPayment({
        balanceItems,
        account: selectedAccount,
        sellingOrganization,
        payingOrganization,
        customer,
        adminUserId,
        type = PaymentType.Payment,
        reserve = false,
    }: {
        balanceItems: Map<BalanceItem, number>;
        /** Defaults to the credits that can pay all the balance items */
        account?: CreditAccount;
        sellingOrganization: Organization;
        payingOrganization: Organization;
        customer: PaymentCustomer;
        adminUserId?: string | null;
        type?: PaymentType.Payment | PaymentType.Refund;
        /** Uses the credits, but keeps the payment pending */
        reserve?: boolean;
    }) {
        if (this.containsPurchase(balanceItems)) {
            throw new SimpleError({
                code: 'invalid_payment_method',
                message: 'Cannot buy credits with credits',
                human: $t('Je kan geen credits aankopen met credits.'),
            });
        }

        const { price, roundingAmount } =
            type === PaymentType.Refund
                ? PaymentService.round([...balanceItems.values()].reduce((sum, p) => sum + p, 0))
                : PaymentService.calculateTotalPrice({
                      balanceItems,
                      organization: sellingOrganization,
                  });

        const account = await CreditAccount.getFor({
            organizationId: sellingOrganization.id,
            payingOrganizationId: payingOrganization.id,
            type: selectedAccount?.type ?? CreditService.getTypeForItems([...balanceItems.keys()]),
        });
        if (price > 0 && price > (account?.balance ?? 0)) {
            throw this.insufficientCreditsError();
        }

        const payment = new Payment();
        payment.organizationId = sellingOrganization.id;
        payment.payingOrganizationId = payingOrganization.id;
        payment.customer = customer;
        payment.adminUserId = adminUserId ?? null;
        payment.method = PaymentMethod.Credits;
        payment.type = type;
        payment.status = PaymentStatus.Created;
        payment.price = price;
        payment.roundingAmount = roundingAmount;
        await payment.save();

        try {
            for (const [balanceItem, amount] of balanceItems) {
                const balanceItemPayment = new BalanceItemPayment();
                balanceItemPayment.balanceItemId = balanceItem.id;
                balanceItemPayment.paymentId = payment.id;
                balanceItemPayment.organizationId = sellingOrganization.id;
                balanceItemPayment.price = amount;
                await balanceItemPayment.save();
            }
            await BalanceItemService.updatePaidAndPending([...balanceItems.keys()]);
            if (account) {
                await CreditService.use(payment, [...balanceItems.keys()], account);
            }
            if (reserve) {
                payment.status = PaymentStatus.Pending;
                await payment.save();
                await PaymentService.handlePaymentCreated(payment, sellingOrganization);
                return payment;
            }
        } catch (e) {
            await PaymentService.handlePaymentStatusUpdate({
                payment,
                organization: sellingOrganization,
                status: PaymentStatus.Failed,
            });
            throw e;
        }

        await PaymentService.handlePaymentStatusUpdate({
            payment,
            organization: sellingOrganization,
            status: PaymentStatus.Succeeded,
        });
        return payment;
    }
}
