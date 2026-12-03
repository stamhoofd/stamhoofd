import type { MemberWithUsersAndRegistrations } from '@stamhoofd/models';
import { BalanceItem, MergedMember, Organization, Registration, User } from '@stamhoofd/models';
import { MemberUserSyncer } from '../helpers/MemberUserSyncer.js';
import { SetupStepUpdater } from '../helpers/SetupStepUpdater.js';
import { DeletionLogService } from './DeletionLogService.js';
import { FileDeletionService } from './FileDeletionService.js';
import { GroupService } from './GroupService.js';
import { RegistrationService } from './RegistrationService.js';

export class MemberDeletionService {
    /**
     * Deletes the members with everything that belongs to them, including their uploaded files.
     * Doesn't check permissions.
     */
    static async delete(members: MemberWithUsersAndRegistrations[]) {
        const updateGroups = new Set<string>();
        const updateSteps = new Set<string>();

        try {
            for (const member of members) {
                // member.registrations doesn't include registrations that only reserved a place
                const registrations = await Registration.select()
                    .where('memberId', member.id)
                    .fetch();

                // Members that were merged into this one are deleted together with it
                const mergedMembers = await MergedMember.select()
                    .where('mergedToId', member.id)
                    .fetch();

                // Files first: once the member is gone, we no longer know which files belonged to it.
                // If this fails, the member is kept and the deletion can be tried again.
                await FileDeletionService.deleteFiles(
                    FileDeletionService.findPrivateFiles([
                        member.details,
                        ...mergedMembers.map((merged) => merged.details),
                        ...registrations.map((registration) => registration.recordAnswers),
                    ]),
                );

                // Log before deleting: if a backup from before this deletion is restored, or if the steps below fail
                // halfway, the member is deleted again by the nightly replay.
                // Only log the member we are about to delete, so a failure never deletes the other members later.
                await DeletionLogService.add('member', member.id);

                await MemberUserSyncer.onDeleteMember(member);
                await User.deleteForDeletedMember(member.id);
                await BalanceItem.deleteForDeletedMember(member.id);

                for (const registration of registrations) {
                    await RegistrationService.deleteForDeletedMember(registration.id);
                    updateGroups.add(registration.groupId);
                    updateSteps.add(registration.organizationId);
                }

                await member.delete();
            }
        } finally {
            // Also when a member failed: the members before it are already deleted
            // Loop all groups and update occupancy if needed
            for (const groupId of updateGroups) {
                await GroupService.updateOccupancy(groupId);
            }

            const organizations = await Organization.getByIDs(...Array.from(updateSteps));

            for (const organization of organizations) {
                SetupStepUpdater.updateForOrganization(organization).catch(console.error);
            }
        }
    }
}
