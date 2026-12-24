import { AccessRight } from '@stamhoofd/types/AccessRight';
import { hasJudicialRecordFeature } from '../helpers/judicialRecordFeature.js';
import type { Organization } from '../Organization.js';
import type { Platform } from '../Platform.js';
import type { UserPermissions } from '../UserPermissions.js';

/**
 * Formatted as '<subject>.<event>'. The payload of a notification depends on its type.
 */
export enum NotificationType {
    RegistrationCreated = 'registration.created',
    JudicialRecordReviewRequested = 'judicialRecord.reviewRequested',
}

/**
 * Who can receive a notification type. Users only see preferences for the types they can receive.
 */
export enum NotificationAudience {
    Users = 'users',
    OrganizationAdmins = 'organizationAdmins',
    PlatformAdmins = 'platformAdmins',
    JudicialRecordReviewers = 'judicialRecordReviewers',
}

export class NotificationTypeHelper {
    static getName(type: NotificationType): string {
        switch (type) {
            case NotificationType.RegistrationCreated:
                return $t('%Zqp');
            case NotificationType.JudicialRecordReviewRequested:
                return $t('Strafregister na te kijken');
        }
    }

    static getAudience(type: NotificationType): NotificationAudience {
        switch (type) {
            case NotificationType.RegistrationCreated:
                return NotificationAudience.OrganizationAdmins;
            case NotificationType.JudicialRecordReviewRequested:
                return NotificationAudience.JudicialRecordReviewers;
        }
    }

    static isKnown(type: string): type is NotificationType {
        return Object.values(NotificationType).includes(type as NotificationType);
    }

    /**
     * @param organization The organization in scope, if any
     */
    static isRelevantFor(
        type: NotificationType,
        user: { email: string; permissions: UserPermissions | null },
        platform: Platform,
        organization: Organization | null = null,
    ): boolean {
        const permissions = user.permissions;

        switch (this.getAudience(type)) {
            case NotificationAudience.Users:
                return true;
            case NotificationAudience.OrganizationAdmins:
                // Only administrators with permissions in an organization receive these notifications
                return !!permissions && permissions.organizationPermissions.size > 0;
            case NotificationAudience.PlatformAdmins:
                return !!permissions?.forPlatform(platform, user.email)?.hasFullAccess();
            case NotificationAudience.JudicialRecordReviewers: {
                if (!permissions || !hasJudicialRecordFeature({ platform, organization })) {
                    return false;
                }
                // Same split as AdminPermissionChecker.canReviewJudicialRecord: in platform mode only a right of the platform itself counts
                const loadedPermissions =
                    STAMHOOFD.userMode === 'platform'
                        ? permissions.forPlatform(platform, user.email)
                        : organization &&
                          permissions.forOrganization(organization, platform, user.email);
                return !!loadedPermissions?.hasAccessRight(AccessRight.MemberReviewJudicialRecord);
            }
        }
    }

    static getRelevantTypes(
        user: { email: string; permissions: UserPermissions | null },
        platform: Platform,
        organization: Organization | null = null,
    ): NotificationType[] {
        return Object.values(NotificationType).filter((type) =>
            this.isRelevantFor(type, user, platform, organization),
        );
    }
}
