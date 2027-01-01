import type { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';
import type { PickedIcon } from '@stamhoofd/ui/inputs/PickedIcon.ts';

/** A saved icon in the format of STIconPicker and getPickedIconProps(). */
export function getPickedIcon(icon: CustomIcon | null): PickedIcon | null {
    if (icon?.image) {
        return { src: icon.image.getPathForSize(36, 36) };
    }
    if (icon?.svg) {
        return { svg: icon.svg };
    }
    return icon?.name ? { icon: icon.name } : null;
}
