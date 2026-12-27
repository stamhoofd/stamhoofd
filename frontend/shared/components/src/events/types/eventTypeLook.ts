import type { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';
import type { PickedIcon } from '@stamhoofd/ui/inputs/PickedIcon.ts';
import { getPickedIcon } from '../../icons/getPickedIcon';

/** Neutral, as long as nobody chose an icon and color */
export const defaultEventTypeLook: { icon: PickedIcon; color: string } = { icon: { icon: 'calendar' }, color: '#6b6b6b' };

export function getEventTypeLook({ icon, color }: { icon: CustomIcon | null; color: string | null }) {
    return {
        icon: getPickedIcon(icon) ?? defaultEventTypeLook.icon,
        color: color ?? defaultEventTypeLook.color,
    };
}
