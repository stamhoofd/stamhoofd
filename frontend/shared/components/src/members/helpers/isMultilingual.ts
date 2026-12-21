import type { Organization, Platform } from '@stamhoofd/structures';

/**
 * Whether members can choose a language: an organization without a fixed language, or a platform without one outside an organization.
 */
export function isMultilingual(organization: Organization | null, platform: Platform): boolean {
    return organization ? organization.language === null : platform.language === null;
}
