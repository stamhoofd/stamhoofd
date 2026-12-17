import { AuditLog, DataRetentionPolicy, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import {
    AuditLogType,
    DataRetentionAction,
    DataRetentionKey,
    DataRetentionObjectType,
    DataRetentionPlanCount,
    FixedRetentionAuditLogTypes,
} from '@stamhoofd/structures';

import {
    DataRetentionAuditLogService,
    formatDataRetentionPlanCounts,
} from './DataRetentionAuditLogService.js';

describe('DataRetentionAuditLogService', () => {
    test('A changed term is logged with the name of the administrator and both terms', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const policy = new DataRetentionPolicy();
        policy.tenantId = '1';
        policy.organizationId = organization.id;
        policy.key = 'members';
        policy.months = 24;
        await policy.save();

        await DataRetentionAuditLogService.logPolicyChanged(user, policy, 'Leden', 60, 24);
        await DataRetentionAuditLogService.logPolicyChanged(user, policy, 'Leden', 24, null);
        await DataRetentionAuditLogService.logPolicyChanged(user, policy, 'Leden', null, 18);

        const logs = await AuditLog.select().where('objectId', policy.id).fetch();
        expect(logs).toHaveLength(3);
        for (const log of logs) {
            expect(log.type).toBe(AuditLogType.DataRetentionPolicyChanged);
            expect(log.userId).toBe(user.id);
            expect(log.organizationId).toBe(organization.id);
            expect(log.replacements.get('u')?.value).toContain(user.email);
        }
        expect(
            logs.map((log) => [
                log.replacements.get('term')?.value,
                log.replacements.get('before')?.value,
                log.replacements.get('after')?.value,
            ]),
        ).toEqual(
            expect.arrayContaining([
                ['Leden', '5 jaar', '2 jaar'],
                ['Leden', '2 jaar', 'Nooit'],
                ['Leden', 'Nooit', '18 maanden'],
            ]),
        );
    });

    test('Changes of terms are kept for a fixed period', () => {
        expect(FixedRetentionAuditLogTypes).toContain(AuditLogType.DataRetentionPolicyChanged);
    });
});

describe('formatDataRetentionPlanCounts', () => {
    test('Anonymizing members is one row, also with the members without registrations', () => {
        const row = (action: DataRetentionAction, key: string | null, count: number) =>
            DataRetentionPlanCount.create({
                objectType: DataRetentionObjectType.Member,
                action,
                key,
                count,
            });
        expect(
            formatDataRetentionPlanCounts(
                [
                    row(DataRetentionAction.DeleteUnregistered, null, 867),
                    row(DataRetentionAction.Anonymize, DataRetentionKey.Members, 107),
                    row(DataRetentionAction.Anonymize, null, 11),
                ],
                new Map(),
            ),
        ).toBe('Leden zonder inschrijving verwijderen: 867, Leden anonimiseren: 118');
    });
});
