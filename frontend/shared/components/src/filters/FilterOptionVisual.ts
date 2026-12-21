import type { Image } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant.ts';
import type { ThumbnailInitials } from '../thumbnails/thumbnailInitials';

/**
 * Shown before the name of a filter value: a small image, else initials on a colored square, else an icon with an optional color.
 * Without any of them, only the name is shown.
 */
export type FilterOptionVisual = {
    icon?: string;
    color?: IconVariant;
    image?: Image | null;
    /** URL of a bundled image, such as the logo of a payment method. Takes precedence over image. */
    src?: string;
    /** For a group, organization or member without an image. */
    initials?: ThumbnailInitials | null;
    /** The image is too small to read before the name, such as the cover photo of an activity: the menu of a relation filter shows it large on the right of the row instead. A pill still shows it small. */
    largeImage?: boolean;
};
