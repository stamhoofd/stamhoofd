import { Registration } from '@stamhoofd/models';

import { AuditLogService } from '../AuditLogService.js';
import type { DeletionLogBatch } from '../DeletionLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { GroupService } from '../GroupService.js';
import { RegistrationService } from '../RegistrationService.js';

/**
 * Deletes a registration that was never completed, such as an abandoned checkout, with its answers.
 *
 * Balance items and documents stay: the database clears their registrationId. They keep the group, price and period,
 * which tell what they were for.
 */
export class DataRetentionRegistrationDeleter {
    static async delete(
        registrationId: string,
        { log }: { log?: DeletionLogBatch } = {},
    ): Promise<void> {
        const entry = { type: 'retention-deleted-registration', id: registrationId } as const;
        const registration = await Registration.getByID(registrationId);
        if (!registration) {
            return;
        }
        // Completed since it was planned: it now counts in its group, and follows the term of registrations
        if (registration.registeredAt) {
            await log?.remove([entry]);
            return;
        }

        // Logged first: a restored backup, or a failure halfway, deletes the registration again the next night
        await DeletionLogService.addToBatch([entry], log);

        await AuditLogService.disable(async () => {
            await RegistrationService.deleteForDeletedMember(registration.id);
        });
        await GroupService.updateOccupancy(registration.groupId);
    }
}
