import {
    AutoEncoder,
    DateDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

import { BalanceItem, BalanceItemType } from '../BalanceItem.js';
import { PaymentGeneral } from '../members/PaymentGeneral.js';

/**
 * Whether a balance item adds up fees that were charged on separate payments.
 */
export function isFeeBalanceItemType(type: BalanceItemType): boolean {
    return type === BalanceItemType.ServiceFee || type === BalanceItemType.TransferFee;
}

/**
 * The fee that was charged on one payment.
 */
export class BalanceItemFee extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    /**
     * Includes VAT when the VAT is included in the balance item.
     */
    @field({ decoder: IntegerDecoder })
    amount = 0;

    @field({ decoder: DateDecoder })
    occurredAt: Date;

    /**
     * Null when the payment is unknown or no longer exists.
     */
    @field({ decoder: PaymentGeneral, nullable: true })
    payment: PaymentGeneral | null = null;
}

/**
 * A balance item with service or transaction fees, and what the fees we can link to it add up to.
 */
export class BalanceItemFees extends AutoEncoder {
    @field({ decoder: BalanceItem })
    balanceItem: BalanceItem;

    /**
     * Sum of all the fees. Differs from `chargedAmount` when we can't tell exactly which payments belong
     * to this balance item, e.g. because the same day was charged in two balance items.
     */
    @field({ decoder: IntegerDecoder })
    amount = 0;

    @field({ decoder: IntegerDecoder })
    count = 0;

    /**
     * What was charged, with or without VAT just like `amount`. Ignores the status, because fees that
     * were deducted from a payout are hidden balance items.
     */
    get chargedAmount(): number {
        return this.balanceItem.unitPrice * this.balanceItem.quantity;
    }
}
