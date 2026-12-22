import type { Checkout, WebshopTimeSlot } from '@stamhoofd/structures';

/**
 * Whether Checkout.validateTimeSlot refuses this time slot as full for this checkout.
 * A time slot without remaining persons stays available for a cart without persons.
 */
export function isTimeSlotFull(timeSlot: WebshopTimeSlot, checkout: Checkout): boolean {
    if (!checkout.reservedOrder && timeSlot.remainingOrders === 0) {
        return true;
    }
    return timeSlot.remainingPersons === 0 && checkout.cart.persons - checkout.reservedPersons > 0;
}
