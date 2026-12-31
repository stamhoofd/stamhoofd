import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import type { ReservedSeat, SeatingPlan } from '@stamhoofd/structures';
import { SeatMarkings } from '@stamhoofd/structures';

import { seatMarkingIcons } from '../views/masterplan/masterplanIcons.ts';

/**
 * Asks for a confirmation when someone chooses a place for a wheelchair or a seat for limited mobility, with the policy of the
 * hall. Only once for each of them: not again for the next seats, or when the order already had one. Applies the seats immediately
 * when there is nothing to confirm, because a later change could be overwritten otherwise. Only for halls with a masterplan.
 */
export function useConfirmAccessibleSeats(getSeatingPlan: () => SeatingPlan | undefined) {
    const confirmed = new Set<SeatMarkings>();

    return (current: ReservedSeat[], next: ReservedSeat[], apply: () => void) => {
        const seatingPlan = getSeatingPlan();
        const getMarkings = (seats: ReservedSeat[]) => new Set(seats.map(s => seatingPlan?.getAccessibility(s)));
        const before = getMarkings(current);
        const marking = [...getMarkings(next)].find(m => m && !before.has(m) && !confirmed.has(m));
        if (!seatingPlan?.masterplan || !marking) {
            apply();
            return;
        }
        CenteredMessage.confirm({
            title: {
                [SeatMarkings.DisabledPerson]: $t('%adJ'),
                [SeatMarkings.LimitedMobility]: $t('%afc'),
            }[marking],
            icon: seatMarkingIcons[marking],
            description: getAccessibilityPolicy(seatingPlan, marking).toString().trim() || getDefaultAccessibilityPolicy(marking),
            confirmText: $t('%acI'),
            destructive: false,
        }).then((accepted) => {
            if (accepted) {
                confirmed.add(marking);
                apply();
            }
        }).catch(console.error);
    };
}

export function getAccessibilityPolicy(seatingPlan: SeatingPlan, marking: SeatMarkings) {
    return marking === SeatMarkings.DisabledPerson ? seatingPlan.wheelchairPolicy : seatingPlan.limitedMobilityPolicy;
}

/** Without an own text for the hall */
export function getDefaultAccessibilityPolicy(marking: SeatMarkings) {
    return {
        [SeatMarkings.DisabledPerson]: $t('%ahD'),
        [SeatMarkings.LimitedMobility]: $t('%aes'),
    }[marking];
}
