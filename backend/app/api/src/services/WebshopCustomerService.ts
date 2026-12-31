import type { User } from '@stamhoofd/models';
import { Order, Webshop, WebshopDiscountCode } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import type { OrderData, Webshop as WebshopStruct } from '@stamhoofd/structures';
import { OrderStatus, WebshopAuthType } from '@stamhoofd/structures';
import { OrderedAmount } from '@stamhoofd/structures/webshops/OrderLimit.js';

function isSameEmail(a: string, b: string) {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export class WebshopCustomerService {
    /**
     * How many this customer already ordered of every product, for the order limits of a webshop. Includes orders that still
     * wait for their payment, like the stock does. Empty for a webshop without order limits.
     *
     * Runs while other customers wait for their order: the database adds up the amounts, so the orders with all their
     * details don't have to be loaded and decoded.
     */
    static async getOrderedAmounts(
        webshopId: string,
        user: User | null | undefined,
    ): Promise<OrderedAmount[]> {
        if (!user) {
            return [];
        }

        const [rows] = await Database.select(
            `SELECT items.productId AS productId, CAST(SUM(GREATEST(items.amount, 0)) AS SIGNED) AS amount
            FROM ${Order.table} orders,
            JSON_TABLE(orders.data, '$.value.cart.items[*]' COLUMNS (
                productId VARCHAR(36) PATH '$.product.id',
                amount INT PATH '$.amount' DEFAULT '1' ON EMPTY
            )) items
            WHERE EXISTS (SELECT 1 FROM ${Webshop.table} WHERE id = ? AND JSON_LENGTH(meta, '$.value.orderLimits') > 0)
                AND orders.userId = ? AND orders.webshopId = ? AND orders.status NOT IN (?)
            GROUP BY items.productId`,
            [webshopId, user.id, webshopId, [OrderStatus.Canceled, OrderStatus.Deleted]],
        );

        return rows.map((row) => {
            const { productId, amount } = Object.assign({}, ...Object.values(row)) as {
                productId: string;
                amount: number;
            };
            return OrderedAmount.create({ productId, amount: Number(amount) });
        });
    }

    /**
     * Whether this customer can use the code. Only a webshop that requires customers to sign in reserves a code for the
     * account with its email address: elsewhere anyone could fill in that address.
     */
    static canUseDiscountCode(
        webshop: Webshop,
        discountCode: WebshopDiscountCode,
        user: User | null | undefined,
    ) {
        if (!this.isReserved(webshop, discountCode)) {
            return true;
        }
        return !!user && !!discountCode.email && isSameEmail(discountCode.email, user.email);
    }

    static isReserved(webshop: Webshop, discountCode: WebshopDiscountCode) {
        return webshop.meta.authType === WebshopAuthType.Required && !!discountCode.email;
    }

    /**
     * Removes the codes that this order doesn't need, so they are not used up: codes that were applied automatically, and
     * codes that only unlock products. The cart doesn't show those, so the customer can't remove them.
     */
    static removeUnusedCodes(
        webshop: Webshop,
        webshopStruct: WebshopStruct,
        data: OrderData,
        reservedCodeIds: string[],
    ) {
        const orderedIds = new Set(data.cart.items.map((item) => item.product.id));
        const hiddenIds = webshop.products
            .filter((p) => p.hidden && orderedIds.has(p.id))
            .map((p) => p.id);

        for (const code of [...data.discountCodes]) {
            if (!reservedCodeIds.includes(code.id) && !code.onlyUnlocks) {
                continue;
            }

            const others = data.discountCodes.filter((c) => c.id !== code.id);
            const isNeeded = hiddenIds.some(
                (id) =>
                    code.unlockedProductIds.includes(id) &&
                    !others.some((c) => c.unlockedProductIds.includes(id)),
            );
            if (isNeeded) {
                continue;
            }

            const discountCodes = data.discountCodes;
            const price = data.totalPrice;
            data.discountCodes = others;
            data.update(webshopStruct);
            if (data.totalPrice !== price) {
                data.discountCodes = discountCodes;
                data.update(webshopStruct);
            }
        }
    }

    /**
     * The codes that are applied automatically, because they are reserved for this customer
     */
    static async getReservedDiscountCodes(webshop: Webshop, user: User | null | undefined) {
        if (webshop.meta.authType !== WebshopAuthType.Required || !user) {
            return [];
        }

        const discountCodes = await WebshopDiscountCode.where({
            webshopId: webshop.id,
            email: user.email,
        });

        // The database also matches an address with other accents
        return discountCodes
            .filter((c) => c.isActive && !!c.email && isSameEmail(c.email, user.email))
            .slice(0, 50);
    }
}
