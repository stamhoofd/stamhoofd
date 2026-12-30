import type { User } from '@stamhoofd/models';
import { Order, Webshop } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { OrderStatus } from '@stamhoofd/structures';
import { OrderedAmount } from '@stamhoofd/structures/webshops/OrderLimit.js';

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
}
