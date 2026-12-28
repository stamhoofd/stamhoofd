import type { Organization } from '../Organization.js';
import type { Platform } from '../Platform.js';
import { UmbrellaOrganization } from '../UmbrellaOrganization.js';

/**
 * Hides the judicial record feature while it is being built. In platform mode only the platform turns it on:
 * its reviewers review the extracts of all organizations. In organization mode only the organization turns it
 * on, for itself.
 */
export const judicialRecordFeatureFlag = 'judicial-record';

/**
 * These umbrella organizations check the extracts of their groups themselves, outside of Stamhoofd. An extra
 * request from the group itself would only confuse its members.
 */
const umbrellasWithOwnReview: UmbrellaOrganization[] = [
    UmbrellaOrganization.KSA,
    UmbrellaOrganization.FOS,
    UmbrellaOrganization.ScoutsEnGidsenVlaanderen,
];

/**
 * Whether the organization can use the feature at all. When it cannot, it should not even see that it exists.
 */
export function canUseJudicialRecordFeature(organization: {
    meta: { umbrellaOrganization: UmbrellaOrganization | null };
}): boolean {
    const umbrella = organization.meta.umbrellaOrganization;
    return (
        STAMHOOFD.userMode === 'platform' ||
        umbrella === null ||
        !umbrellasWithOwnReview.includes(umbrella)
    );
}

export function hasJudicialRecordFeature({
    platform,
    organization,
}: {
    platform: Platform;
    organization?: Organization | null;
}): boolean {
    if (organization && !canUseJudicialRecordFeature(organization)) {
        return false;
    }

    if (STAMHOOFD.userMode === 'platform') {
        return platform.config.featureFlags.includes(judicialRecordFeatureFlag);
    }

    return organization?.privateMeta?.featureFlags.includes(judicialRecordFeatureFlag) ?? false;
}
