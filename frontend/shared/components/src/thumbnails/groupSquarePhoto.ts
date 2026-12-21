import type { Group, Image, Platform } from '@stamhoofd/structures';

/**
 * The square image of a group in avatars and thumbnails: its own square photo, else the square photo of its default age group.
 */
export function getGroupSquarePhoto(group: Group, platform: Platform): Image | null {
    if (group.settings.squarePhoto) {
        return group.settings.squarePhoto;
    }
    if (!group.defaultAgeGroupId) {
        return null;
    }
    return platform.config.defaultAgeGroups.find(defaultAgeGroup => defaultAgeGroup.id === group.defaultAgeGroupId)?.squarePhoto ?? null;
}

/**
 * The image of a group in icons that also accept a cover photo: {@link getGroupSquarePhoto}, else its cover photo.
 */
export function getGroupIconImage(group: Group, platform: Platform): Image | null {
    return getGroupSquarePhoto(group, platform) ?? group.settings.coverPhoto;
}
