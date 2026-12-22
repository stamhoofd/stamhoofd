import { Member, Organization, Platform, User } from '@stamhoofd/models';
import { NotificationType } from '@stamhoofd/structures/notifications/NotificationType.js';
import { AdminPermissionChecker } from '../../helpers/AdminPermissionChecker.js';
import { NotificationService } from '../NotificationService.js';

export class JudicialRecordNotificationService {
    /**
     * Tells the reviewers that an extract is waiting for them, in one notification per day however many are delivered.
     *
     * The notification only holds a count: it outlives the review and the rights of its recipients, so it should not
     * keep whose extract could not be approved automatically.
     */
    static async notifyReviewRequested(memberId: string): Promise<void> {
        const member = await Member.getWithRegistrations(memberId);
        if (!member) {
            return;
        }

        // In platform mode a member is in no organization, and only the platform reviews
        const organization = member.organizationId
            ? await Organization.getByID(member.organizationId)
            : undefined;
        const admins = organization
            ? await User.getAdmins(organization.id)
            : await User.getPlatformAdmins();
        const platform = await Platform.getSharedPrivateStruct();

        // Whoever delivers their own extract, or that of their family, already knows about it
        const memberUserIds = new Set(member.users.map((u) => u.id));
        const reviewers: User[] = [];

        for (const admin of admins) {
            if (memberUserIds.has(admin.id)) {
                continue;
            }
            const checker = new AdminPermissionChecker(admin, platform, organization);
            // The scope check needs no queries, so it goes first
            if (
                checker.hasJudicialRecordReviewScopeAccess() &&
                (await checker.canReviewJudicialRecord(member))
            ) {
                reviewers.push(admin);
            }
        }

        await NotificationService.send({
            type: NotificationType.JudicialRecordReviewRequested,
            payload: {},
            organizationId: organization?.id ?? null,
            group: { key: 'review' },
            to: { users: reviewers },
        });
    }
}
