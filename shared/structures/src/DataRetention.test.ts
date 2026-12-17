import { TestUtils } from '@stamhoofd/test-utils';

import type { DataRetentionContext } from '#/index.ts';
import {
    AuditLogType,
    buildDataRetentionContext,
    isKnownDataRetentionKey,
    DATA_RETENTION_FIXED_AUDIT_LOG_MONTHS,
    canSetDataRetentionTerm,
    DataRetentionKey,
    DataRetentionMemberField,
    DataRetentionOrderField,
    DataRetentionOwner,
    DataRetentionSettings,
    DataRetentionTerm,
    getDataRetentionAuditLogTerm,
    getDataRetentionAuditLogTypeKey,
    getDataRetentionEventTypeKey,
    getDataRetentionMemberFieldKey,
    getDataRetentionOrderFieldKey,
    getDataRetentionOrderRecordCategoryKey,
    getDataRetentionOwner,
    getDataRetentionParentKey,
    getDataRetentionRecordCategoryKey,
    getDataRetentionRecordKey,
    getDataRetentionReviewedLookupKey,
    getDataRetentionTerm,
    getDataRetentionTermName,
    RecordCategory,
    RecordSettings,
    validateDataRetentionTerms,
} from '#/index.ts';

function lookupOf(terms: Record<string, number | null>) {
    return (key: string) => (key in terms ? terms[key] : undefined);
}

const record = RecordSettings.create({ id: 'record' });
const child = RecordCategory.create({ id: 'child', records: [record] });
const platformCategory = RecordCategory.create({
    id: 'platform-category',
    childCategories: [child],
});
const organizationCategory = RecordCategory.create({ id: 'organization-category' });
const groupCategory = RecordCategory.create({ id: 'group-category' });
const eventCategory = RecordCategory.create({ id: 'event-category' });

function buildContext(): DataRetentionContext {
    return buildDataRetentionContext({
        platformCategories: [platformCategory],
        organizationCategories: [organizationCategory],
        groups: [
            { recordCategories: [groupCategory], isPlatformEvent: false },
            { recordCategories: [eventCategory], isPlatformEvent: true },
        ],
    });
}

describe('DataRetention', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    describe('getDataRetentionTerm', () => {
        test('Without rows, the defaults apply', () => {
            const context = buildContext();
            expect(getDataRetentionTerm(DataRetentionKey.Members, lookupOf({}), context)).toBe(60);
            expect(getDataRetentionTerm(DataRetentionKey.Events, lookupOf({}), context)).toBe(60);
            expect(
                getDataRetentionTerm(DataRetentionKey.FiscalDocuments, lookupOf({}), context),
            ).toBe(120);
        });

        test('A child without a term follows its parent', () => {
            const context = buildContext();
            const lookup = lookupOf({ [DataRetentionKey.Members]: 36 });
            expect(
                getDataRetentionTerm(
                    getDataRetentionMemberFieldKey(DataRetentionMemberField.NationalRegisterNumber),
                    lookup,
                    context,
                ),
            ).toBe(36);
            expect(getDataRetentionTerm(getDataRetentionRecordKey('record'), lookup, context)).toBe(
                36,
            );
        });

        test('The shortest term on the path to the top applies', () => {
            const context = buildContext();
            const lookup = lookupOf({
                [DataRetentionKey.Members]: 36,
                [getDataRetentionRecordCategoryKey('platform-category')]: 24,
                [getDataRetentionRecordCategoryKey('child')]: 30,
                [getDataRetentionRecordKey('record')]: 48,
            });
            expect(
                getDataRetentionTerm(getDataRetentionRecordCategoryKey('child'), lookup, context),
            ).toBe(24);
            expect(getDataRetentionTerm(getDataRetentionRecordKey('record'), lookup, context)).toBe(
                24,
            );
        });

        test('A shorter parent overrules a longer default of a child', () => {
            const context = buildContext();
            expect(
                getDataRetentionTerm(
                    DataRetentionKey.Events,
                    lookupOf({ [DataRetentionKey.Registrations]: 12 }),
                    context,
                ),
            ).toBe(12);
        });

        test('A type of audit logs can be longer than all audit logs', () => {
            const context = buildContext();
            const lookup = lookupOf({ 'auditLogs.type.MemberEdited': 120 });
            expect(getDataRetentionTerm('auditLogs.type.MemberEdited', lookup, context)).toBe(120);
            expect(getDataRetentionTerm('auditLogs.type.MemberAdded', lookup, context)).toBe(24);
        });

        test('Documents are next to each other', () => {
            const context = buildContext();
            const lookup = lookupOf({ [DataRetentionKey.OtherDocuments]: 12 });
            expect(getDataRetentionTerm(DataRetentionKey.OtherDocuments, lookup, context)).toBe(12);
            expect(getDataRetentionTerm(DataRetentionKey.FiscalDocuments, lookup, context)).toBe(
                120,
            );
        });
    });

    describe('getDataRetentionParentKey', () => {
        test('Record categories and records follow where they are', () => {
            const context = buildContext();
            expect(
                getDataRetentionParentKey(
                    getDataRetentionRecordCategoryKey('platform-category'),
                    context,
                ),
            ).toBe(DataRetentionKey.Members);
            expect(
                getDataRetentionParentKey(getDataRetentionRecordCategoryKey('child'), context),
            ).toBe(getDataRetentionRecordCategoryKey('platform-category'));
            expect(getDataRetentionParentKey(getDataRetentionRecordKey('record'), context)).toBe(
                getDataRetentionRecordCategoryKey('child'),
            );
            expect(
                getDataRetentionParentKey(getDataRetentionRecordCategoryKey('unknown'), context),
            ).toBeNull();
        });
    });

    describe('getDataRetentionOwner', () => {
        test('Within a platform, each key has one owner', () => {
            const context = buildContext();
            expect(getDataRetentionOwner(DataRetentionKey.Members, 'platform', context)).toBe(
                DataRetentionOwner.Platform,
            );
            expect(
                getDataRetentionOwner(
                    getDataRetentionMemberFieldKey(DataRetentionMemberField.Gender),
                    'platform',
                    context,
                ),
            ).toBe(DataRetentionOwner.Platform);
            expect(getDataRetentionOwner(DataRetentionKey.Orders, 'platform', context)).toBe(
                DataRetentionOwner.Organization,
            );
            expect(getDataRetentionOwner(DataRetentionKey.Emails, 'platform', context)).toBe(
                DataRetentionOwner.Both,
            );
            expect(
                getDataRetentionOwner(
                    getDataRetentionRecordCategoryKey('platform-category'),
                    'platform',
                    context,
                ),
            ).toBe(DataRetentionOwner.Platform);
            expect(
                getDataRetentionOwner(getDataRetentionRecordKey('record'), 'platform', context),
            ).toBe(DataRetentionOwner.Platform);
            expect(
                getDataRetentionOwner(
                    getDataRetentionRecordCategoryKey('organization-category'),
                    'platform',
                    context,
                ),
            ).toBe(DataRetentionOwner.Organization);
            expect(
                getDataRetentionOwner(
                    getDataRetentionRecordCategoryKey('group-category'),
                    'platform',
                    context,
                ),
            ).toBe(DataRetentionOwner.Organization);
            expect(
                getDataRetentionOwner(
                    getDataRetentionRecordCategoryKey('event-category'),
                    'platform',
                    context,
                ),
            ).toBe(DataRetentionOwner.Platform);
        });

        test('Unknown keys have no owner', () => {
            const context = buildContext();
            expect(getDataRetentionOwner('members.field.unknown', 'platform', context)).toBeNull();
            expect(
                getDataRetentionOwner(
                    getDataRetentionRecordCategoryKey('unknown'),
                    'platform',
                    context,
                ),
            ).toBeNull();
            expect(getDataRetentionOwner('something', 'platform', context)).toBeNull();
        });

        test('In userMode organization, the organization owns everything', () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const context = buildContext();
            expect(getDataRetentionOwner(DataRetentionKey.Members, 'organization', context)).toBe(
                DataRetentionOwner.Organization,
            );
            expect(
                getDataRetentionOwner(
                    getDataRetentionRecordCategoryKey('event-category'),
                    'organization',
                    context,
                ),
            ).toBe(DataRetentionOwner.Organization);

            // The platform has no record categories of its own in this mode
            expect(
                getDataRetentionOwner(
                    getDataRetentionRecordCategoryKey('platform-category'),
                    'organization',
                    context,
                ),
            ).toBeNull();
        });

        test('Both levels can set a term that each level owns', () => {
            const context = buildContext();
            expect(
                canSetDataRetentionTerm(
                    DataRetentionKey.Emails,
                    'organization',
                    'platform',
                    context,
                ),
            ).toBe(true);
            expect(
                canSetDataRetentionTerm(DataRetentionKey.Emails, 'platform', 'platform', context),
            ).toBe(true);
            expect(
                canSetDataRetentionTerm(
                    DataRetentionKey.Members,
                    'organization',
                    'platform',
                    context,
                ),
            ).toBe(false);
            expect(
                canSetDataRetentionTerm(DataRetentionKey.Orders, 'platform', 'platform', context),
            ).toBe(false);
        });
    });

    describe('validateDataRetentionTerms', () => {
        function validate(keys: string[], terms: Record<string, number | null>) {
            return validateDataRetentionTerms(keys, lookupOf(terms), buildContext()).errors.map(
                (e) => ({ field: e.field, message: e.message }),
            );
        }

        test('A child can be shorter than or equal to its parent, not longer', () => {
            const key = getDataRetentionMemberFieldKey(
                DataRetentionMemberField.NationalRegisterNumber,
            );
            expect(validate([key], { [key]: 24 })).toEqual([]);
            expect(validate([key], { [key]: 60 })).toEqual([]);
            expect(validate([key], { [key]: 61 })).toEqual([
                { field: key, message: 'Term is longer than the term of its parent' },
            ]);
        });

        test('A child can have no own term, a top-level key cannot', () => {
            const key = getDataRetentionRecordCategoryKey('group-category');
            expect(validate([key], { [key]: null })).toEqual([]);
            expect(
                validate([DataRetentionKey.Members], { [DataRetentionKey.Members]: null }),
            ).toEqual([{ field: DataRetentionKey.Members, message: 'A term is required' }]);
        });

        test('Terms are whole positive numbers', () => {
            for (const months of [0, -1, 1.5, 1201]) {
                expect(
                    validate([DataRetentionKey.Emails], { [DataRetentionKey.Emails]: months }),
                ).toEqual([{ field: DataRetentionKey.Emails, message: 'Invalid term' }]);
            }
        });

        test('A term after last checked needs an own term that is at least as long', () => {
            const key = getDataRetentionMemberFieldKey(DataRetentionMemberField.Phone);
            const reviewed = getDataRetentionReviewedLookupKey(key);
            const fields = (terms: Record<string, number | null>) =>
                validate([key], terms).map((e) => e.field);

            expect(fields({ [key]: 24, [reviewed]: 12 })).toEqual([]);
            expect(fields({ [key]: 24, [reviewed]: 24 })).toEqual([]);
            expect(fields({ [key]: 24, [reviewed]: 25 })).toEqual([key]);
            expect(fields({ [key]: null, [reviewed]: 12 })).toEqual([key]);
            expect(fields({ [key]: 24, [reviewed]: 0 })).toEqual([key]);
            expect(fields({ [key]: 24, [reviewed]: 1.5 })).toEqual([key]);
        });

        test('Only data that can be checked has a term after last checked', () => {
            const category = getDataRetentionRecordCategoryKey('group-category');
            expect(
                validate([category], {
                    [category]: 24,
                    [getDataRetentionReviewedLookupKey(category)]: 12,
                }),
            ).toEqual([]);

            const financialSupport = getDataRetentionMemberFieldKey(
                DataRetentionMemberField.FinancialSupport,
            );
            expect(
                validate([financialSupport], {
                    [financialSupport]: 24,
                    [getDataRetentionReviewedLookupKey(financialSupport)]: 12,
                }).map((e) => e.field),
            ).toEqual([financialSupport]);

            expect(
                validate([DataRetentionKey.Members], {
                    [DataRetentionKey.Members]: 60,
                    [getDataRetentionReviewedLookupKey(DataRetentionKey.Members)]: 12,
                }).map((e) => e.field),
            ).toEqual([DataRetentionKey.Members]);
        });

        test('Payments and fiscal documents have a minimum', () => {
            expect(
                validate([DataRetentionKey.Payments], { [DataRetentionKey.Payments]: 11 }),
            ).toHaveLength(1);
            expect(
                validate([DataRetentionKey.Payments], { [DataRetentionKey.Payments]: 12 }),
            ).toEqual([]);
            expect(
                validate([DataRetentionKey.FiscalDocuments], {
                    [DataRetentionKey.FiscalDocuments]: 119,
                }),
            ).toHaveLength(1);
            expect(
                validate([DataRetentionKey.OtherDocuments], {
                    [DataRetentionKey.OtherDocuments]: 1,
                }),
            ).toEqual([]);
        });

        test('In userMode platform, members and registrations are kept at least a year, invitations not', () => {
            const eventType = getDataRetentionEventTypeKey('camp');
            const terms = {
                [DataRetentionKey.Members]: 11,
                [DataRetentionKey.Registrations]: 11,
                [DataRetentionKey.Events]: 11,
                [DataRetentionKey.WaitingLists]: 11,
                [eventType]: 11,
                [DataRetentionKey.Invitations]: 1,
            };
            const keys = Object.keys(terms);
            expect(
                validate(keys, terms)
                    .map((e) => e.field)
                    .sort(),
            ).toEqual(
                [
                    DataRetentionKey.Members,
                    DataRetentionKey.Registrations,
                    DataRetentionKey.Events,
                    DataRetentionKey.WaitingLists,
                    eventType,
                ].sort(),
            );
            expect(
                validate([DataRetentionKey.Members], { [DataRetentionKey.Members]: 12 }),
            ).toEqual([]);

            TestUtils.setEnvironment('userMode', 'organization');
            expect(validate(keys, terms)).toEqual([]);
        });

        test('Types of audit logs have their own key, set by both levels, except the types that are kept for a fixed term', () => {
            const context = buildContext();
            TestUtils.setEnvironment('userMode', 'platform');
            const key = getDataRetentionAuditLogTypeKey(AuditLogType.MemberEdited);
            expect(getDataRetentionOwner(key, 'platform', context)).toBe(DataRetentionOwner.Both);
            expect(canSetDataRetentionTerm(key, 'organization', 'platform', context)).toBe(true);
            expect(getDataRetentionTermName(key, context)).not.toBe(key);

            const fixed = getDataRetentionAuditLogTypeKey(AuditLogType.DataRetentionPolicyChanged);
            expect(getDataRetentionOwner(fixed, 'platform', context)).toBeNull();
            expect(
                getDataRetentionOwner('auditLogs.type.DoesNotExist', 'platform', context),
            ).toBeNull();
            expect(
                getDataRetentionAuditLogTerm(
                    AuditLogType.DataRetentionPolicyChanged,
                    lookupOf({ auditLogs: 12 }),
                    context,
                ),
            ).toBe(DATA_RETENTION_FIXED_AUDIT_LOG_MONTHS);
            expect(
                getDataRetentionAuditLogTerm(
                    AuditLogType.MemberEdited,
                    lookupOf({ auditLogs: 12, [key]: 36 }),
                    context,
                ),
            ).toBe(36);
        });

        test('A type of audit logs can be longer than all audit logs', () => {
            expect(
                validate(['auditLogs.type.MemberEdited'], { 'auditLogs.type.MemberEdited': 240 }),
            ).toEqual([]);
        });

        test('Full deletion of members is no longer a term', () => {
            expect(isKnownDataRetentionKey('memberDeletion', buildContext())).toBe(false);
        });
    });

    describe('Registrations and orders', () => {
        const webshopCategory = RecordCategory.create({
            id: 'webshop-category',
            childCategories: [RecordCategory.create({ id: 'webshop-child' })],
        });

        function buildOrderContext(): DataRetentionContext {
            return buildDataRetentionContext({
                platformCategories: [],
                organizationCategories: [],
                groups: [],
                eventTypes: [{ id: 'camp', name: 'Kamp' }],
                webshops: [
                    { id: 'webshop', name: 'Spaghettiavond', recordCategories: [webshopCategory] },
                ],
            });
        }

        test('A type of event follows events, and else all registrations', () => {
            const context = buildOrderContext();
            const key = getDataRetentionEventTypeKey('camp');
            expect(getDataRetentionParentKey(key, context)).toBe(DataRetentionKey.Events);
            expect(getDataRetentionTerm(key, lookupOf({}), context)).toBe(60);
            expect(
                getDataRetentionTerm(
                    key,
                    lookupOf({ [DataRetentionKey.Registrations]: 24 }),
                    context,
                ),
            ).toBe(24);
            expect(getDataRetentionTerm(key, lookupOf({ [key]: 12 }), context)).toBe(12);
            expect(getDataRetentionTermName(key, context)).toBe('Kamp');
        });

        test('Unknown types of events and webshop categories are not keys', () => {
            const context = buildOrderContext();
            expect(
                getDataRetentionOwner(getDataRetentionEventTypeKey('other'), 'platform', context),
            ).toBeNull();
            expect(
                getDataRetentionOwner(
                    getDataRetentionOrderRecordCategoryKey('other-webshop', 'webshop-category'),
                    'platform',
                    context,
                ),
            ).toBeNull();
            expect(getDataRetentionOwner('orders.field.name', 'platform', context)).toBeNull();
        });

        test('Within a platform, the platform sets event types and organizations set orders', () => {
            const context = buildOrderContext();
            expect(
                getDataRetentionOwner(getDataRetentionEventTypeKey('camp'), 'platform', context),
            ).toBe(DataRetentionOwner.Platform);
            for (const key of [
                getDataRetentionOrderFieldKey(DataRetentionOrderField.Phone),
                getDataRetentionOrderRecordCategoryKey('webshop', 'webshop-category'),
                getDataRetentionOrderRecordCategoryKey('webshop', 'webshop-child'),
            ]) {
                expect(getDataRetentionOwner(key, 'platform', context)).toBe(
                    DataRetentionOwner.Organization,
                );
                expect(getDataRetentionParentKey(key, context)).toBe(DataRetentionKey.Orders);
            }
        });

        test('Order data can only be erased sooner than anonymizing the order', () => {
            const context = buildOrderContext();
            const key = getDataRetentionOrderRecordCategoryKey('webshop', 'webshop-category');
            const errors = validateDataRetentionTerms([key], lookupOf({ [key]: 48 }), context);
            expect(errors.errors.map((e) => e.field)).toEqual([key]);
            expect(getDataRetentionTermName(key, context)).toMatch(/^Spaghettiavond › /);
        });
    });

    test('DataRetentionSettings.getLookup applies changes on top', () => {
        const settings = DataRetentionSettings.create({
            platformTerms: [
                DataRetentionTerm.create({ key: DataRetentionKey.Members, months: 36 }),
            ],
            organizationTerms: [
                DataRetentionTerm.create({
                    key: getDataRetentionRecordCategoryKey('group-category'),
                    months: 12,
                }),
            ],
        });
        const lookup = settings.getLookup([
            DataRetentionTerm.create({
                key: getDataRetentionRecordCategoryKey('group-category'),
                months: null,
            }),
        ]);
        expect(lookup(DataRetentionKey.Members)).toBe(36);
        expect(lookup(getDataRetentionRecordCategoryKey('group-category'))).toBeNull();
        expect(lookup(DataRetentionKey.Emails)).toBeUndefined();
    });

    test('DataRetentionSettings.getLookup includes the term after last checked', () => {
        const key = getDataRetentionRecordCategoryKey('group-category');
        const settings = DataRetentionSettings.create({
            organizationTerms: [DataRetentionTerm.create({ key, months: 24, reviewedMonths: 12 })],
        });
        expect(settings.getLookup()(getDataRetentionReviewedLookupKey(key))).toBe(12);
    });
});
