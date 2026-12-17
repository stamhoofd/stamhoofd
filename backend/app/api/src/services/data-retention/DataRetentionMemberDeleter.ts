import { logs } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { AuditLog, Document, Member, Organization, Registration } from '@stamhoofd/models';

import { SetupStepUpdater } from '../../helpers/SetupStepUpdater.js';
import { AuditLogService } from '../AuditLogService.js';
import type { DeletionLogBatch } from '../DeletionLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { GroupService } from '../GroupService.js';
import { RegistrationService } from '../RegistrationService.js';
import { DataRetentionMemberAnonymizer } from './DataRetentionMemberAnonymizer.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Deletes a member that never had a registration, 6 months after it was created. Only when it has no platform
 * membership or document: with a document it is anonymized, with a membership the term of members applies.
 * Registrations that were never completed go with it.
 *
 * Balance items stay: they follow the term of payments. They keep what they were for, but lose the name of the member
 * and their memberId. Unlike MemberDeletionService, this never cancels or deletes open balance items.
 */
export class DataRetentionMemberDeleter {
    static async delete(memberId: string, { log }: { log?: DeletionLogBatch } = {}): Promise<void> {
        const member = await Member.getByID(memberId);
        if (!member) {
            return;
        }

        // Logged first: a restored backup, or a failure halfway, deletes the member again the next night
        await DeletionLogService.addToBatch(
            [{ type: 'retention-deleted-member', id: member.id }],
            log,
        );

        // Clears the personal data in the rows that stay: balance items, email recipients, notifications and the logs about balance items
        await DataRetentionMemberAnonymizer.anonymize(member.id, { beforeDelete: true });

        const registrations = await Registration.select().where('memberId', member.id).fetch();
        const updateGroups = new Set(registrations.map((registration) => registration.groupId));
        const updateOrganizations = new Set(
            registrations.map((registration) => registration.organizationId),
        );

        try {
            await AuditLogService.disable(async () => {
                for (const document of await Document.select()
                    .where('memberId', member.id)
                    .fetch()) {
                    await document.delete();
                }

                for (const registration of registrations) {
                    // Frees the stock that the registration reserved
                    await RegistrationService.deleteForDeletedMember(registration.id);
                }

                await AuditLog.delete().where('objectId', member.id);

                // Memberships, responsibilities and invitations are deleted by the database. Balance items and accounts lose their memberId.
                await member.delete();
            });
        } finally {
            for (const groupId of updateGroups) {
                await GroupService.updateOccupancy(groupId);
            }

            for (const organization of await Organization.getByIDs(...updateOrganizations)) {
                SetupStepUpdater.updateForOrganization(organization).catch((e) => {
                    void reportException({
                        error: e,
                        boundary: 'backend.data_retention.update_setup_steps',
                        logger,
                        body: 'Failed to update organization setup after member deletion',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                });
            }
        }
    }
}
