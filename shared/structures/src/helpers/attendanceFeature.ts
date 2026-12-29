import type { Organization } from '../Organization.js';
import type { Platform } from '../Platform.js';

/**
 * Hides attendance and the settings of event types while they are being built: the platform turns it on for itself, or
 * an organization turns it on for itself. Members can't read the flags of an organization, only `hasAttendance`.
 */
export const attendanceFeatureFlag = 'attendance';

export function hasAttendanceFeature({
    platform,
    organization,
}: {
    platform: Pick<Platform, 'config'>;
    organization?: {
        privateMeta?: Organization['privateMeta'];
        hasAttendance?: boolean;
    } | null;
}): boolean {
    return (
        platform.config.featureFlags.includes(attendanceFeatureFlag) ||
        !!organization?.hasAttendance ||
        (organization?.privateMeta?.featureFlags.includes(attendanceFeatureFlag) ?? false)
    );
}
