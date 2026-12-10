import type { DataRetentionTermLookup } from '@stamhoofd/structures';
import {
    buildDataRetentionContext,
    DataRetentionAction,
    DataRetentionHoldReason,
    DataRetentionKey,
    DataRetentionMemberField,
    DataRetentionObjectType,
    getDataRetentionMemberFieldKey,
    getDataRetentionRecordCategoryKey,
    OrganizationRecordsConfiguration,
    PropertyFilter,
    RecordCategory,
    RecordSettings,
    TranslatedString,
} from '@stamhoofd/structures';

import type { MemberRetentionFacts } from './DataRetentionFactsLoader.js';
import type { MemberPlanInput } from './DataRetentionMemberPlanner.js';
import { planMember, selectMemberDecisionsToRecord } from './DataRetentionMemberPlanner.js';
import { isDecisionDue } from './DataRetentionPlanner.js';

const now = new Date('2027-01-01T03:00:00.000Z');
const executeAt = new Date('2027-01-31T23:00:00.000Z');

const nationalRegisterNumberKey = getDataRetentionMemberFieldKey(
    DataRetentionMemberField.NationalRegisterNumber,
);

function facts(overrides: Partial<MemberRetentionFacts> = {}): MemberRetentionFacts {
    return {
        id: 'member',
        createdAt: new Date('2015-01-01T00:00:00.000Z'),
        organizationId: 'organization',
        anonymizedAt: null,
        lastDeletedRegistrationEndAt: null,
        answerIds: [],
        incompleteRegistrations: [],
        registrations: [
            {
                id: 'registration',
                groupId: 'group',
                organizationId: 'organization',
                periodId: 'period',
                endDate: new Date('2021-12-31T23:00:00.000Z'),
                answerIds: [],
            },
        ],
        memberships: [],
        hasActiveResponsibility: false,
        hasAdminAccount: false,
        hasOpenBalance: false,
        ...overrides,
    };
}

function input(
    terms: Record<string, number | null>,
    {
        registrationRecordCategories = [],
        ...overrides
    }: Partial<MemberPlanInput> & { registrationRecordCategories?: RecordCategory[] } = {},
): MemberPlanInput {
    const lookup: DataRetentionTermLookup = (key) => (key in terms ? terms[key] : undefined);
    return {
        planOrganizationId: null,
        lookup,
        context: buildDataRetentionContext({
            platformCategories: [],
            organizationCategories: [],
            groups: [],
        }),
        memberRecordCategories: [],
        getRegistrationRecordCategories: () => ({ categories: registrationRecordCategories, lookup }),
        getGroupRecordsConfiguration: () => OrganizationRecordsConfiguration.create({}),
        getRegistrationTermKey: () => DataRetentionKey.Registrations,
        isExistingRecord: () => true,
        executeAt,
        now,
        ...overrides,
    };
}

function due(decisions: ReturnType<typeof planMember>) {
    return decisions.filter((decision) => isDecisionDue(decision, executeAt));
}

describe('planMember', () => {
    test('Anonymizes when the term of members passes before the plan runs', () => {
        const decisions = planMember(facts(), input({ [DataRetentionKey.Members]: 60 }));
        expect(due(decisions).map((d) => d.action)).toEqual([DataRetentionAction.Anonymize]);

        // 61 months passes exactly when the plan runs, which is still in this plan
        const later = planMember(facts(), input({ [DataRetentionKey.Members]: 62 }));
        expect(due(later)).toEqual([]);
    });

    test('Holds are checked for everything that is due before the plan runs', () => {
        const [anonymize] = due(
            planMember(
                facts({ hasActiveResponsibility: true, hasOpenBalance: true }),
                input({ [DataRetentionKey.Members]: 60 }),
            ),
        );
        expect(anonymize.heldBy).toEqual([
            DataRetentionHoldReason.ActiveResponsibility,
            DataRetentionHoldReason.OpenBalance,
        ]);
    });

    test('An uncharged membership only holds deleting', () => {
        const decisions = due(
            planMember(
                facts({
                    memberships: [
                        {
                            organizationId: 'organization',
                            periodId: 'period',
                            endDate: new Date('2021-12-31'),
                            isCharged: false,
                        },
                    ],
                }),
                input({ [DataRetentionKey.Members]: 60, [DataRetentionKey.MemberDeletion]: 60 }),
            ),
        );
        expect(decisions.find((d) => d.action === DataRetentionAction.Anonymize)!.heldBy).toEqual(
            [],
        );
        expect(decisions.find((d) => d.action === DataRetentionAction.Delete)!.heldBy).toEqual([
            DataRetentionHoldReason.UnchargedMembership,
        ]);
    });

    test('Members without registrations are deleted 6 months after they were created', () => {
        const decisions = due(
            planMember(
                facts({ registrations: [], createdAt: new Date('2026-07-31T22:00:00.000Z') }),
                input({}),
            ),
        );
        expect(decisions.map((d) => d.action)).toEqual([DataRetentionAction.DeleteUnregistered]);
    });

    test('A field starts at the end of the last registration of a group that asks for it', () => {
        const askingGroup = OrganizationRecordsConfiguration.create({
            nationalRegisterNumber: PropertyFilter.createDefault(),
        });
        const decisions = planMember(
            facts({
                registrations: [
                    {
                        id: 'old',
                        groupId: 'asks',
                        organizationId: 'organization',
                        periodId: 'period',
                        endDate: new Date('2024-12-31T23:00:00.000Z'),
                        answerIds: [],
                    },
                    {
                        id: 'recent',
                        groupId: 'other',
                        organizationId: 'organization',
                        periodId: 'period',
                        endDate: new Date('2026-08-31T22:00:00.000Z'),
                        answerIds: [],
                    },
                ],
            }),
            input(
                { [DataRetentionKey.Members]: 60, [nationalRegisterNumberKey]: 24 },
                {
                    getGroupRecordsConfiguration: (groupId) =>
                        groupId === 'asks' ? askingGroup : OrganizationRecordsConfiguration.create({}),
                },
            ),
        );
        const [erase] = due(decisions);
        expect(erase.action).toBe(DataRetentionAction.EraseData);
        expect(erase.key).toBe(nationalRegisterNumberKey);
        expect(erase.startAt).toEqual(new Date('2024-12-31T23:00:00.000Z'));
        expect(erase.fields?.field).toBe(DataRetentionMemberField.NationalRegisterNumber);
    });

    test('Answers to a record category of a group follow the end of that registration', () => {
        const record = RecordSettings.create({ id: 'record' });
        const category = RecordCategory.create({
            id: 'camp',
            name: new TranslatedString('Kamp'),
            records: [record],
        });
        const key = getDataRetentionRecordCategoryKey('camp');
        const decisions = planMember(
            facts(),
            input(
                { [DataRetentionKey.Members]: 120, [key]: 12 },
                {
                    context: buildDataRetentionContext({
                        platformCategories: [],
                        organizationCategories: [],
                        groups: [{ recordCategories: [category], isPlatformEvent: false }],
                    }),
                    registrationRecordCategories: [category],
                },
            ),
        );
        const [erase] = due(decisions);
        expect(erase.objectType).toBe(DataRetentionObjectType.Registration);
        expect(erase.objectId).toBe('registration');
        expect(erase.fields?.recordIds).toEqual(['record']);
        expect(erase.keyName).toBe('Kamp');
    });
});

describe('Record categories with the same id', () => {
    test('Each category follows the terms of its own owner', () => {
        const key = getDataRetentionRecordCategoryKey('shared');
        const copied = RecordCategory.create({
            id: 'shared',
            records: [RecordSettings.create({ id: 'copied-record' })],
        });
        const owned = RecordCategory.create({
            id: 'shared',
            records: [RecordSettings.create({ id: 'owned-record' })],
        });
        const withoutTerm: DataRetentionTermLookup = () => undefined;
        const withTerm: DataRetentionTermLookup = (k) => (k === key ? 12 : undefined);

        const erased = due(
            planMember(
                facts(),
                input(
                    { [DataRetentionKey.Members]: 120 },
                    {
                        memberRecordCategories: [
                            { categories: [copied], lookup: withoutTerm },
                            { categories: [owned], lookup: withTerm },
                        ],
                    },
                ),
            ),
        ).filter((decision) => decision.action === DataRetentionAction.EraseData);
        expect(erased.map((decision) => [decision.key, decision.fields?.recordIds])).toEqual([
            [key, ['owned-record']],
        ]);
    });
});

describe('Registrations', () => {
    test('A registration is deleted when the term of its kind passes, counted from its end', () => {
        const decisions = due(
            planMember(
                facts(),
                input(
                    { [DataRetentionKey.Members]: 120, [DataRetentionKey.Events]: 36 },
                    { getRegistrationTermKey: () => DataRetentionKey.Events },
                ),
            ),
        );
        expect(decisions.map((d) => [d.objectType, d.objectId, d.action, d.key])).toEqual([
            [
                DataRetentionObjectType.Registration,
                'registration',
                DataRetentionAction.Delete,
                DataRetentionKey.Events,
            ],
        ]);
        expect(decisions[0].startAt).toEqual(new Date('2021-12-31T23:00:00.000Z'));
        expect(decisions[0].heldBy).toEqual([]);
    });

    test('A registration that was never completed starts when it was created', () => {
        const decisions = due(
            planMember(
                facts({
                    incompleteRegistrations: [
                        {
                            id: 'incomplete',
                            groupId: 'group',
                            organizationId: 'organization',
                            createdAt: new Date('2025-11-30T23:00:00.000Z'),
                            answerIds: [],
                        },
                    ],
                }),
                input({ [DataRetentionKey.Members]: 120, [DataRetentionKey.Registrations]: 12 }),
            ),
        );
        // The completed registration ended in 2021, so it is due as well
        expect(decisions.map((d) => d.objectId)).toEqual(['registration', 'incomplete']);
        expect(decisions[1].startAt).toEqual(new Date('2025-11-30T23:00:00.000Z'));
    });

    test('Deleted registrations still count for the start of the terms of the member', () => {
        const deletedEnd = new Date('2024-12-31T23:00:00.000Z');
        const decisions = planMember(
            facts({ registrations: [], lastDeletedRegistrationEndAt: deletedEnd }),
            input({ [DataRetentionKey.Members]: 60 }),
        );
        expect(due(decisions)).toEqual([]);
        expect(decisions.find((d) => d.action === DataRetentionAction.Anonymize)!.startAt).toEqual(
            deletedEnd,
        );
        expect(
            decisions.find((d) => d.action === DataRetentionAction.DeleteUnregistered)!.dueAt,
        ).toBeNull();
    });

    test('Deleting a registration replaces erasing its answers, and deleting the member replaces both', () => {
        const record = RecordSettings.create({ id: 'record' });
        const category = RecordCategory.create({ id: 'camp', records: [record] });
        const key = getDataRetentionRecordCategoryKey('camp');
        const withCategory = {
            context: buildDataRetentionContext({
                platformCategories: [],
                organizationCategories: [],
                groups: [{ recordCategories: [category], isPlatformEvent: false }],
            }),
            registrationRecordCategories: [category],
        };

        const decisions = planMember(
            facts({ hasOpenBalance: true }),
            input(
                { [DataRetentionKey.Members]: 24, [DataRetentionKey.Registrations]: 36, [key]: 12 },
                withCategory,
            ),
        );
        expect(
            selectMemberDecisionsToRecord(decisions, executeAt).map((d) => [d.objectType, d.action]),
        ).toEqual([
            [DataRetentionObjectType.Member, DataRetentionAction.Anonymize],
            [DataRetentionObjectType.Registration, DataRetentionAction.Delete],
        ]);

        const deleted = planMember(
            facts(),
            input(
                {
                    [DataRetentionKey.Members]: 24,
                    [DataRetentionKey.MemberDeletion]: 24,
                    [DataRetentionKey.Registrations]: 36,
                },
                withCategory,
            ),
        );
        expect(
            selectMemberDecisionsToRecord(deleted, executeAt).map((d) => [d.objectType, d.action]),
        ).toEqual([[DataRetentionObjectType.Member, DataRetentionAction.Delete]]);
    });

    test('Registrations of an anonymized member are still deleted', () => {
        const decisions = due(
            planMember(
                facts({ anonymizedAt: new Date('2026-01-01') }),
                input({ [DataRetentionKey.Registrations]: 36 }),
            ),
        );
        expect(decisions.map((d) => [d.objectType, d.action])).toEqual([
            [DataRetentionObjectType.Registration, DataRetentionAction.Delete],
        ]);
    });
});

describe('selectMemberDecisionsToRecord', () => {
    test('Deleting replaces anonymizing and erasing', () => {
        const decisions = planMember(
            facts(),
            input({
                [DataRetentionKey.Members]: 24,
                [DataRetentionKey.MemberDeletion]: 60,
                [nationalRegisterNumberKey]: 12,
            }),
        );
        expect(selectMemberDecisionsToRecord(decisions, executeAt).map((d) => d.action)).toEqual([
            DataRetentionAction.Delete,
        ]);
    });

    test('Anonymizing replaces erasing, and a held deletion is still shown', () => {
        const decisions = planMember(
            facts({
                memberships: [
                    {
                        organizationId: 'organization',
                        periodId: 'period',
                        endDate: new Date('2021-12-31'),
                        isCharged: false,
                    },
                ],
            }),
            input({
                [DataRetentionKey.Members]: 24,
                [DataRetentionKey.MemberDeletion]: 60,
                [nationalRegisterNumberKey]: 12,
            }),
        );
        expect(selectMemberDecisionsToRecord(decisions, executeAt).map((d) => d.action)).toEqual([
            DataRetentionAction.Anonymize,
            DataRetentionAction.Delete,
        ]);
    });

    test('Erasing still runs when anonymizing is held', () => {
        const decisions = planMember(
            facts({ hasOpenBalance: true }),
            input({ [DataRetentionKey.Members]: 24, [nationalRegisterNumberKey]: 12 }),
        );
        const selected = selectMemberDecisionsToRecord(decisions, executeAt);
        expect(selected.map((d) => [d.action, d.heldBy])).toEqual([
            [DataRetentionAction.Anonymize, [DataRetentionHoldReason.OpenBalance]],
            [DataRetentionAction.EraseData, []],
        ]);
    });
});
