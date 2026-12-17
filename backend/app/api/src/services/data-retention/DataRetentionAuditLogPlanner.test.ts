import {
    AuditLogType,
    DATA_RETENTION_PLATFORM_OBJECT_ID,
    DataRetentionCancelReason,
    getDataRetentionAuditLogTypeKey,
} from '@stamhoofd/structures';

import { getAuditLogCutoffs, planAuditLogType } from './DataRetentionAuditLogPlanner.js';
import { isDecisionDue, recheckPlannedItem } from './DataRetentionPlanner.js';

const executeAt = new Date('2027-01-31T23:00:00.000Z');

function lookup(terms: Record<string, number | null> = {}) {
    return (key: string) => (key in terms ? terms[key] : undefined);
}

describe('getAuditLogCutoffs', () => {
    test('Every type follows the audit log, unless it has its own term, shorter or longer', () => {
        const cutoffs = getAuditLogCutoffs(
            lookup({
                [getDataRetentionAuditLogTypeKey(AuditLogType.MemberSecurityCodeUsed)]: 60,
                [getDataRetentionAuditLogTypeKey(AuditLogType.MemberEdited)]: 12,
            }),
            executeAt,
        );
        expect(cutoffs.get(AuditLogType.GroupEdited)).toEqual(new Date('2025-01-31T23:00:00.000Z'));
        expect(cutoffs.get(AuditLogType.MemberSecurityCodeUsed)).toEqual(
            new Date('2022-01-31T23:00:00.000Z'),
        );
        expect(cutoffs.get(AuditLogType.MemberEdited)).toEqual(
            new Date('2026-01-31T23:00:00.000Z'),
        );
    });

    test('Logs about the retention terms are kept 5 years, whatever the terms are', () => {
        const cutoffs = getAuditLogCutoffs(
            lookup({
                auditLogs: 1,
                [getDataRetentionAuditLogTypeKey(AuditLogType.DataRetentionPolicyChanged)]: 1,
            }),
            executeAt,
        );
        expect(cutoffs.get(AuditLogType.DataRetentionPolicyChanged)).toEqual(
            new Date('2022-01-31T23:00:00.000Z'),
        );
        expect(cutoffs.get(AuditLogType.DataRetentionPlanExecuted)).toEqual(
            new Date('2022-01-31T23:00:00.000Z'),
        );
    });
});

describe('planAuditLogType', () => {
    test('One decision for all lines of a type, with the number of lines and the date before which they are deleted', () => {
        const decision = planAuditLogType(
            {
                organizationId: null,
                type: AuditLogType.MemberEdited,
                count: 25,
                oldest: new Date('2024-05-01T10:00:00.000Z'),
            },
            lookup(),
            executeAt,
        );
        expect(decision.objectId).toBe(DATA_RETENTION_PLATFORM_OBJECT_ID);
        expect(decision.key).toBe(getDataRetentionAuditLogTypeKey(AuditLogType.MemberEdited));
        expect(decision.objectCount).toBe(25);
        expect(decision.fields?.before).toEqual(new Date('2025-01-31T23:00:00.000Z'));
        expect(isDecisionDue(decision, executeAt)).toBe(true);
    });

    test('Without lines anymore, a planned item is cancelled with the reason of the change', () => {
        const planned = planAuditLogType(
            {
                organizationId: 'organization',
                type: AuditLogType.MemberEdited,
                count: 2,
                oldest: new Date('2024-05-01T10:00:00.000Z'),
            },
            lookup(),
            executeAt,
        );
        const item = {
            termMonths: planned.termMonths,
            startAt: planned.startAt,
            fields: planned.fields,
            termStart: null,
        };

        const extended = planAuditLogType(
            {
                organizationId: 'organization',
                type: AuditLogType.MemberEdited,
                count: 0,
                oldest: null,
            },
            lookup({ [getDataRetentionAuditLogTypeKey(AuditLogType.MemberEdited)]: 60 }),
            executeAt,
        );
        expect(isDecisionDue(extended, executeAt)).toBe(false);
        expect(recheckPlannedItem(item, extended, executeAt)).toEqual({
            cancelReason: DataRetentionCancelReason.TermExtended,
        });
    });
});
