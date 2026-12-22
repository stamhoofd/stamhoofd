import type { WebshopTimeSlot } from '@stamhoofd/structures';

/**
 * Text for the tag that shows how many persons or orders a time slot still accepts.
 * Null when the time slot has no limit.
 */
export function timeSlotStockText(timeSlot: WebshopTimeSlot): string | null {
    const count = timeSlot.listedRemainingStock;
    if (count === null) {
        return null;
    }

    if (timeSlot.remainingPersons !== null) {
        if (count === 1) {
            return $t('Nog 1 persoon');
        }
        return $t('%T9', { persons: count.toString() });
    }

    if (count === 1) {
        return $t('Nog 1 plaats');
    }
    return $t('%1d9', { count: count.toString() });
}
