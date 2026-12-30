import { logs, SeverityNumber } from '@opentelemetry/api';
import { SimpleError } from '@stamhoofd/common-errors';
import type { StripeAccount } from '@stamhoofd/models';
import { BalanceItem, Organization, Payment, Platform } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import {
    BalanceItemStatus,
    BalanceItemType,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    STPackageType,
} from '@stamhoofd/structures';
import { CreditService } from '../services/CreditService.js';
import { VATService } from '../services/VATService.js';
import { STMath } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/backend');

const CACHE_TIMEOUT = 1000 * 60 * 5; // 5 minutes

export class ServiceFeeHelper {
    static #cachedOrganization: Organization | null = null;
    static #cachedOrganizationDate: Date | null = null;

    /**
     * Organization that is invoicing
     */
    static async getInvoicingOrganization() {
        if (
            this.#cachedOrganization &&
            this.#cachedOrganizationDate &&
            this.#cachedOrganizationDate > new Date(Date.now() - CACHE_TIMEOUT)
        ) {
            return this.#cachedOrganization;
        }
        const platform = await Platform.getShared();
        const membershipId = platform.membershipOrganizationId;
        if (!membershipId) {
            return null;
        }

        const org = await Organization.getByID(membershipId, true);
        this.#cachedOrganization = org;
        this.#cachedOrganizationDate = new Date();

        return org;
    }

    /**
     * VAT rate used to charge service fees or transfer fees to organization by the invoicing organization (membershipOrganizationId)
     */
    static async getVATPercentage(organization: Organization) {
        const invoicingOrganization = await this.getInvoicingOrganization();
        if (!invoicingOrganization) {
            throw new SimpleError({
                code: 'unavailable',
                message: 'Payments are temporarily unavailable due to a lack of VAT settings',
                human: $t('%1ay'),
            });
        }

        const customer = organization.defaultCompanies[0];

        if (
            VATService.isVATExcempt({
                sellingOrganization: invoicingOrganization,
                company: customer,
            })
        ) {
            return 0;
        }

        return 21;
    }

    /**
     * Whether credits will pay this fee. Then we don't withhold it from the payout of Stripe, but charge it afterwards
     * like for the other payment methods. The credits are only used the next morning, so this doesn't count on credits
     * that are needed for what is already due and for the fees of earlier payments.
     *
     * @param fee including VAT
     */
    private static async canPayWithCredits(
        payment: Payment,
        organization: Organization,
        fee: number,
    ) {
        const invoicingOrganization = await this.getInvoicingOrganization();
        if (
            !invoicingOrganization ||
            !(await CreditService.isEnabled(invoicingOrganization, organization))
        ) {
            return false;
        }
        const balance = await CreditService.getBalance(invoicingOrganization, organization);
        if (balance < fee) {
            return false;
        }

        const due = await BalanceItem.select()
            .where('organizationId', invoicingOrganization.id)
            .where('payingOrganizationId', organization.id)
            .whereNot('status', BalanceItemStatus.Hidden)
            .whereNot('type', BalanceItemType.CreditPurchase)
            .where('priceOpen', '>', 0)
            .sum(SQL.column('priceOpen'));

        // Not charged yet. Older pending payments are charged after 14 days, see the crons
        const uncharged = () =>
            Payment.select()
                .where('organizationId', organization.id)
                .where('createdAt', '>', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000))
                .whereNot('status', PaymentStatus.Failed)
                .whereNot('id', payment.id ?? '');
        const fees =
            payment.serviceFeeManual +
            (await uncharged()
                .where('serviceFeeManualCharged', 0)
                .sum(SQL.column('serviceFeeManual'))) +
            (await uncharged()
                .where('transferFeeManualCharged', 0)
                .sum(SQL.column('transferFeeManual')));
        const vat = await this.getVATPercentage(organization);
        return balance - due - Math.ceil((fees * (100 + vat)) / 100) >= fee;
    }

    static async setServiceFee(
        payment: Payment,
        organization: Organization,
        type: 'webshop' | 'members' | 'tickets' | 'system',
        itemPrices: number[],
    ): Promise<void> {
        if (type === 'system') {
            return;
        }

        function calculateFee(
            price: number,
            minimumFee: number | null,
            maximumFee: number | null,
            fixed: number,
            percentageTimes100: number,
        ) {
            if (price === 0 && !minimumFee) {
                return 0;
            }
            let fee =
                Math.round(
                    (fixed + Math.max(100, (price * percentageTimes100) / 100 / 100)) / 100,
                ) * 100; // Round to 2 decimals, minimum 1 cent
            if (minimumFee !== null && fee < minimumFee) {
                fee = minimumFee;
            }
            if (maximumFee !== null && fee > maximumFee) {
                fee = maximumFee;
            }
            return fee;
        }

        let serviceFee = 0;

        // Calculate service fee if organization has a package with service fees
        if (organization) {
            const packageStatus =
                type === 'webshop' || type === 'tickets'
                    ? organization.meta.packages.packages.get(STPackageType.Webshops)
                    : organization.meta.packages.packages.get(STPackageType.Members);
            const fees = packageStatus?.activeServiceFees;

            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Service fee settings for payment',
            });

            if (fees && (fees.fixed > 0 || fees.percentage > 0)) {
                serviceFee = itemPrices.reduce((total, price) => {
                    return (
                        total +
                        calculateFee(price, fees.minimum, fees.maximum, fees.fixed, fees.percentage)
                    );
                }, 0);
            }
        }

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Service fee for payment' });

        if (
            serviceFee !== 0 &&
            payment.provider === PaymentProvider.Stripe &&
            payment.stripeAccountId
        ) {
            const vat = await this.getVATPercentage(organization);
            const serviceFeeWithVAT = Math.round((serviceFee * (100 + vat)) / 100 / 100) * 100;
            if (!(await this.canPayWithCredits(payment, organization, serviceFeeWithVAT))) {
                payment.serviceFeePayout = serviceFeeWithVAT;
                return;
            }
        }

        // Without VAT: we'll add the VAT to the invoice
        payment.serviceFeeManual = Math.round(serviceFee / 100) * 100;
    }

    /**
     * Depends on the situation.
     */
    static async setTransferFee({
        payment,
        organization,
        stripeAccount,
    }: {
        payment: Payment;
        organization: Organization;
        stripeAccount?: StripeAccount | null | undefined;
    }) {
        if (
            payment.provider !== PaymentProvider.Stripe &&
            payment.provider !== PaymentProvider.Buckaroo
        ) {
            return;
        }

        if (payment.provider === PaymentProvider.Stripe && !stripeAccount) {
            throw new Error('Missing StripeAccount');
        }

        const totalPrice = STMath.round(payment.price / 100); // Convert from 4 decimal places to 2 decimal places for this calculation

        if (totalPrice <= 0) {
            return;
        }

        if (stripeAccount && stripeAccount.meta.type === 'standard') {
            // Submerchant is charged by Stripe for the fees directly
            return;
        }

        let feeWithoutVAT = 0;

        // Excluding VAT
        function calculateFee(fixed: number, percentageTimes100: number) {
            return STMath.round(fixed + Math.max(1, (totalPrice * percentageTimes100) / 100 / 100)); // € 0,21 + 0,2%
        }

        if (payment.method === PaymentMethod.iDEAL) {
            feeWithoutVAT = calculateFee(21, 20); // € 0,21 + 0,2%
        } else if (payment.method === PaymentMethod.Bancontact) {
            feeWithoutVAT = calculateFee(24, 20); // € 0,24 + 0,2%
        } else {
            feeWithoutVAT = calculateFee(25, 150); // € 0,25 + 1,5%
        }

        const vat = await this.getVATPercentage(organization);
        // Convert back to 4 decimal places for storage
        const transferFee = STMath.round((feeWithoutVAT * (100 + vat)) / 100) * 100;

        if (
            payment.provider === PaymentProvider.Stripe &&
            (await this.canPayWithCredits(payment, organization, transferFee))
        ) {
            payment.transferFeeManual = feeWithoutVAT * 100;
            return;
        }

        payment.transferFee = transferFee;

        if (payment.provider === PaymentProvider.Buckaroo) {
            // We'll need to charge this separately, VAT is added to the balance item
            payment.transferFeeManual = feeWithoutVAT * 100;
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Transfer fee for payment' });
        } else {
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Transfer fee for payment' });
        }
    }
}
