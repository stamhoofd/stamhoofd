/**
 * Checks the audit entries callers receive through the public API, including
 * how nested edits retain their field paths and enum values retain their types.
 *
 * @module
 */

import { ArrayDecoder, EnumDecoder } from '@stamhoofd/common-encoding';
import { AuditLogPatchItem, AuditLogPatchItemType, AuditLogReplacement, AuditLogReplacementType, BaseOrganization, EventNotification, EventNotificationStatus, MemberDetails, Parent } from '@stamhoofd/structures';
import { ObjectDiffer, transformValueForDiff } from './index.js';

describe('ObjectDiffer', () => {
    test('Only explicit removals are reported for plain object fields', () => {
        const original = { firstName: 'Simon', lastName: 'Tester' };

        expect(ObjectDiffer.diff(original, {})).toEqual([]);
        expect(ObjectDiffer.diff(original, { lastName: null })).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Removed,
                key: AuditLogReplacement.key('lastName'),
                oldValue: AuditLogReplacement.string('Tester'),
            }),
        ]);
    });

    test('Custom projections determine whether a change is visible', () => {
        const original = { transformForDiff: () => 'Simon' };

        expect(transformValueForDiff(original)).toBe('Simon');
        expect(ObjectDiffer.diff(original, 'Simon')).toEqual([]);
    });

    test('Changing a string field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
            lastName: 'Tester',
        });
        const b = a.patch({
            lastName: 'Test',
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Changed,
                key: AuditLogReplacement.key('lastName'),
                oldValue: AuditLogReplacement.string('Tester'),
                value: AuditLogReplacement.string('Test'),
            }),
        ]);
    });

    test('Adding a string field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
        });
        const b = a.patch({
            memberNumber: '1234',
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Added,
                key: AuditLogReplacement.key('memberNumber'),
                value: AuditLogReplacement.string('1234'),
            }),
        ]);
    });

    test('Adding a relation field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
        });
        const b = a.patch({
            parents: [
                Parent.create({
                    firstName: 'Ouder',
                }),
            ],
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Added,
                key: AuditLogReplacement.array([AuditLogReplacement.key('parents'), AuditLogReplacement.string('Ouder (%2Z)')]),
            }),
        ]);
    });

    test('Removing a relation field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
            parents: [
                Parent.create({
                    firstName: 'Ouder',
                }),
            ],
        });
        const b = a.patch({
            parents: [],
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Removed,
                key: AuditLogReplacement.array([AuditLogReplacement.key('parents'), AuditLogReplacement.string('Ouder (%2Z)')]),
            }),
        ]);
    });

    test('Changing a relation field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
            parents: [
                Parent.create({
                    firstName: 'Ouder',
                }),
            ],
        });
        const b = a.patch({
            parents: [
                Parent.create({
                    id: a.parents[0].id,
                    firstName: 'Oudertje',
                    createdAt: a.parents[0].createdAt,
                }),
            ],
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Changed,
                key: AuditLogReplacement.array([AuditLogReplacement.key('parents'), AuditLogReplacement.string('Ouder (%2Z)'), AuditLogReplacement.key('firstName')]),
                oldValue: AuditLogReplacement.string('Ouder'),
                value: AuditLogReplacement.string('Oudertje'),
            }),
        ]);
    });

    test('Changing an enum field uses a typed enum replacement', () => {
        const a = EventNotification.create({
            typeId: 'type-id',
            organization: BaseOrganization.create({ id: 'organization-id' }),
            status: EventNotificationStatus.Draft,
        });
        const b = a.patch({
            status: EventNotificationStatus.Pending,
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Changed,
                key: AuditLogReplacement.key('status'),
                oldValue: AuditLogReplacement.create({
                    id: 'EventNotificationStatus',
                    value: EventNotificationStatus.Draft,
                    type: AuditLogReplacementType.Enum,
                }),
                value: AuditLogReplacement.create({
                    id: 'EventNotificationStatus',
                    value: EventNotificationStatus.Pending,
                    type: AuditLogReplacementType.Enum,
                }),
            }),
        ]);
    });

    test('Changing an enum array uses typed enum keys and values', () => {
        const diff = ObjectDiffer.diff(
            [EventNotificationStatus.Draft],
            [EventNotificationStatus.Pending],
            AuditLogReplacement.key('statuses'),
            new ArrayDecoder(new EnumDecoder(EventNotificationStatus)),
        );

        expect(diff).toHaveLength(2);
        expect(diff[0].key).toMatchObject({
            type: AuditLogReplacementType.Array,
            values: [
                { value: 'statuses', type: AuditLogReplacementType.Key },
                { id: 'EventNotificationStatus', value: EventNotificationStatus.Pending, type: AuditLogReplacementType.Enum },
            ],
        });
        expect(diff[0].value).toMatchObject({
            id: 'EventNotificationStatus',
            value: EventNotificationStatus.Pending,
            type: AuditLogReplacementType.Enum,
        });
        expect(diff[1].key).toMatchObject({
            type: AuditLogReplacementType.Array,
            values: [
                { value: 'statuses', type: AuditLogReplacementType.Key },
                { id: 'EventNotificationStatus', value: EventNotificationStatus.Draft, type: AuditLogReplacementType.Enum },
            ],
        });
        expect(diff[1].oldValue).toMatchObject({
            id: 'EventNotificationStatus',
            value: EventNotificationStatus.Draft,
            type: AuditLogReplacementType.Enum,
        });
    });
});
