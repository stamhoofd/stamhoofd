import { Order, Webshop } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import type { CartItem } from '@stamhoofd/structures';
import { AuditLogSource, Webshop as WebshopStruct } from '@stamhoofd/structures';

import { AuditLogService } from '../AuditLogService.js';
import { OrderService } from '../OrderService.js';
import { shouldReserveUitpasNumbers, UitpasService } from './UitpasService.js';

function getPaidTariffs(item: CartItem) {
    return item.uitpasNumbers.map((_, index) =>
        item.productPrice.reducesExtraCosts
            ? item.calculatedPrices[index].price
            : // Without an event, the price that is stored with the number isn't used
              item.productPrice.price,
    );
}

export class OrderUitpasService {
    /**
     * Uses the UiTPAS events that were linked to the products after the order was placed, and registers its UiTPAS numbers.
     *
     * When UiTPAS has another tariff, the total of the order and what is still open or should be refunded changes, like when
     * an administrator edits the order. That also applies the current discounts and administration fee of the webshop. With
     * the same tariff, the prices of the order don't change. Other changes to the products are ignored.
     *
     * @returns Whether there was something to register. Then it was already tried, but it can have failed.
     */
    static async linkEvents(webshopId: string, orderId: string): Promise<boolean> {
        return await QueueHandler.schedule({
            queue: 'webshop-stock',
            id: webshopId,
            handler: async () => {
                // Fetched in the queue, because they can change while we wait
                const webshop = await Webshop.getByID(webshopId);
                const order = await Order.getByID(orderId);
                if (!webshop || !order || !shouldReserveUitpasNumbers(order.status)) {
                    return false;
                }

                const data = order.data.clone();
                const items = data.cart.items.filter(
                    (item) => item.uitpasNumbers.length > 0 && !item.product.uitpasEvent,
                );
                const paidTariffs = new Map(items.map((item) => [item.id, getPaidTariffs(item)]));
                for (const item of items) {
                    item.product.uitpasEvent =
                        webshop.products.find((p) => p.id === item.product.id)?.uitpasEvent ?? null;
                }
                if (!items.some((item) => item.product.uitpasEvent)) {
                    return false;
                }

                // Different products can have the same event now
                data.cart.validateUitpasNumbers();

                data.cart = await UitpasService.validateCart(
                    order.organizationId,
                    webshop.id,
                    data.cart,
                    order.id,
                    { replaceOutdatedTariffs: true },
                );

                const didChangeTariff = items.some((item) =>
                    item.uitpasNumbers.some(
                        ({ price }, index) => price !== paidTariffs.get(item.id)![index],
                    ),
                );
                if (didChangeTariff) {
                    data.update(WebshopStruct.create(webshop));
                }

                const previousToPay = order.totalToPay;
                order.data = data;
                order.markUpdated();
                if (order.totalToPay !== previousToPay) {
                    await OrderService.updateBalanceItems(order, webshop);
                }
                await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
                    await order.setRelation(Order.webshop, webshop).updateTickets();
                });
                // Also registers the numbers
                await order.save();
                return true;
            },
        });
    }
}
