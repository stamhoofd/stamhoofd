import type { DataRetentionPolicy, User } from '@stamhoofd/models';
import { AuditLog } from '@stamhoofd/models';
import {
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogSource,
    AuditLogType,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

/**
 * These logs have to prove who decided what, also after the account of that administrator is gone
 * (audit_logs.userId is cleared when the user is deleted). So the name and email are stored in the log itself.
 */
export class DataRetentionAuditLogService {
    /**
     * termName describes the key of the policy for administrators, e.g. 'Leden' or the name of a record category.
     */
    static async logPolicyChanged(
        user: User,
        policy: DataRetentionPolicy,
        termName: string,
        before: number | null,
        after: number | null,
    ) {
        const log = new AuditLog();
        log.type = AuditLogType.DataRetentionPolicyChanged;
        log.source = AuditLogSource.User;
        log.userId = user.id;
        log.objectId = policy.id;
        log.organizationId = policy.organizationId;
        log.replacements = new Map([
            [
                'u',
                AuditLogReplacement.create({
                    id: user.id,
                    value: user.name ? `${user.name} (${user.email})` : user.email,
                    type: AuditLogReplacementType.User,
                }),
            ],
            ['term', AuditLogReplacement.string(termName)],
            ['before', AuditLogReplacement.string(formatMonths(before))],
            ['after', AuditLogReplacement.string(formatMonths(after))],
        ]);
        await log.save();
    }
}

function formatMonths(months: number | null): string {
    if (months === null) {
        return $t('Nooit');
    }
    if (months > 0 && months % 12 === 0) {
        return Formatter.pluralText(months / 12, $t('jaar'), $t('jaar'));
    }
    return Formatter.pluralText(months, $t('maand'), $t('maanden'));
}
