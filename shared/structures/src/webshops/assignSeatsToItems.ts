import type { CartReservedSeat } from '../SeatingPlan.js';
import type { CartItem } from './CartItem.js';

/**
 * Gives every item one seat, in the selected order. When some items pay less of the extra costs of a seat than others,
 * the items that pay the most get the most expensive seats: otherwise the total would depend on the order in which the
 * seats were selected.
 */
export function assignSeatsToItems(items: CartItem[], seats: CartReservedSeat[]) {
    const getSeatCost = (item: CartItem) => item.getExtraCost(100_00_00);
    const isMixed = items.some((item) => getSeatCost(item) !== getSeatCost(items[0]));
    const sortedItems = isMixed
        ? [...items].sort((a, b) => getSeatCost(b) - getSeatCost(a))
        : items;
    const sortedSeats = isMixed ? [...seats].sort((a, b) => b.price - a.price) : seats;

    for (const [index, item] of sortedItems.entries()) {
        item.seats = [sortedSeats[index]];
    }
}
