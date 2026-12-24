import type { Organization } from '../Organization.js';
import type { Platform } from '../Platform.js';

/**
 * Hides the judicial record feature while it is being built. In platform mode only the platform turns it on:
 * its reviewers review the extracts of all organizations. In organization mode an organization can also turn
 * it on for itself.
 */
export const judicialRecordFeatureFlag = 'judicial-record';

export function hasJudicialRecordFeature({
    platform,
    organization,
}: {
    platform: Platform;
    organization?: Organization | null;
}): boolean {
    if (platform.config.featureFlags.includes(judicialRecordFeatureFlag)) {
        return true;
    }

    if (STAMHOOFD.userMode === 'platform') {
        return false;
    }

    return organization?.privateMeta?.featureFlags.includes(judicialRecordFeatureFlag) ?? false;
}
