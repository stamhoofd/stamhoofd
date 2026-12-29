import limitedMobility from '@stamhoofd/assets/images/icons/limited-mobility.svg?raw';
import wheelchair from '@stamhoofd/assets/images/icons/wheelchair.svg?raw';
import { SeatMarkings } from '@stamhoofd/structures';

/** An icon that can be drawn on a seat, in a square of 24 by 24 */
type MasterplanIcon = { path: string; fillRule: 'nonzero' | 'evenodd' };

/** The shapes of an icon of the Stamhoofd icon set, because the icon font can not be drawn on a canvas */
function readIcon(svg: string): MasterplanIcon {
    return {
        path: [...svg.matchAll(/ d="([^"]+)"/g)].map(m => m[1]).join(''),
        fillRule: svg.includes('fill-rule="evenodd"') ? 'evenodd' : 'nonzero',
    };
}

/** How an accessible seat looks and what it is called on a plan */
export const seatMarkingIcons: Record<SeatMarkings, string> = {
    [SeatMarkings.DisabledPerson]: 'wheelchair',
    [SeatMarkings.LimitedMobility]: 'limited-mobility',
};

export const seatMarkingDrawings: Record<SeatMarkings, MasterplanIcon> = {
    [SeatMarkings.DisabledPerson]: readIcon(wheelchair),
    [SeatMarkings.LimitedMobility]: readIcon(limitedMobility),
};

export function getSeatMarkingName(marking: SeatMarkings): string {
    return {
        [SeatMarkings.DisabledPerson]: $t('Rolstoelplaats'),
        [SeatMarkings.LimitedMobility]: $t('Plaats voor beperkte mobiliteit'),
    }[marking];
}
