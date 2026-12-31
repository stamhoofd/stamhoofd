import { ArrayDecoder, AutoEncoder, field } from '@stamhoofd/common-encoding';

import { DiscountCode } from './DiscountCode.js';
import { OrderedAmount } from './OrderLimit.js';

/**
 * What a webshop knows about the customer that is ordering
 */
export class WebshopCustomer extends AutoEncoder {
    /**
     * What they already ordered, if that counts towards an order limit
     */
    @field({ decoder: new ArrayDecoder(OrderedAmount) })
    orderedAmounts: OrderedAmount[] = [];

    /**
     * The discount codes they can use: the ones they entered, and the ones that are reserved for them
     */
    @field({ decoder: new ArrayDecoder(DiscountCode) })
    discountCodes: DiscountCode[] = [];
}
