import {
    addDataRetentionMonths,
    combineDataRetentionAuditLogCounts,
    combineDataRetentionMemberAnonymizeCounts,
    DataRetentionAction,
    DataRetentionKey,
    DataRetentionObjectType,
    DataRetentionPlanCount,
    getDataRetentionPeriod,
    getDataRetentionPlanCountName,
} from '#/index.ts';

describe('getDataRetentionPeriod', () => {
    test('Monthly periods follow calendar months in Belgian time', () => {
        // 31 December 23:30 UTC is already 1 January in Belgium
        const period = getDataRetentionPeriod(new Date('2026-12-31T23:30:00.000Z'), 1);
        expect(period.start).toEqual(new Date('2026-12-31T23:00:00.000Z'));
        expect(period.end).toEqual(new Date('2027-01-31T23:00:00.000Z'));
    });

    test('The end of a period is the start of the next one, also across daylight saving time', () => {
        const march = getDataRetentionPeriod(new Date('2027-03-15T12:00:00.000Z'), 1);
        expect(march.end).toEqual(new Date('2027-03-31T22:00:00.000Z'));
        expect(getDataRetentionPeriod(march.end, 1).start).toEqual(march.end);
    });

    test('Periods of 3 months are aligned to quarters', () => {
        const period = getDataRetentionPeriod(new Date('2027-05-20T12:00:00.000Z'), 3);
        expect(period.start).toEqual(new Date('2027-03-31T22:00:00.000Z'));
        expect(period.end).toEqual(new Date('2027-06-30T22:00:00.000Z'));
    });
});

describe('addDataRetentionMonths', () => {
    test('Clamps to the end of the month', () => {
        expect(addDataRetentionMonths(new Date('2026-08-30T22:00:00.000Z'), 6)).toEqual(
            new Date('2027-02-27T23:00:00.000Z'),
        );
    });
});

describe('combineDataRetentionAuditLogCounts', () => {
    test('Rows of types of audit logs become one row', () => {
        const row = (objectType: DataRetentionObjectType, key: string, count: number) =>
            DataRetentionPlanCount.create({
                objectType,
                action: DataRetentionAction.Delete,
                key,
                count,
            });
        const combined = combineDataRetentionAuditLogCounts([
            row(DataRetentionObjectType.AuditLog, 'auditLogs.type.MemberEdited', 30),
            row(DataRetentionObjectType.Email, DataRetentionKey.Emails, 5),
            row(DataRetentionObjectType.AuditLog, 'auditLogs.type.GroupEdited', 12),
        ]);
        expect(combined.map((r) => [r.objectType, r.key, r.count])).toEqual([
            [DataRetentionObjectType.Email, DataRetentionKey.Emails, 5],
            [DataRetentionObjectType.AuditLog, DataRetentionKey.AuditLogs, 42],
        ]);
        expect(getDataRetentionPlanCountName(combined[1], '')).toBe('Logregels verwijderen');
    });
});

describe('combineDataRetentionMemberAnonymizeCounts', () => {
    test('Members without registrations that are anonymized are in the row of anonymizing members', () => {
        const row = (action: DataRetentionAction, key: string | null, count: number) =>
            DataRetentionPlanCount.create({
                objectType: DataRetentionObjectType.Member,
                action,
                key,
                count,
            });
        const combined = combineDataRetentionMemberAnonymizeCounts([
            row(DataRetentionAction.DeleteUnregistered, null, 867),
            row(DataRetentionAction.Anonymize, DataRetentionKey.Members, 107),
            row(DataRetentionAction.Anonymize, null, 11),
        ]);
        expect(combined.map((r) => [r.action, r.key, r.count])).toEqual([
            [DataRetentionAction.DeleteUnregistered, null, 867],
            [DataRetentionAction.Anonymize, DataRetentionKey.Members, 118],
        ]);
        expect(getDataRetentionPlanCountName(combined[1], '')).toBe('Leden anonimiseren');

        // Also when only members without registrations are anonymized
        expect(
            combineDataRetentionMemberAnonymizeCounts([
                row(DataRetentionAction.Anonymize, null, 11),
            ]).map((r) => [r.key, r.count]),
        ).toEqual([[DataRetentionKey.Members, 11]]);
    });
});
