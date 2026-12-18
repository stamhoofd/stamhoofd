import type { Image } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant.ts';

/**
 * Shown before the name of a filter value: an icon with an optional color, or a small image.
 * Without an icon or image, only the name is shown.
 */
export type FilterOptionVisual = {
    icon?: string;
    color?: IconVariant;
    image?: Image | null;
};
