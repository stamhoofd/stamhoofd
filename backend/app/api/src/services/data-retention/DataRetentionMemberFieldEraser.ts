import { AuditLog, Member, Registration } from '@stamhoofd/models';
import type { DataRetentionMemberField } from '@stamhoofd/structures';
import {
    AuditLogPatchItem,
    AuditLogPatchItemType,
    AuditLogReplacement,
} from '@stamhoofd/structures';

import { MemberUserSyncer } from '../../helpers/MemberUserSyncer.js';
import { AuditLogService } from '../AuditLogService.js';
import { eraseMemberField, getMemberFieldAuditLogKeys } from './DataRetentionMemberFields.js';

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

        // Answers are in the audit log by the name of their question
        const recordNames = recordIds
            .map((id) => member.details.recordAnswers.get(id)?.settings.name.toString())
            .filter((name): name is string => !!name);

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

        await this.eraseFromAuditLogs(
            member.id,
            fields.flatMap(getMemberFieldAuditLogKeys),
            recordNames,
        );

        // Accounts that were linked through an erased email address lose access, unless they have a password
        await MemberUserSyncer.onChangeMember(member);
    }

    /**
     * Earlier changes in the audit logs of the member keep that the field changed, but lose the values. The key of a
     * list also holds the item (e.g. the name of a parent), so it is replaced by the field. The key of an answer only
     * holds the name of the question, which is kept.
     */
    private static async eraseFromAuditLogs(
        memberId: string,
        fieldKeys: string[],
        recordNames: string[],
    ) {
        const answerKeys = recordNames.map((name) => 'details.recordAnswers.' + name);
        if (fieldKeys.length === 0 && answerKeys.length === 0) {
            return;
        }
        const matches = (key: string, base: string) => key === base || key.startsWith(base + '.');

        const logs = await AuditLog.select().where('objectId', memberId).fetch();
        for (const log of logs) {
            let changed = false;
            const patchList = log.patchList.map((item) => {
                const key = item.key.toKey();
                const fieldKey = fieldKeys.find((base) => matches(key, base));
                if (!fieldKey && !answerKeys.some((base) => matches(key, base))) {
                    return item;
                }
                changed = true;
                return AuditLogPatchItem.create({
                    key: fieldKey ? AuditLogReplacement.key(fieldKey) : item.key,
                    type: AuditLogPatchItemType.Changed,
                });
            });
            if (changed) {
                log.patchList = patchList;
                await log.save();
            }
        }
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
