import type { DataRetentionPlan, DataRetentionPolicy, User } from '@stamhoofd/models';
import { AuditLog } from '@stamhoofd/models';
import {
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogSource,
    AuditLogType,
    formatDataRetentionMonths,
    combineDataRetentionAuditLogCounts,
    combineDataRetentionMemberAnonymizeCounts,
    getDataRetentionPlanCountName,
} from '@stamhoofd/structures';
import type { DataRetentionPlanCount } from '@stamhoofd/structures';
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
            ['before', AuditLogReplacement.string(formatDataRetentionMonths(before))],
            ['after', AuditLogReplacement.string(formatDataRetentionMonths(after))],
        ]);
        await log.save();
    }

    /**
     * Only counts, no names: the log stays readable after the objects are gone.
     */
    static async logPlanRecorded(plan: DataRetentionPlan) {
        await this.logPlan(plan, AuditLogType.DataRetentionPlanRecorded, plan.counts, [
            ['date', AuditLogReplacement.string(Formatter.date(plan.executeAt, true))],
        ]);
    }

    static async logPlanExecuted(plan: DataRetentionPlan) {
        await this.logPlan(
            plan,
            AuditLogType.DataRetentionPlanExecuted,
            plan.executedCounts ?? [],
            [],
        );
    }

    private static async logPlan(
        plan: DataRetentionPlan,
        type: AuditLogType,
        counts: DataRetentionPlanCount[],
        replacements: [string, AuditLogReplacement][],
    ) {
        const log = new AuditLog();
        log.type = type;
        log.source = AuditLogSource.System;
        log.objectId = plan.id;
        log.organizationId = plan.organizationId;
        log.replacements = new Map([
            ...replacements,
            [
                'counts',
                AuditLogReplacement.string(formatDataRetentionPlanCounts(counts, plan.termNames)),
            ],
        ]);
        await log.save();
    }
}

export function formatDataRetentionPlanCounts(
    counts: DataRetentionPlanCount[],
    termNames: Map<string, string>,
): string {
    if (counts.length === 0) {
        return $t('niets');
    }
    return combineDataRetentionAuditLogCounts(combineDataRetentionMemberAnonymizeCounts(counts))
        .map(
            (row) =>
                getDataRetentionPlanCountName(row, termNames.get(row.key ?? '') ?? row.key ?? '') +
                ': ' +
                row.count,
        )
        .join(', ');
}
