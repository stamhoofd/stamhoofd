import { Group, Member, Registration, RegistrationPeriod } from '@stamhoofd/models';
import { SQL, SQLWhereSign } from '@stamhoofd/node-sql';

import { AuditLogService } from '../AuditLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { GroupService } from '../GroupService.js';
import { RegistrationService } from '../RegistrationService.js';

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
            await this.rememberEndDate(registration);
        }

        await AuditLogService.disable(async () => {
            await RegistrationService.deleteForDeletedMember(registration.id);
        });
        await GroupService.updateOccupancy(registration.groupId);
    }

    /**
     * The terms of the member start at the end of its last registration. Without this, deleting old registrations
     * would make them start sooner, or even make the member look like it never registered.
     */
    private static async rememberEndDate(registration: Registration) {
        const endDate = await getRegistrationEndDate(registration);
        if (!endDate) {
            return;
        }
        await Member.update()
            .set('lastDeletedRegistrationEndAt', endDate)
            .where('id', registration.memberId)
            .where(
                SQL.where('lastDeletedRegistrationEndAt', null).or(
                    'lastDeletedRegistrationEndAt',
                    SQLWhereSign.Less,
                    endDate,
                ),
            )
            .update();
    }
}

/**
 * Same end date as DataRetentionFactsLoader uses: the deactivation date when that is earlier, and else the end of
 * the registration, the group or the period.
 */
async function getRegistrationEndDate(registration: Registration): Promise<Date | null> {
    const endDate =
        registration.endDate ??
        (await Group.getByID(registration.groupId))?.settings.endDate ??
        (await RegistrationPeriod.getByID(registration.periodId))?.endDate ??
        null;
    if (!endDate) {
        return null;
    }
    return registration.deactivatedAt && registration.deactivatedAt < endDate
        ? registration.deactivatedAt
        : endDate;
}
