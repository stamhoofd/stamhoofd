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
import { getVATExcemptReasonName, VATExcemptReason } from '../BalanceItem.js';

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
 * The VAT that was paid when credits were bought. Credits can pay amounts with another VAT: the invoice of what they pay
 * then corrects it, see CreditUsage.
 *
 * - 21%: single-purpose voucher.
 * - Without VAT because of VATExcempt, e.g. reverse charged VAT. For a multi-purpose voucher the VAT rate wasn't known
 *   yet: the purchase only has a receipt, and the VAT is due when the credits are used.
 */
export type CreditVAT = {
    /** Zero when VATExcempt is set */
    VATPercentage: number;
    VATExcempt: VATExcemptReason | null;
};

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
    validAt: Date = new Date();
}

/**
 * The part of a payment with credits that was paid with the credits of one purchase. Becomes a line on the invoice of
 * that payment, with the VAT of the purchase.
 */
export class CreditUsage extends AutoEncoder {
    /**
     * The purchase of these credits
     */
    @field({ decoder: StringDecoder })
    balanceItemId: string;

    /**
     * Negative when the credits were given back
     */
    @field({ decoder: IntegerDecoder })
    amount: number;

    /**
     * See CreditVAT
     */
    @field({ decoder: IntegerDecoder })
    VATPercentage: number;

    @field({ decoder: new EnumDecoder(VATExcemptReason), nullable: true })
    VATExcempt: VATExcemptReason | null = null;

    /**
     * Number of the invoice (or receipt) of the purchase. Null when it isn't invoiced yet.
     */
    @field({ decoder: StringDecoder, nullable: true })
    invoiceNumber: string | null = null;

    @field({ decoder: DateDecoder, nullable: true })
    invoicedAt: Date | null = null;

    get description() {
        const purchase = this.getPurchaseDescription();
        if (!this.invoiceNumber || !this.invoicedAt) {
            return purchase;
        }
        return $t('{purchase}, zie {number} van {date}', {
            purchase,
            number: this.invoiceNumber,
            date: Formatter.date(this.invoicedAt, true),
        });
    }

    private getPurchaseDescription() {
        if (this.VATExcempt === VATExcemptReason.MultiPurposeVoucher) {
            return getVATExcemptReasonName(this.VATExcempt);
        }
        if (this.VATExcempt) {
            return $t('Aangekocht met verlegde btw');
        }
        return $t('Aangekocht met {percentage} btw', {
            percentage: Formatter.percentage(this.VATPercentage * 100),
        });
    }
}

/**
 * The credits an organization has at another organization
 */
export class CreditBalance extends AutoEncoder {
    @field({ decoder: IntegerDecoder })
    balance = 0;

    /**
     * Requested, but not paid yet
     */
    @field({ decoder: IntegerDecoder })
    pendingBalance = 0;

    /**
     * Most recent first
     */
    @field({ decoder: new ArrayDecoder(CreditMutation) })
    mutations: CreditMutation[] = [];
}
