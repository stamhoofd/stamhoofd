import {
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { Formatter } from '@stamhoofd/utility';

/**
 * Credits are an amount including VAT, stored like every other price (1 euro = 1_0000)
 */
export const MINIMUM_CREDITS_PURCHASE = 200_0000;

/**
 * Credits needed to activate a package without a saved payment method, because they pay its future fees
 */
export const MINIMUM_CREDITS_FOR_PACKAGE = 50_0000;

/**
 * Feature flag for paying with credits and purchase orders
 */
export const CREDITS_FEATURE_FLAG = 'credits';

/**
 * What credits can pay. All credits have VAT when they are bought, so they only pay amounts with the same VAT. What
 * they pay is not invoiced again.
 *
 * Other credits, such as credits that are invoiced when they are used, need their own type. See CreditTypeService.
 */
export enum CreditType {
    /** Bought with 21% VAT */
    VAT21 = 'VAT21',

    /** Bought with reverse charged VAT */
    VATReversed = 'VATReversed',
}

/**
 * What the buyer mentions on the pro forma invoice and the invoice. Doesn't limit where the credits can be used.
 */
export enum CreditPurpose {
    Tickets = 'Tickets',
    Webshops = 'Webshops',
    Members = 'Members',
}

export class CreditPurposeHelper {
    static getName(purpose: CreditPurpose) {
        switch (purpose) {
            case CreditPurpose.Tickets:
                return $t('Ticketverkoop');
            case CreditPurpose.Webshops:
                return $t('%1Pd');
            case CreditPurpose.Members:
                return $t('%Om');
        }
    }

    private static getNameInSentence(purpose: CreditPurpose) {
        switch (purpose) {
            case CreditPurpose.Tickets:
                return $t('ticketverkoop');
            case CreditPurpose.Webshops:
                return $t('webshops');
            case CreditPurpose.Members:
                return $t('ledenadministratie');
        }
    }

    /** Description of a purchase, always in the same order */
    static getDescription(purposes: CreditPurpose[]) {
        const names = Object.values(CreditPurpose)
            .filter((purpose) => purposes.includes(purpose))
            .map((purpose) => this.getNameInSentence(purpose));
        if (names.length === 0) {
            return $t('Vooraf betaald tegoed');
        }
        return $t('Vooraf betaald tegoed voor {purposes}', {
            purposes: Formatter.joinLast(names, ', ', ' ' + $t('%M1') + ' '),
        });
    }
}

export enum CreditMutationType {
    /**
     * Credits that were bought. Negative when the payment was refunded or charged back.
     */
    Purchase = 'Purchase',

    /**
     * Credits that paid for something. Positive when that payment failed or was refunded.
     */
    Usage = 'Usage',
}

export class CreditMutation extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: new EnumDecoder(CreditMutationType) })
    type: CreditMutationType;

    /**
     * Price of the added (positive) or used (negative) credits
     */
    @field({ decoder: IntegerDecoder })
    amount: number;

    @field({ decoder: StringDecoder })
    description = '';

    @field({ decoder: DateDecoder })
    createdAt: Date = new Date();
}

/**
 * The credits an organization has at another organization
 */
export class CreditBalance extends AutoEncoder {
    @field({ decoder: IntegerDecoder })
    balance = 0;

    /**
     * Credits that can't pay new charges, because the VAT of the organization changed after buying them
     */
    @field({ decoder: IntegerDecoder })
    blockedBalance = 0;

    /**
     * Most recent first
     */
    @field({ decoder: new ArrayDecoder(CreditMutation) })
    mutations: CreditMutation[] = [];
}
