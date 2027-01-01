import { logs, SeverityNumber } from '@opentelemetry/api';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization, Payment } from '@stamhoofd/models';
import { BalanceItem, Platform } from '@stamhoofd/models';
import { CreditAccount } from '@stamhoofd/models/models/CreditAccount.js';
import { CreditMutation } from '@stamhoofd/models/models/CreditMutation.js';
import { SQL } from '@stamhoofd/node-sql';
import type { Company } from '@stamhoofd/structures';
import type { CreditVAT } from '@stamhoofd/structures/billing/CreditBalance.js';
import {
    BalanceItemStatus,
    BalanceItemType,
    EmailTemplateType,
    PaymentMethod,
    PaymentStatus,
    Replacement,
    VATExcemptReason,
} from '@stamhoofd/structures';
import {
    CreditBalance,
    CREDITS_FEATURE_FLAG,
    CreditMutation as CreditMutationStruct,
    CreditMutationType,
    MINIMUM_CREDITS_PURCHASE,
} from '@stamhoofd/structures/billing/CreditBalance.js';
import { Formatter } from '@stamhoofd/utility';
import { sendEmailTemplate } from '../helpers/EmailBuilder.js';
import { BalanceItemService } from './BalanceItemService.js';
import { OrganizationAdminService } from './OrganizationAdminService.js';
import { VATService } from './VATService.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Part of the last bought credits
 */
const LOW_BALANCE_RATIO = 0.2;

/**
 * Keeps track of the credits of organizations. See CreditPaymentService to pay with credits.
 */
export class CreditService {
    /**
     * Credits and purchase orders are only used to pay Stamhoofd for now, never on other platforms.
     */
    static async isSeller(organizationId: string) {
        return (
            STAMHOOFD.userMode === 'organization' &&
            organizationId === (await Platform.getShared()).membershipOrganizationId
        );
    }

    static async assertSeller(sellingOrganization: Organization) {
        if (!(await this.isSeller(sellingOrganization.id))) {
            throw this.unavailableError();
        }
    }

    /**
     * Whether new credits can be bought and new pro forma invoices can be requested. Don't check this to use credits
     * that were bought already: those aren't refunded, so they stay usable after the seller turns this off.
     */
    static async isEnabled(sellingOrganization: Organization, payingOrganization: Organization) {
        const platform = await Platform.getShared();
        return (
            (await this.isSeller(sellingOrganization.id)) &&
            sellingOrganization.meta.registrationPaymentConfiguration.enableCredits &&
            // Only while testing with a few buyers
            (platform.config.featureFlags.includes(CREDITS_FEATURE_FLAG) ||
                payingOrganization.privateMeta.featureFlags.includes(CREDITS_FEATURE_FLAG))
        );
    }

    static async assertEnabled(
        sellingOrganization: Organization,
        payingOrganization: Organization,
    ) {
        if (!(await this.isEnabled(sellingOrganization, payingOrganization))) {
            throw this.unavailableError();
        }
    }

    private static unavailableError() {
        return new SimpleError({
            statusCode: 404,
            code: 'unavailable',
            message: 'Credits and purchase orders are not enabled for this organization',
            human: $t('%agk'),
        });
    }

    static async getAccounts(sellingOrganization: Organization, payingOrganization: Organization) {
        return await CreditAccount.getAllFor({
            organizationId: sellingOrganization.id,
            payingOrganizationId: payingOrganization.id,
        });
    }

    /** Can be negative when a purchase was refunded after its credits were used */
    static async getBalance(sellingOrganization: Organization, payingOrganization: Organization) {
        return this.sumBalances(await this.getAccounts(sellingOrganization, payingOrganization));
    }

    private static sumBalances(accounts: CreditAccount[]) {
        return accounts.reduce((sum, account) => sum + account.balance, 0);
    }

    static async getStructure({
        sellingOrganization,
        payingOrganization,
        openPurchaseIds,
    }: {
        sellingOrganization: Organization;
        payingOrganization: Organization;
        /** Balance items of the purchases that can still be paid */
        openPurchaseIds: string[];
    }) {
        const accounts = await this.getAccounts(sellingOrganization, payingOrganization);
        if (accounts.length === 0) {
            return CreditBalance.create({});
        }
        const accountIds = accounts.map((account) => account.id);
        const mutations = await CreditMutation.select()
            .where('accountId', accountIds)
            .whereNot('validAt', null)
            .orderBy('validAt', 'DESC')
            .limit(100)
            .fetch();
        const pending = await CreditMutation.select()
            .where('accountId', accountIds)
            .where('validAt', null)
            .where('balanceItemId', openPurchaseIds)
            .sum(SQL.column('amount'));

        // One payment can use the credits of multiple purchases
        const structures = new Map<string, CreditMutationStruct>();
        for (const mutation of mutations) {
            const key = mutation.paymentId
                ? mutation.paymentId + '-' + Math.sign(mutation.amount)
                : mutation.id;
            const existing = structures.get(key);
            if (existing) {
                existing.amount += mutation.amount;
            } else {
                structures.set(
                    key,
                    CreditMutationStruct.create({ ...mutation, validAt: mutation.validAt! }),
                );
            }
        }

        return CreditBalance.create({
            balance: this.sumBalances(accounts),
            pendingBalance: pending,
            mutations: [...structures.values()],
        });
    }

    /** The VAT that is paid when buying credits */
    private static getPurchaseVAT(
        sellingOrganization: Organization,
        company: Company | null | undefined,
    ): CreditVAT {
        if (sellingOrganization.privateMeta.invoiceSettings.multiPurposeCredits) {
            return { VATPercentage: 0, VATExcempt: VATExcemptReason.MultiPurposeVoucher };
        }
        return {
            VATPercentage: 21,
            VATExcempt: VATService.getVATExcempt({
                company,
                sellingOrganization,
                type: 'services',
            }),
        };
    }

    /**
     * Creates the (unsaved) balance item to buy credits. It stays hidden until it is paid or invoiced. Call savePurchase
     * to keep it.
     */
    static createPurchase({
        credits,
        description,
        sellingOrganization,
        payingOrganization,
        company,
    }: {
        credits: number;
        /** Shown below the name on the invoice */
        description: string;
        sellingOrganization: Organization;
        payingOrganization: Organization;
        company: Company | null | undefined;
    }) {
        if (credits < MINIMUM_CREDITS_PURCHASE) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Credits purchase below the minimum',
                human: $t('%ah0', {
                    price: Formatter.price(MINIMUM_CREDITS_PURCHASE),
                }),
                field: 'credits',
            });
        }

        if (credits % 100 !== 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'The price of the credits should be a whole number of cents',
                field: 'credits',
            });
        }

        const item = new BalanceItem();
        item.type = BalanceItemType.CreditPurchase;
        item.description = description;
        item.organizationId = sellingOrganization.id;
        item.payingOrganizationId = payingOrganization.id;
        Object.assign(item, this.getPurchaseVAT(sellingOrganization, company));
        item.VATIncluded = !item.VATExcempt; // Makes sure price with VAT always matches unitPrice
        // The invoice also shows the price without VAT next to this name
        item.name = item.VATIncluded
            ? $t('%ahI', { price: Formatter.price(credits) })
            : $t('%afS', { price: Formatter.price(credits) });
        item.quantity = 1;
        item.unitPrice = credits;
        item.createdAt = new Date();
        item.status = BalanceItemStatus.Hidden;
        return item;
    }

    /** The bought credits are pending until they are paid */
    static async savePurchase(item: BalanceItem) {
        await item.save();
        const mutation = new CreditMutation();
        mutation.accountId = (await this.getAccountOfPurchase(item)).id;
        mutation.type = CreditMutationType.Purchase;
        mutation.amount = item.priceWithVAT;
        mutation.description = item.name.substring(0, 255);
        mutation.balanceItemId = item.id;
        await mutation.save();
    }

    private static async getAccountOfPurchase(item: BalanceItem) {
        return await CreditAccount.getOrCreateFor({
            organizationId: item.organizationId,
            payingOrganizationId: item.payingOrganizationId!,
            VATPercentage: item.VATExcempt ? 0 : (item.VATPercentage ?? 0),
            VATExcempt: item.VATExcempt,
        });
    }

    /**
     * Uses credits for a new payment. When the payment is canceled, syncUsage gives them back.
     *
     * @param returned For a refund: the credits of every purchase that are given back
     */
    static async use(
        payment: Payment,
        balanceItems: BalanceItem[],
        returned?: { accountId: string; balanceItemId: string | null; amount: number }[],
    ) {
        if (returned) {
            await this.addUsages(payment, balanceItems, returned);
        } else {
            await this.correctUsage(payment, balanceItems, -payment.price);
        }
    }

    /**
     * Makes the used credits match a payment, after its status changed. Safe to call multiple times. A pending payment
     * with credits already uses them, so they are still available when the other part is paid.
     *
     * Call this with the balance items locked.
     */
    static async syncUsage(payment: Payment, balanceItems: BalanceItem[]) {
        if (payment.method === PaymentMethod.Credits) {
            const isUsed =
                payment.status === PaymentStatus.Succeeded ||
                payment.status === PaymentStatus.Pending;
            await this.correctUsage(payment, balanceItems, isUsed ? -payment.price : 0);
        }
    }

    private static async correctUsage(
        payment: Payment,
        balanceItems: BalanceItem[],
        expected: number,
    ) {
        if (!payment.organizationId || !payment.payingOrganizationId) {
            return;
        }

        const mutations = await CreditMutation.select().where('paymentId', payment.id).fetch();
        let left = expected - mutations.reduce((sum, mutation) => sum + mutation.amount, 0);
        const usages: { accountId: string; balanceItemId: string | null; amount: number }[] = [];
        const add = (
            { accountId, balanceItemId }: { accountId: string; balanceItemId: string | null },
            available: number,
        ) => {
            const amount = Math.sign(left) * Math.min(Math.abs(left), Math.abs(available));
            if (amount !== 0) {
                usages.push({ accountId, balanceItemId, amount });
                left -= amount;
            }
        };

        // First undo what this payment did before
        for (const mutation of this.sumPerPurchase(mutations)) {
            if (Math.sign(mutation.amount) === -Math.sign(left)) {
                add(mutation, mutation.amount);
            }
        }

        if (left !== 0) {
            const accounts = await CreditAccount.getAllFor({
                organizationId: payment.organizationId,
                payingOrganizationId: payment.payingOrganizationId,
            });
            const purchases = await CreditMutation.getRemaining(accounts.map((a) => a.id));
            if (left < 0) {
                // Credits with the same VAT first, so the invoice has less to correct
                const hasSameVAT = ({ accountId }: { accountId: string }) => {
                    const account = accounts.find((a) => a.id === accountId)!;
                    return balanceItems.some(
                        (item) =>
                            item.VATExcempt === account.VATExcempt &&
                            (item.VATExcempt || item.VATPercentage === account.VATPercentage),
                    );
                };
                for (const purchase of [
                    ...purchases.filter((p) => hasSameVAT(p)),
                    ...purchases.filter((p) => !hasSameVAT(p)),
                ]) {
                    if (purchase.remaining > 0) {
                        add(purchase, purchase.remaining);
                    }
                }
            }
            const last = purchases[purchases.length - 1];
            if (last) {
                // The credits were used in the meantime: the balance becomes negative
                add(last, left);
            }
        }
        await this.addUsages(payment, balanceItems, usages);
    }

    private static async addUsages(
        payment: Payment,
        balanceItems: BalanceItem[],
        usages: { accountId: string; balanceItemId: string | null; amount: number }[],
    ) {
        const description = Formatter.uniqueArray(
            balanceItems.map((item) => item.getStructure().itemTitle),
        ).join(', ');
        for (const usage of usages) {
            const mutation = new CreditMutation();
            mutation.accountId = usage.accountId;
            mutation.type = CreditMutationType.Usage;
            mutation.amount = usage.amount;
            mutation.description = description.substring(0, 255);
            mutation.balanceItemId = usage.balanceItemId;
            mutation.paymentId = payment.id;
            await this.saveValid(mutation);
        }
    }

    static sumPerPurchase(
        mutations: Pick<CreditMutation, 'accountId' | 'balanceItemId' | 'amount'>[],
    ) {
        const result: { accountId: string; balanceItemId: string | null; amount: number }[] = [];
        for (const { accountId, balanceItemId, amount } of mutations) {
            const existing = result.find(
                (r) => r.accountId === accountId && r.balanceItemId === balanceItemId,
            );
            if (existing) {
                existing.amount += amount;
            } else {
                result.push({ accountId, balanceItemId, amount });
            }
        }
        return result;
    }

    private static async saveValid(mutation: CreditMutation) {
        const now = new Date();
        now.setMilliseconds(0);
        mutation.validAt = now;
        await mutation.save();
        await CreditAccount.updateBalance(mutation.accountId);

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Changed credits',
            attributes: { type: mutation.type, amount: mutation.amount },
        });
    }

    /**
     * Makes the bought credits equal the price that is paid for them, so refunds and chargebacks take credits back.
     * Safe to call multiple times.
     *
     * Call this with the balance items locked and after updating their paid price.
     */
    static async syncPurchases(balanceItems: BalanceItem[]) {
        const purchaseIds = balanceItems
            .filter((item) => item.type === BalanceItemType.CreditPurchase)
            .map((item) => item.id);

        // Load again: the paid price is updated in the database
        for (const item of await BalanceItem.getByIDs(...purchaseIds)) {
            if (!item.payingOrganizationId) {
                continue;
            }
            await this.syncPurchase(item);

            // Credits that nobody pays or invoices are never owed, e.g. after a canceled transfer
            const isUsed =
                item.pricePaid !== 0 || item.pricePending !== 0 || item.priceInvoiced !== 0;
            const status =
                isUsed || (await this.isSpent(item))
                    ? BalanceItemStatus.Due
                    : BalanceItemStatus.Hidden;
            if (item.status !== status && item.status !== BalanceItemStatus.Canceled) {
                item.status = status;
                await item.save();
                await BalanceItem.updatePricePaid([item.id]);
            }
        }
    }

    private static async syncPurchase(item: BalanceItem) {
        const mutations = await CreditMutation.select()
            .where('balanceItemId', item.id)
            .where('type', CreditMutationType.Purchase)
            .fetch();
        const valid = mutations.filter((mutation) => mutation.validAt);
        let amount =
            this.getPurchasedCredits(item) -
            valid.reduce((sum, mutation) => sum + mutation.amount, 0);
        if (amount === 0) {
            return;
        }

        // The VAT of the item can still change until it is paid, but corrections stay on the same account
        const accountId = valid[0]?.accountId ?? (await this.getAccountOfPurchase(item)).id;
        const pending = mutations.find((mutation) => !mutation.validAt);
        if (pending && amount >= pending.amount) {
            pending.accountId = accountId;
            await this.saveValid(pending);
            amount -= pending.amount;
        } else if (pending && amount > 0) {
            // Only a part is paid
            pending.amount -= amount;
            await pending.save();
        }

        if (amount !== 0) {
            const mutation = new CreditMutation();
            mutation.accountId = accountId;
            mutation.type = CreditMutationType.Purchase;
            mutation.amount = amount;
            mutation.description = item.name.substring(0, 255);
            mutation.balanceItemId = item.id;
            await this.saveValid(mutation);
        }
    }

    /** What is paid too much is a discount on the next payment, so it doesn't give credits as well */
    private static getPurchasedCredits(item: BalanceItem) {
        return item.status === BalanceItemStatus.Canceled
            ? 0
            : Math.min(item.pricePaid, item.priceWithVAT);
    }

    /** The seller can cancel a purchase without changing its payment */
    static async syncCanceledPurchases(items: BalanceItem[]) {
        const purchases = items.filter((item) => item.type === BalanceItemType.CreditPurchase);
        if (purchases.length > 0) {
            await BalanceItemService.runLocked(
                purchases.map((item) => item.id),
                async (balanceItems) => await this.syncPurchases(balanceItems),
            );
        }
    }

    /**
     * Whether credits of this purchase were used before its payment was reversed
     */
    private static async isSpent(item: BalanceItem) {
        const accounts = await CreditAccount.getAllFor({
            organizationId: item.organizationId,
            payingOrganizationId: item.payingOrganizationId!,
        });
        const [{ remaining }] = [
            ...(await CreditMutation.getRemaining(accounts.map((a) => a.id))).filter(
                (purchase) => purchase.balanceItemId === item.id,
            ),
            { remaining: 0 },
        ];
        return remaining < 0 && this.sumBalances(accounts) < 0;
    }

    /**
     * Warns once per purchase when 20% of the last bought credits is left, and once when all credits are used. These
     * emails ask to buy new credits, so they aren't sent when that isn't possible.
     */
    static async warnWhenLow(sellingOrganization: Organization, payingOrganization: Organization) {
        if (!(await this.isEnabled(sellingOrganization, payingOrganization))) {
            return;
        }

        const accounts = await this.getAccounts(sellingOrganization, payingOrganization);
        if (accounts.length === 0) {
            return;
        }
        const balance = this.sumBalances(accounts);
        // Payments are rounded to a cent, so what is left can be too small to use
        const isEmpty = balance < 100;

        const added = await CreditMutation.select()
            .where(
                'accountId',
                accounts.map((account) => account.id),
            )
            .whereNot('validAt', null)
            .where('amount', '>', 0)
            .orderBy('validAt', 'DESC')
            .fetch();
        const lastPurchase = added.find(
            (mutation) => mutation.type === CreditMutationType.Purchase,
        );
        if (!lastPurchase || (!isEmpty && balance > lastPurchase.amount * LOW_BALANCE_RATIO)) {
            return;
        }

        const isSentSince = (
            key: 'lastLowBalanceEmailAt' | 'lastEmptyBalanceEmailAt',
            date: Date,
        ) => accounts.some((account) => account[key] && account[key] >= date);
        if (
            isEmpty
                ? isSentSince('lastEmptyBalanceEmailAt', added[0].validAt!)
                : isSentSince('lastLowBalanceEmailAt', lastPurchase.validAt!)
        ) {
            return;
        }

        // Before sending, so an error never sends the email every day
        for (const account of accounts) {
            account.lastLowBalanceEmailAt = new Date();
            if (isEmpty) {
                account.lastEmptyBalanceEmailAt = new Date();
            }
            await account.save();
        }

        await this.sendBalanceEmail({
            type: isEmpty ? EmailTemplateType.CreditsEmpty : EmailTemplateType.CreditsLow,
            balance: Math.max(0, balance),
            sellingOrganization,
            payingOrganization,
        });
    }

    /**
     * Tells that a transfer for credits is received. That can take days, so nobody is waiting for it in the dashboard.
     */
    static async notifyAvailable(
        sellingOrganization: Organization,
        payingOrganization: Organization,
    ) {
        const balance = await this.getBalance(sellingOrganization, payingOrganization);
        // Outstanding amounts can use everything right away, then the email about used credits is sent
        if (balance >= 100) {
            await this.sendBalanceEmail({
                type: EmailTemplateType.CreditsAvailable,
                balance,
                sellingOrganization,
                payingOrganization,
            });
        }
    }

    private static async sendBalanceEmail({
        type,
        balance,
        sellingOrganization,
        payingOrganization,
    }: {
        type: EmailTemplateType;
        balance: number;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }) {
        await sendEmailTemplate(sellingOrganization, {
            recipients:
                await OrganizationAdminService.getFinanceAdminRecipients(payingOrganization),
            defaultReplacements: [
                Replacement.create({
                    token: 'payingOrganizationName',
                    value: payingOrganization.name,
                }),
                Replacement.create({ token: 'credits', value: Formatter.price(balance) }),
                Replacement.create({
                    token: 'paymentUrl',
                    value:
                        'https://' +
                        payingOrganization.getDashboardHost() +
                        '/boekhouding/openstaand/' +
                        sellingOrganization.uri +
                        '/credits',
                }),
            ],
            template: { type },
            type: 'transactional',
        });
    }
}
