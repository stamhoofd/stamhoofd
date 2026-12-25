import { ResolutionFit, ResolutionRequest } from '../files/ResolutionRequest.js';
import type { Organization } from '../Organization.js';
import type { Platform } from '../Platform.js';

/**
 * Hides the profile pictures of members and accounts while they are being built: the platform turns it on for
 * itself, or an organization turns it on for its own dashboard.
 */
export const profilePictureFeatureFlag = 'profile-pictures';

export function hasProfilePictureFeature({
    platform,
    organization,
}: {
    platform: Pick<Platform, 'config'>;
    organization?: { privateMeta?: Organization['privateMeta'] } | null;
}): boolean {
    return (
        platform.config.featureFlags.includes(profilePictureFeatureFlag) ||
        (organization?.privateMeta?.featureFlags.includes(profilePictureFeatureFlag) ?? false)
    );
}

/**
 * Width and height of a profile picture: sharp in the largest circle that shows it (120 px) on a high density screen.
 * There is only one size, because the API has to sign every size of every member in a list. The API refuses larger ones.
 */
export const profilePictureSize = 240;

export function getProfilePictureResolutions(): ResolutionRequest[] {
    return [
        ResolutionRequest.create({
            width: profilePictureSize,
            height: profilePictureSize,
            fit: ResolutionFit.Cover,
        }),
    ];
}
