import { Registration } from '@stamhoofd/models';

import { AuditLogService } from '../AuditLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { GroupService } from '../GroupService.js';
import { RegistrationService } from '../RegistrationService.js';
import { rememberRegistrationEndDate } from './DataRetentionRegistrationAnonymizer.js';

/**
 * Deletes a registration when its term passed, with its answers.
 *
 * Balance items and documents stay: the database clears their registrationId. They keep the group, price and period,
 * which tell what they were for.
 */
export class DataRetentionRegistrationDeleter {
    static async delete(registrationId: string): Promise<void> {
        const registration = await Registration.getByID(registrationId);
        if (!registration) {
            return;
        }

        // Logged first: a restored backup, or a failure halfway, deletes the registration again the next night
        await DeletionLogService.add('retention-deleted-registration', registration.id);

        if (registration.registeredAt) {
            await rememberRegistrationEndDate(registration);
        }

        await AuditLogService.disable(async () => {
            await RegistrationService.deleteForDeletedMember(registration.id);
        });
        await GroupService.updateOccupancy(registration.groupId);
    }
}
