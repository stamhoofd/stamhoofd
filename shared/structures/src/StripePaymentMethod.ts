import { Country } from '@stamhoofd/types/Country';
import { PaymentMethod } from './PaymentMethod.js';

/**
 * The payment methods that an organization can turn on or off for a Stripe account.
 */
export class StripePaymentMethodHelper {
    /** The name of each method in the capabilities of a Stripe account. */
    static readonly capabilities = new Map<PaymentMethod, string>([
        [PaymentMethod.Bancontact, 'bancontact_payments'],
        [PaymentMethod.CreditCard, 'card_payments'],
        [PaymentMethod.iDEAL, 'ideal_payments'],
    ]);

    static get methods() {
        return [...this.capabilities.keys()];
    }

    /**
     * Stripe requires card payments for every account that receives payments via us.
     */
    static isRequired(method: PaymentMethod) {
        return method === PaymentMethod.CreditCard;
    }

    /**
     * The methods that are on for a new account. For iDEAL, Stripe asks the representative for an identity document and a
     * selfie, which is only worth it for organizations with Dutch customers.
     */
    static getDefaults(country: Country): PaymentMethod[] {
        return this.methods.filter(
            (method) => method !== PaymentMethod.iDEAL || country === Country.Netherlands,
        );
    }
}
