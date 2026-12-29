import { SimpleError } from '@stamhoofd/common-errors';
import { BalanceItem, Organization, Platform } from '@stamhoofd/models';
import type { Company, OrganizationCheckout } from '@stamhoofd/structures';
import { BalanceItemStatus, PaymentMethod } from '@stamhoofd/structures';
import { getCompanyPaymentConfiguration } from '@stamhoofd/structures/billing/companyPaymentMethods.js';
import { BalanceItemService } from './BalanceItemService.js';
import { CreditService } from './CreditService.js';

export class OrganizationCheckoutService {
    static async getSellingOrganization(id: string): Promise<Organization> {
        const sellingOrganization = await Organization.getByID(id);
        if (!sellingOrganization || !sellingOrganization.active) {
            throw new SimpleError({
                statusCode: 404,
                code: 'not_found',
                message: 'Selling organization not found',
                human: $t('%1R5'),
                field: 'sellingOrganization',
            });
        }
        return sellingOrganization;
    }

    static async getPaymentConfiguration(
        sellingOrganization: Organization,
        company: Company | null | undefined,
    ) {
        const configuration = sellingOrganization.meta.registrationPaymentConfiguration;
        if (
            STAMHOOFD.userMode === 'organization' &&
            sellingOrganization.id === (await Platform.getShared()).membershipOrganizationId
        ) {
            return getCompanyPaymentConfiguration(configuration, company);
        }
        return configuration;
    }

    /**
     * Whether discounts from pending payments are ignored. Also when the buyer has credits but doesn't use them, so the
     * total stays the same after turning them off.
     */
    static async needsReceivedMoney({
        checkout,
        sellingOrganization,
        payingOrganization,
    }: {
        checkout: OrganizationCheckout;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }) {
        return (
            checkout.purchases.credits > 0 ||
            checkout.paymentMethod === PaymentMethod.Credits ||
            checkout.creditsPrice > 0 ||
            (await CreditService.getBalance(sellingOrganization, payingOrganization)) > 0
        );
    }

    /**
     * Loads and validates the outstanding balance items that are selected in the checkout
     */
    static async getSelectedBalances({
        checkout,
        sellingOrganization,
        payingOrganization,
        onlyInvoiced,
    }: {
        checkout: OrganizationCheckout;
        sellingOrganization: Organization;
        payingOrganization: Organization;
        /** Ignore discounts from payments without an invoice */
        onlyInvoiced: boolean;
    }): Promise<Map<BalanceItem, number>> {
        const balanceItems: Map<BalanceItem, number> = new Map();

        if (
            checkout.purchases.credits &&
            checkout.balances.size > 0 &&
            sellingOrganization.privateMeta.invoiceSettings.multiPurposeCredits
        ) {
            throw new SimpleError({
                code: 'unavailable',
                message:
                    'Multi-purpose vouchers have a receipt, so they cannot be bought together with something else',
                human: $t(
                    'Je kan credits niet samen met openstaande bedragen betalen. Betaal ze apart.',
                ),
            });
        }

        // Update balances before we start
        await BalanceItemService.flushCaches(payingOrganization.id);

        // Validate balance items (can only happen serverside)
        const balanceItemIds = [...checkout.balances.keys()];

        if (balanceItemIds.length === 0) {
            return balanceItems;
        }

        const models = await BalanceItem.select()
            .where('id', balanceItemIds)
            .andWhere('organizationId', sellingOrganization.id)
            .andWhere('payingOrganizationId', payingOrganization.id)
            // The open price of an unpaid purchase is negative while its payment is pending
            .whereNot('status', BalanceItemStatus.Hidden)
            .limit(balanceItemIds.length)
            .fetch();

        const changedError = () =>
            new SimpleError({
                code: 'balance_changed',
                message: $t('%vg'),
            });

        if (models.length !== balanceItemIds.length) {
            throw changedError();
        }

        const needsReceivedMoney = await this.needsReceivedMoney({
            checkout,
            sellingOrganization,
            payingOrganization,
        });
        for (const [id, amount] of checkout.balances) {
            if (amount === 0) {
                continue;
            }

            const item = models.find((b) => b.id === id);
            if (!item || item.priceOpen === 0) {
                throw changedError();
            }

            if ((item.priceOpen > 0 && amount < 0) || amount > item.priceOpen) {
                throw changedError();
            }

            if ((item.priceOpen < 0 && amount > 0) || amount < item.priceOpen) {
                throw changedError();
            }

            if (amount < 0 && (needsReceivedMoney || onlyInvoiced)) {
                const discount = onlyInvoiced
                    ? BalanceItemService.getInvoicedDiscount(item)
                    : BalanceItemService.getReceivedDiscount(item);
                if (discount > 0) {
                    balanceItems.set(item, Math.max(amount, -discount));
                }
                continue;
            }
            balanceItems.set(item, amount);
        }

        return balanceItems;
    }
}
