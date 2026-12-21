import type { IconVariant } from './IconVariant.ts';

/** One icon in the corner of an STThumbnail, with its color. Gray is the light gray of a pending status. */
export type ThumbnailBadge = { icon: string; variant?: IconVariant | 'gray' };
