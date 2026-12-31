import {
    ArrayDecoder,
    AutoEncoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import type { Webshop } from './Webshop.js';

/**
 * How many a customer already ordered of a product
 */
export class OrderedAmount extends AutoEncoder {
    @field({ decoder: StringDecoder })
    productId: string;

    @field({ decoder: IntegerDecoder })
    amount = 0;
}

export class OrderLimitSelection extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(StringDecoder) })
    productIds: string[] = [];

    /**
     * All products of these categories, also the ones that are added to them later
     */
    @field({ decoder: new ArrayDecoder(StringDecoder) })
    categoryIds: string[] = [];
}

/**
 * Maximum amount of a group of products (e.g. tickets) one person can order, all products of the group together. Orders of
 * the same signed in customer count together. Without a required login, customers are not recognised and the maximum
 * applies to every order.
 */
export class OrderLimit extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: IntegerDecoder })
    maximum = 1;

    /**
     * Null = all products of the webshop
     */
    @field({ decoder: OrderLimitSelection, nullable: true })
    selection: OrderLimitSelection | null = null;

    includes(productId: string, webshop: Webshop) {
        if (this.selection === null) {
            return true;
        }
        const { productIds, categoryIds } = this.selection;
        return (
            productIds.includes(productId) ||
            webshop.categories.some(
                (c) => categoryIds.includes(c.id) && c.productIds.includes(productId),
            )
        );
    }

    /**
     * The names of the selected categories and products. Without the ones customers can't see, unless includeHidden is set.
     */
    getNames(webshop: Webshop, { includeHidden = false } = {}): string[] {
        if (this.selection === null) {
            return [];
        }
        const { productIds, categoryIds } = this.selection;
        return [
            ...webshop.categories.filter(
                (c) =>
                    categoryIds.includes(c.id) &&
                    (includeHidden ||
                        webshop.products.some((p) => !p.hidden && c.productIds.includes(p.id))),
            ),
            ...webshop.products.filter(
                (p) => productIds.includes(p.id) && (includeHidden || !p.hidden),
            ),
        ]
            .map((o) => o.name)
            .filter((name) => !!name);
    }

    getDescription(webshop: Webshop, options: { includeHidden?: boolean } = {}): string {
        return Formatter.joinLastLimited(this.getNames(webshop, options), {
            separator: ', ',
            lastSeparator: ' ' + $t('%M1') + ' ',
            maxCount: 3,
        });
    }
}
