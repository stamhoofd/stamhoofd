import type { BaseOrganization, Group } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { ColorHelper } from '../ColorHelper.ts';

/**
 * The letters and color an STThumbnail shows for a resource without an image (initials and color props).
 */
export type ThumbnailInitials = {
    letters: string;
    /** Hex color, or null for the primary color. */
    color: string | null;
};

/**
 * Like GroupAvatar: the first letters of two words of the name, and a hue from the id. Null when the name has no letters.
 * @param name The name as it is shown, when it differs from the name of the group, such as a waiting list without “Wachtlijst”.
 */
export function getGroupInitials(group: Group, name?: string): ThumbnailInitials | null {
    return withLetters(name === undefined ? group.settings.getShortCode(2) : Formatter.firstLetters(name, 2), ColorHelper.getColorForId(group.id));
}

/** Same letters and color as OrganizationAvatar: the first letters of three words of the name, and the color of the organization. Null when the name has no letters. */
export function getOrganizationInitials(organization: BaseOrganization): ThumbnailInitials | null {
    return withLetters(Formatter.firstLetters(organization.name, 3), organization.meta.color);
}

// A name with only emoji or punctuation has no letters: then an icon can show instead
function withLetters(letters: string, color: string | null): ThumbnailInitials | null {
    return letters ? { letters, color } : null;
}
