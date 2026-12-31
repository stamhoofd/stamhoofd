import {
    AutoEncoder,
    field,
    StringDecoder,
    ArrayDecoder,
    IntegerDecoder,
    BooleanDecoder,
    DateDecoder,
    EmailDecoder,
} from '@stamhoofd/common-encoding';
import { Discount } from './Discount.js';
import { v4 as uuidv4 } from 'uuid';

export class DiscountCode extends AutoEncoder {
    static readonly maxPerWebshop = 1000;

    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    code: string;

    @field({ decoder: StringDecoder, version: 241 })
    description = '';

    @field({ decoder: new ArrayDecoder(Discount) })
    discounts: Discount[] = [];

    /**
     * Hidden products that become visible, and can be ordered, by using this code
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), ...NextVersion })
    unlockedProductIds: string[] = [];

    @field({ decoder: IntegerDecoder })
    usageCount = 0;

    @field({ decoder: IntegerDecoder, nullable: true })
    maximumUsage: number | null = null;

    /**
     * When an order is correctly placed, we store the reserved amount in the stock here.
     * We need this to check the stock changes when an order is edited after placement.
     */
    @field({ decoder: BooleanDecoder })
    reserved = false;

    @field({ decoder: DateDecoder, version: 240 })
    createdAt: Date = new Date();

    @field({ decoder: DateDecoder, version: 240 })
    updatedAt: Date = new Date();

    /**
     * Without a discount, so there is nothing to show in a cart
     */
    get onlyUnlocks() {
        return this.discounts.length === 0 && this.unlockedProductIds.length > 0;
    }
}

/**
 * Dashboard only: the public DiscountCode is returned to shoppers who enter a code.
 */
export class PrivateDiscountCode extends DiscountCode {
    /**
     * Used to email the code to someone and to match rows on import. Not unique.
     *
     * In a webshop that requires customers to sign in, only the account with this email can use the code, and it is applied
     * automatically. In other webshops it is not checked against the email of the person placing the order.
     */
    @field({ decoder: EmailDecoder, nullable: true, version: 421 })
    email: string | null = null;
}
