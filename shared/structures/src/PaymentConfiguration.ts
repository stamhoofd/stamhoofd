import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    MapDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';

import type { PaymentCustomer } from './PaymentCustomer.js';
import { PaymentMethod, PaymentMethodHelper } from './PaymentMethod.js';
import { upgradePriceFrom2To4DecimalPlaces } from './upgradePriceFrom2To4DecimalPlaces.js';
import { TransferSettings } from './webshops/TransferSettings.js';

export class PayconiqAccount extends AutoEncoder {
    /**
     * Internal reference (update/delete/...)
     */
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    apiKey: string;

    @field({ decoder: StringDecoder, nullable: true })
    merchantId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    profileId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    name: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    iban: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    callbackUrl: string | null = null;

    /**
     * Temorary stored whether this payconiq API key is probably still on the old system
     */
    @field({ decoder: BooleanDecoder, optional: true })
    legacyApi: boolean = false;

    getDiffName() {
        if (this.name && this.iban) {
            return `${this.name} (${this.iban})`;
        }

        if (this.name) {
            return this.name + ' (Payconiq)';
        }

        if (this.iban) {
            return this.iban + ' (Payconiq)';
        }

        return `Payconiq Account (${this.merchantId ?? this.id})`;
    }

    getDiffValue() {
        // Don't list properties
        return '';
    }

    static get placeholderApiKey() {
        return '••••';
    }
}

/**
 * Should remain private
 */
export class PrivatePaymentConfiguration extends AutoEncoder {
    /**
     * Warning: internal id is used instead of the stripe id
     */
    @field({ decoder: StringDecoder, nullable: true, version: 174 })
    stripeAccountId: string | null = null;
}

export class AdministrationFeeSettings extends AutoEncoder {
    /**
     * In pertenthousand ‱
     * 10 = 0,1% discount
     * 1 = 0,01% discount
     */
    @field({ decoder: IntegerDecoder })
    percentage = 0;

    /**
     * In cents
     */
    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    fixed = 0;

    @field({ decoder: BooleanDecoder, version: 228 })
    zeroIfZero = true;

    calculate(price: number) {
        if (price <= 0 && this.zeroIfZero) {
            return 0;
        }
        return 100 * Math.round((price * this.percentage) / 10000_00) + this.fixed; // we round the percentage fee up to 1 cent
    }

    isEqual(other: AdministrationFeeSettings) {
        return (
            this.percentage === other.percentage &&
            this.fixed === other.fixed &&
            this.zeroIfZero === other.zeroIfZero
        );
    }

    isZero() {
        return this.percentage === 0 && this.fixed === 0;
    }
}

export class PaymentMethodSettings extends AutoEncoder {
    // Note: these settings are public - don't store sensitive information here
    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    minimumAmount = 0;

    /**
     * Only show warning if amount is higher than this
     */
    @field({ decoder: IntegerDecoder, nullable: true })
    @field({ ...upgradePriceFrom2To4DecimalPlaces, nullable: true })
    warningAmount: number | null = null;

    @field({ decoder: StringDecoder })
    warningText = '';

    /**
     * Disable this payment method for private users
     */
    @field({ decoder: BooleanDecoder })
    companiesOnly = false;
}

export class PaymentConfiguration extends AutoEncoder {
    @field({ decoder: TransferSettings })
    transferSettings = TransferSettings.create({});

    @field({ decoder: new ArrayDecoder(new EnumDecoder(PaymentMethod)) })
    paymentMethods: PaymentMethod[] = [];

    @field({ decoder: AdministrationFeeSettings })
    administrationFee = AdministrationFeeSettings.create({});

    @field({
        decoder: new MapDecoder(new EnumDecoder(PaymentMethod), PaymentMethodSettings),
        version: 340,
    })
    paymentMethodSettings: Map<PaymentMethod, PaymentMethodSettings> = new Map();

    @field({ decoder: BooleanDecoder, version: 398, defaultValue: () => false })
    enableMandates: boolean;

    /**
     * Whether buyers can buy credits and request a pro forma invoice for their purchase order. Credits that were
     * bought and pro forma invoices that were requested before turning this off can still be used.
     *
     * Only used to pay Stamhoofd for now. See CreditService.isEnabled in the API.
     */
    @field({ decoder: BooleanDecoder, defaultValue: () => false, ...NextVersion })
    enableCredits: boolean;

    getAvailablePaymentMethods(data: {
        amount: number;
        customer: PaymentCustomer | null;
        forMandate?: boolean;
    }) {
        return this.paymentMethods.filter((method) => {
            if (data.forMandate) {
                if (!this.enableMandates) {
                    return false;
                }

                if (!PaymentMethodHelper.canCreateMandate(method)) {
                    return false;
                }
            }

            const settings = this.paymentMethodSettings.get(method);
            if (!settings) {
                // No special settings, always available
                return true;
            }

            if (data.amount < settings.minimumAmount) {
                return false;
            }

            if (settings.companiesOnly && (!data.customer || !data.customer.company)) {
                return false;
            }

            return true;
        });
    }
}
