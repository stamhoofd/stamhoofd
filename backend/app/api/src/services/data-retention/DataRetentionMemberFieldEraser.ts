import { Member, Registration } from '@stamhoofd/models';
import type { DataRetentionMemberField } from '@stamhoofd/structures';

import { MemberUserSyncer } from '../../helpers/MemberUserSyncer.js';
import { AuditLogService } from '../AuditLogService.js';
import { eraseMemberField } from './DataRetentionMemberFields.js';

/**
 * Erases single fields and answers sooner than the rest of the member.
 * The caller decides which fields and answers are due (with their own term and start date): this only erases them.
 * Can run again: erasing something that is already gone changes nothing.
 */
export class DataRetentionMemberFieldEraser {
    /**
     * Built-in fields, and answers stored on the member (record categories of the platform, the organization
     * and recordsConfiguration of groups).
     */
    static async eraseMemberData(
        memberId: string,
        {
            fields = [],
            recordIds = [],
        }: { fields?: DataRetentionMemberField[]; recordIds?: string[] },
    ) {
        const member = await Member.getByID(memberId);
        if (!member) {
            return;
        }

        const details = member.details.clone();
        for (const field of fields) {
            eraseMemberField(details, field);
        }
        if (recordIds.length) {
            details.recordAnswers = new Map(
                [...details.recordAnswers].filter(([id]) => !recordIds.includes(id)),
            );
        }

        // Saving would otherwise log the erased values
        await AuditLogService.disable(async () => {
            member.details = details;
            await member.save();
        });

        // Accounts that were linked through an erased email address lose access, unless they have a password
        await MemberUserSyncer.onChangeMember(member);
    }

    /**
     * Answers to a record category of a group belong to that one registration, so each registration has its own start date.
     */
    static async eraseRegistrationAnswers(registrationId: string, recordIds: string[]) {
        const registration = await Registration.getByID(registrationId);
        if (!registration) {
            return;
        }

        const kept = new Map(
            [...registration.recordAnswers].filter(([id]) => !recordIds.includes(id)),
        );
        if (kept.size === registration.recordAnswers.size) {
            return;
        }

        await AuditLogService.disable(async () => {
            registration.recordAnswers = kept;
            await registration.save();
        });
    }
}
