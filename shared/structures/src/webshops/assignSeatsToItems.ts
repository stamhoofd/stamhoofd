import type { CartReservedSeat } from '../SeatingPlan.js';
import type { CartItem } from './CartItem.js';

/**
 * Gives every item one seat, in the selected order. When only a part of the items pays the extra costs of a seat,
 * those get the most expensive seats: otherwise the total would depend on the order in which the seats were selected.
 */
export function assignSeatsToItems(items: CartItem[], seats: CartReservedSeat[]) {
    const paying = items.filter((item) => !item.productPrice.includesExtraCosts);
    const included = items.filter((item) => item.productPrice.includesExtraCosts);
    const isMixed = paying.length > 0 && included.length > 0;
    const sortedSeats = isMixed ? [...seats].sort((a, b) => b.price - a.price) : seats;

    for (const [index, item] of [...paying, ...included].entries()) {
        item.seats = [sortedSeats[index]];
    }
}
