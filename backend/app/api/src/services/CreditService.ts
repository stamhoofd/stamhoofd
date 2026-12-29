import { logs, SeverityNumber } from '@opentelemetry/api';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization, Payment } from '@stamhoofd/models';
import { BalanceItem, Platform } from '@stamhoofd/models';
import { CreditAccount } from '@stamhoofd/models/models/CreditAccount.js';
import { CreditMutation } from '@stamhoofd/models/models/CreditMutation.js';
import { SQL } from '@stamhoofd/node-sql';
import type { Company } from '@stamhoofd/structures';
import {
    BalanceItemStatus,
    BalanceItemType,
    EmailTemplateType,
    PaymentMethod,
    PaymentStatus,
    Replacement,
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
import { CreditTypeService } from './CreditTypeService.js';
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
     * Credits and purchase orders are only used to pay Stamhoofd for now.
     */
    static async isEnabled(sellingOrganization: Organization, payingOrganization: Organization) {
        const platform = await Platform.getShared();
        return (
            STAMHOOFD.userMode === 'organization' &&
            sellingOrganization.id === platform.membershipOrganizationId &&
            (platform.config.featureFlags.includes(CREDITS_FEATURE_FLAG) ||
                payingOrganization.privateMeta.featureFlags.includes(CREDITS_FEATURE_FLAG))
        );
    }

    static async assertEnabled(
        sellingOrganization: Organization,
        payingOrganization: Organization,
    ) {
        if (!(await this.isEnabled(sellingOrganization, payingOrganization))) {
            throw new SimpleError({
                statusCode: 404,
                code: 'unavailable',
                message: 'Credits and purchase orders are not enabled for this organization',
                human: $t('Betalen met credits of een bestelbon is hier niet mogelijk.'),
            });
        }
    }

    static async getAccounts(sellingOrganization: Organization, payingOrganization: Organization) {
        return await CreditAccount.getAllFor({
            organizationId: sellingOrganization.id,
            payingOrganizationId: payingOrganization.id,
        });
    }

    /** The account with the credits that can pay new charges */
    static async getCurrentAccount(
        sellingOrganization: Organization,
        payingOrganization: Organization,
    ) {
        return await CreditAccount.getFor({
            organizationId: sellingOrganization.id,
            payingOrganizationId: payingOrganization.id,
            type: CreditTypeService.getForOrganization(sellingOrganization, payingOrganization),
        });
    }

    /** The credits that can pay new charges */
    static async getBalance(sellingOrganization: Organization, payingOrganization: Organization) {
        const account = await this.getCurrentAccount(sellingOrganization, payingOrganization);
        return account?.balance ?? 0;
    }

    static async hasCredits(sellingOrganization: Organization, payingOrganization: Organization) {
        const accounts = await this.getAccounts(sellingOrganization, payingOrganization);
        return accounts.some((account) => account.balance > 0);
    }

    static async getStructure(sellingOrganization: Organization, payingOrganization: Organization) {
        const accounts = await this.getAccounts(sellingOrganization, payingOrganization);
        if (accounts.length === 0) {
            return CreditBalance.create({});
        }
        const type = CreditTypeService.getForOrganization(sellingOrganization, payingOrganization);

        const mutations = await CreditMutation.select()
            .where(
                'accountId',
                accounts.map((account) => account.id),
            )
            .orderBy('createdAt', 'DESC')
            .limit(100)
            .fetch();

        return CreditBalance.create({
            balance: accounts.find((account) => account.type === type)?.balance ?? 0,
            blockedBalance: accounts
                .filter((account) => account.type !== type)
                .reduce((sum, account) => sum + Math.max(0, account.balance), 0),
            mutations: mutations.map((mutation) => CreditMutationStruct.create(mutation)),
        });
    }

    /**
     * Creates the (unsaved) balance item to buy credits. It stays hidden until it is paid or invoiced.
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
                human: $t('Je moet minstens voor {price} credits aankopen.', {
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
        item.VATPercentage = 21;
        item.VATExcempt = VATService.getVATExcempt({
            company,
            sellingOrganization,
            type: 'services',
        });
        item.VATIncluded = !item.VATExcempt; // Makes sure price with VAT always matches unitPrice
        // The invoice also shows the price without VAT next to this name
        item.name = item.VATIncluded
            ? $t('{price} credits (incl. btw)', { price: Formatter.price(credits) })
            : $t('{price} credits', { price: Formatter.price(credits) });
        item.quantity = 1;
        item.unitPrice = credits;
        item.createdAt = new Date();
        item.status = BalanceItemStatus.Hidden;
        return item;
    }

    /**
     * Uses the credits of an account for a new payment. When the payment is canceled, syncUsage gives them back.
     */
    static async use(payment: Payment, balanceItems: BalanceItem[], account: CreditAccount) {
        await this.correctUsage(payment, balanceItems, -payment.price, account);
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
        account?: CreditAccount,
    ) {
        if (!payment.organizationId || !payment.payingOrganizationId) {
            return;
        }
        await this.correct({
            organizationId: payment.organizationId,
            payingOrganizationId: payment.payingOrganizationId,
            type: CreditMutationType.Usage,
            account,
            balanceItems,
            source: { paymentId: payment.id },
            expected,
            description: Formatter.uniqueArray(
                balanceItems.map((item) => item.getStructure().itemTitle),
            ).join(', '),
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
            await this.correct({
                organizationId: item.organizationId,
                payingOrganizationId: item.payingOrganizationId,
                type: CreditMutationType.Purchase,
                balanceItems: [item],
                source: { balanceItemId: item.id },
                expected: this.getPurchasedCredits(item),
                description: item.name,
            });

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
        const mutation = await CreditMutation.select().where('balanceItemId', item.id).first(false);
        const account = mutation && (await CreditAccount.getByID(mutation.accountId));
        return !!account && account.balance < 0;
    }

    /**
     * Warns once per purchase when 20% of the last bought credits is left, and once when all credits are used
     */
    static async warnWhenLow(sellingOrganization: Organization, payingOrganization: Organization) {
        if (!(await this.isEnabled(sellingOrganization, payingOrganization))) {
            return;
        }

        const account = await this.getCurrentAccount(sellingOrganization, payingOrganization);
        if (!account) {
            return;
        }

        // Payments are rounded to a cent, so what is left can be too small to use
        const isEmpty = account.balance < 100;
        if (isEmpty ? account.emptyBalanceEmailAt : account.lowBalanceEmailAt) {
            return;
        }

        const lastPurchase = await CreditMutation.select()
            .where('accountId', account.id)
            .where('type', CreditMutationType.Purchase)
            .where('amount', '>', 0)
            .orderBy('createdAt', 'DESC')
            .first(false);
        if (
            !lastPurchase ||
            (!isEmpty && account.balance > lastPurchase.amount * LOW_BALANCE_RATIO)
        ) {
            return;
        }

        // Before sending, so an error never sends the email every day
        account.lowBalanceEmailAt = new Date();
        if (isEmpty) {
            account.emptyBalanceEmailAt = new Date();
        }
        await account.save();

        await this.sendBalanceEmail({
            type: isEmpty ? EmailTemplateType.CreditsEmpty : EmailTemplateType.CreditsLow,
            balance: Math.max(0, account.balance),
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

    /** Throws when no credits can pay all these items */
    static getTypeForItems(balanceItems: BalanceItem[]) {
        const type = CreditTypeService.getForItems(balanceItems);
        if (!type) {
            throw new SimpleError({
                code: 'invalid_payment_method',
                message: 'These credits cannot pay balance items with another VAT',
                human: $t(
                    'Je kan deze bedragen niet samen met credits betalen, omdat er een andere btw op staat dan op je credits.',
                ),
            });
        }
        return type;
    }

    private static async correct({
        organizationId,
        payingOrganizationId,
        type,
        account: newAccount,
        balanceItems,
        source,
        expected,
        description,
    }: {
        organizationId: string;
        payingOrganizationId: string;
        type: CreditMutationType;
        /** Only used when nothing was added or used for this source yet. Defaults to the VAT of the balance items. */
        account?: CreditAccount;
        balanceItems: BalanceItem[];
        source: { paymentId: string } | { balanceItemId: string };
        expected: number;
        description: string;
    }) {
        const [column, id] = Object.entries(source)[0];
        const current = await CreditMutation.select().where(column, id).sum(SQL.column('amount'));
        const amount = expected - current;
        if (amount === 0) {
            return;
        }

        // The VAT of the items can change afterwards, but corrections stay on the same account
        const existing = await CreditMutation.select().where(column, id).first(false);
        const account = existing
            ? await CreditAccount.getByID(existing.accountId, true)
            : (newAccount ??
              (await CreditAccount.getOrCreateFor({
                  organizationId,
                  payingOrganizationId,
                  type: this.getTypeForItems(balanceItems),
              })));

        const mutation = new CreditMutation();
        mutation.accountId = account.id;
        mutation.type = type;
        mutation.amount = amount;
        mutation.description = description.substring(0, 255);
        Object.assign(mutation, source);
        await mutation.save();

        await CreditAccount.updateBalance(account.id);

        if (amount > 0) {
            // Warn again when these credits are used up
            account.emptyBalanceEmailAt = null;
            if (type === CreditMutationType.Purchase) {
                account.lowBalanceEmailAt = null;
            }
            await account.save();
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Changed credits',
            attributes: { type, amount },
        });
    }
}
