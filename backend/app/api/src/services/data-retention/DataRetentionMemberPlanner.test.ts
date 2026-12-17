import type { DataRetentionTermLookup } from '@stamhoofd/structures';
import {
    buildDataRetentionContext,
    DataRetentionAction,
    DataRetentionCancelReason,
    DataRetentionHoldReason,
    DataRetentionKey,
    DataRetentionMemberField,
    DataRetentionObjectType,
    DataRetentionTermStart,
    getDataRetentionMemberFieldKey,
    getDataRetentionRecordCategoryKey,
    getDataRetentionReviewedLookupKey,
    OrganizationRecordsConfiguration,
    PropertyFilter,
    RecordCategory,
    RecordSettings,
    TranslatedString,
} from '@stamhoofd/structures';

import type { MemberRetentionFacts } from './DataRetentionFactsLoader.js';
import type { MemberPlanInput } from './DataRetentionMemberPlanner.js';
import { planMember, selectMemberDecisionsToRecord } from './DataRetentionMemberPlanner.js';
import { isDecisionDue, recheckPlannedItem } from './DataRetentionPlanner.js';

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
        reviewTimes: new Map(),
        answerReviewDates: new Map(),
        incompleteRegistrations: [],
        registrations: [
            {
                id: 'registration',
                groupId: 'group',
                organizationId: 'organization',
                periodId: 'period',
                registeredAt: new Date('2021-09-01T00:00:00.000Z'),
                endDate: new Date('2021-12-31T23:00:00.000Z'),
                answerIds: [],
                answerReviewDates: new Map(),
            },
        ],
        memberships: [],
        hasDocument: false,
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
        getRegistrationRecordCategories: () => ({
            categories: registrationRecordCategories,
            lookup,
        }),
        getGroupRecordsConfiguration: () => OrganizationRecordsConfiguration.create({}),
        getRegistrationTermKey: () => DataRetentionKey.Registrations,
        isPeriodLocked: () => true,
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

    test('Members without registrations, but with a document, are anonymized 6 months after they were created', () => {
        const decisions = due(
            planMember(
                facts({
                    registrations: [],
                    createdAt: new Date('2026-07-31T22:00:00.000Z'),
                    hasDocument: true,
                }),
                input({ [DataRetentionKey.Members]: 60 }),
            ),
        );
        expect(decisions.map((d) => [d.action, d.key, d.heldBy])).toEqual([
            [DataRetentionAction.Anonymize, null, []],
        ]);
    });

    test('Members without registrations, but with a platform membership, follow the term of members from the end of the membership', () => {
        const membershipEnd = new Date('2026-12-31T23:00:00.000Z');
        const decisions = planMember(
            facts({
                registrations: [],
                createdAt: new Date('2026-07-31T22:00:00.000Z'),
                memberships: [
                    {
                        organizationId: 'organization',
                        periodId: 'period',
                        endDate: membershipEnd,
                        isCharged: true,
                    },
                ],
            }),
            input({ [DataRetentionKey.Members]: 60 }),
        );
        expect(due(decisions)).toEqual([]);
        expect(
            decisions.find(
                (d) =>
                    d.action === DataRetentionAction.Anonymize &&
                    d.key === DataRetentionKey.Members,
            )!.startAt,
        ).toEqual(membershipEnd);
        expect(decisions.some((d) => d.action === DataRetentionAction.DeleteUnregistered)).toBe(
            false,
        );
    });

    test('The term of members starts at the end of a platform membership that ends after the last registration', () => {
        const membershipEnd = new Date('2023-12-31T23:00:00.000Z');
        const decisions = planMember(
            facts({
                memberships: [
                    {
                        organizationId: 'organization',
                        periodId: 'period',
                        endDate: membershipEnd,
                        isCharged: true,
                    },
                ],
            }),
            input({ [DataRetentionKey.Members]: 60 }),
        );
        expect(due(decisions)).toEqual([]);
        expect(
            decisions.find(
                (d) =>
                    d.objectType === DataRetentionObjectType.Member &&
                    d.action === DataRetentionAction.Anonymize &&
                    d.key === DataRetentionKey.Members,
            )!.startAt,
        ).toEqual(membershipEnd);
    });

    test.each([
        [
            'with a platform membership is cancelled because the term got longer',
            {
                memberships: [
                    {
                        organizationId: 'organization',
                        periodId: 'period',
                        endDate: new Date('2026-12-31T23:00:00.000Z'),
                        isCharged: true,
                    },
                ],
            },
            DataRetentionCancelReason.TermExtended,
        ],
        [
            'with a document that registered since is cancelled because the term starts later',
            { hasDocument: true, registrations: facts().registrations },
            DataRetentionCancelReason.LaterStart,
        ],
    ])(
        'Anonymizing a member without registrations after 6 months, planned before, %s',
        (_, overrides, cancelReason) => {
            const createdAt = new Date('2026-05-01T22:00:00.000Z');
            const decisions = planMember(
                facts({ registrations: [], createdAt, ...overrides }),
                input({ [DataRetentionKey.Members]: 60 }),
            );
            const current = decisions.find(
                (d) =>
                    d.objectType === DataRetentionObjectType.Member &&
                    d.action === DataRetentionAction.Anonymize &&
                    d.key === null,
            );
            expect(
                recheckPlannedItem(
                    { termMonths: 6, startAt: createdAt, fields: null, termStart: null },
                    current,
                    executeAt,
                ),
            ).toEqual({ cancelReason });
        },
    );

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
                        registeredAt: new Date('2024-09-01T00:00:00.000Z'),
                        endDate: new Date('2024-12-31T23:00:00.000Z'),
                        answerIds: [],
                        answerReviewDates: new Map(),
                    },
                    {
                        id: 'recent',
                        groupId: 'other',
                        organizationId: 'organization',
                        periodId: 'period',
                        registeredAt: new Date('2025-09-01T00:00:00.000Z'),
                        endDate: new Date('2026-08-31T22:00:00.000Z'),
                        answerIds: [],
                        answerReviewDates: new Map(),
                    },
                ],
            }),
            input(
                { [DataRetentionKey.Members]: 60, [nationalRegisterNumberKey]: 24 },
                {
                    getGroupRecordsConfiguration: (groupId) =>
                        groupId === 'asks'
                            ? askingGroup
                            : OrganizationRecordsConfiguration.create({}),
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

describe('Term after last checked', () => {
    const phoneKey = getDataRetentionMemberFieldKey(DataRetentionMemberField.Phone);
    const phoneTerms = {
        [DataRetentionKey.Members]: 120,
        [phoneKey]: 120,
        [getDataRetentionReviewedLookupKey(phoneKey)]: 24,
    };
    const phoneDecision = (decisions: ReturnType<typeof planMember>) =>
        decisions.find((d) => d.key === phoneKey)!;

    test('A field is erased when its step was not checked within the term', () => {
        const checkedAt = new Date('2024-06-01T00:00:00.000Z');
        const decision = phoneDecision(
            planMember(
                facts({ reviewTimes: new Map([['details', checkedAt]]) }),
                input(phoneTerms),
            ),
        );
        expect(isDecisionDue(decision, executeAt)).toBe(true);
        expect(decision.termStart).toBe(DataRetentionTermStart.Reviewed);
        expect(decision.termMonths).toBe(24);
        expect(decision.startAt).toEqual(checkedAt);
    });

    test('A recent check postpones erasing', () => {
        const checkedAt = new Date('2026-06-01T00:00:00.000Z');
        const decision = phoneDecision(
            planMember(
                facts({ reviewTimes: new Map([['details', checkedAt]]) }),
                input(phoneTerms),
            ),
        );
        expect(isDecisionDue(decision, executeAt)).toBe(false);
        expect(decision.termStart).toBe(DataRetentionTermStart.Reviewed);
        expect(decision.startAt).toEqual(checkedAt);
    });

    test('Only the steps that show the field count', () => {
        const decision = phoneDecision(
            planMember(
                facts({
                    reviewTimes: new Map([['parents', new Date('2026-06-01T00:00:00.000Z')]]),
                }),
                input(phoneTerms),
            ),
        );
        // Never checked: the term starts when the member was created
        expect(isDecisionDue(decision, executeAt)).toBe(true);
        expect(decision.startAt).toEqual(new Date('2015-01-01T00:00:00.000Z'));
    });

    test('The national register number counts the latest of the details and the tax certificates', () => {
        const decision = planMember(
            facts({
                reviewTimes: new Map([
                    ['details', new Date('2020-01-01T00:00:00.000Z')],
                    ['taxCertificates', new Date('2026-06-01T00:00:00.000Z')],
                ]),
            }),
            input({
                [DataRetentionKey.Members]: 120,
                [nationalRegisterNumberKey]: 120,
                [getDataRetentionReviewedLookupKey(nationalRegisterNumberKey)]: 24,
            }),
        ).find((d) => d.key === nationalRegisterNumberKey)!;
        expect(isDecisionDue(decision, executeAt)).toBe(false);
    });

    test('The usual term applies when it passes first', () => {
        const decision = phoneDecision(
            planMember(
                facts({
                    reviewTimes: new Map([['details', new Date('2026-06-01T00:00:00.000Z')]]),
                }),
                input({ ...phoneTerms, [phoneKey]: 60 }),
            ),
        );
        expect(isDecisionDue(decision, executeAt)).toBe(true);
        expect(decision.termStart).toBeUndefined();
        expect(decision.startAt).toEqual(new Date('2021-12-31T23:00:00.000Z'));
    });

    test('Answers of a registration start at their own check, or when registering', () => {
        const category = RecordCategory.create({
            id: 'camp',
            records: [RecordSettings.create({ id: 'record' })],
        });
        const key = getDataRetentionRecordCategoryKey('camp');
        const plan = (
            answerReviewDates: Map<string, Date>,
            endDate = new Date('2026-08-31T22:00:00.000Z'),
        ) =>
            planMember(
                facts({
                    registrations: [
                        {
                            id: 'registration',
                            groupId: 'group',
                            organizationId: 'organization',
                            periodId: 'period',
                            registeredAt: new Date('2026-03-01T00:00:00.000Z'),
                            endDate,
                            answerIds: ['record'],
                            answerReviewDates,
                        },
                    ],
                }),
                input(
                    {
                        [DataRetentionKey.Members]: 120,
                        [key]: 120,
                        [getDataRetentionReviewedLookupKey(key)]: 12,
                    },
                    {
                        context: buildDataRetentionContext({
                            platformCategories: [],
                            organizationCategories: [],
                            groups: [{ recordCategories: [category], isPlatformEvent: false }],
                        }),
                        registrationRecordCategories: [category],
                    },
                ),
            ).find((d) => d.objectType === DataRetentionObjectType.Registration && d.key === key)!;

        const old = plan(new Map([['record', new Date('2025-06-01T00:00:00.000Z')]]));
        expect(isDecisionDue(old, executeAt)).toBe(true);
        expect(old.termStart).toBe(DataRetentionTermStart.Reviewed);

        expect(
            isDecisionDue(
                plan(new Map([['record', new Date('2026-06-01T00:00:00.000Z')]])),
                executeAt,
            ),
        ).toBe(false);
        // Without a date the answers were given when registering
        const withoutDate = plan(new Map());
        expect(withoutDate.startAt).toEqual(new Date('2026-03-01T00:00:00.000Z'));
        expect(isDecisionDue(withoutDate, executeAt)).toBe(false);

        // A group that ends far in the future does not postpone the term after last checked
        const farFuture = plan(
            new Map([['record', new Date('2025-06-01T00:00:00.000Z')]]),
            new Date('2035-08-31T22:00:00.000Z'),
        );
        expect(isDecisionDue(farFuture, executeAt)).toBe(true);
        expect(farFuture.termStart).toBe(DataRetentionTermStart.Reviewed);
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
    test('A registration is anonymized when the term of its kind passes, counted from its end', () => {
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
                DataRetentionAction.Anonymize,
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
        // The completed registration ended in 2021, so it is due as well. The incomplete one counts nowhere, so it is deleted.
        expect(decisions.map((d) => [d.objectId, d.action])).toEqual([
            ['registration', DataRetentionAction.Anonymize],
            ['incomplete', DataRetentionAction.Delete],
        ]);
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

    test('Anonymizing a registration replaces erasing its answers, and anonymizing the member replaces both', () => {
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
            selectMemberDecisionsToRecord(decisions, executeAt).map((d) => [
                d.objectType,
                d.action,
            ]),
        ).toEqual([
            [DataRetentionObjectType.Member, DataRetentionAction.Anonymize],
            [DataRetentionObjectType.Registration, DataRetentionAction.Anonymize],
        ]);

        const anonymized = planMember(
            facts(),
            input(
                { [DataRetentionKey.Members]: 24, [DataRetentionKey.Registrations]: 36 },
                withCategory,
            ),
        );
        expect(
            selectMemberDecisionsToRecord(anonymized, executeAt).map((d) => [
                d.objectType,
                d.action,
            ]),
        ).toEqual([[DataRetentionObjectType.Member, DataRetentionAction.Anonymize]]);
    });

    test('Registrations of an anonymized member are not planned anymore', () => {
        const decisions = due(
            planMember(
                facts({ anonymizedAt: new Date('2026-01-01') }),
                input({ [DataRetentionKey.Registrations]: 36 }),
            ),
        );
        expect(decisions).toEqual([]);
    });
});

describe('selectMemberDecisionsToRecord', () => {
    test('Deleting replaces anonymizing and erasing', () => {
        const decisions = planMember(
            facts({ registrations: [], answerIds: ['record'] }),
            input({
                [DataRetentionKey.Members]: 24,
                [nationalRegisterNumberKey]: 12,
            }),
        );
        expect(selectMemberDecisionsToRecord(decisions, executeAt).map((d) => d.action)).toEqual([
            DataRetentionAction.DeleteUnregistered,
        ]);
    });

    test('An uncharged membership holds anonymizing, also of a member without registrations', () => {
        const uncharged = {
            organizationId: 'organization',
            periodId: 'period',
            endDate: new Date('2021-12-31'),
            isCharged: false,
        };
        for (const registrations of [undefined, []]) {
            const decisions = planMember(
                facts({ memberships: [uncharged], ...(registrations ? { registrations } : {}) }),
                input({ [DataRetentionKey.Members]: 24 }),
            );
            expect(
                selectMemberDecisionsToRecord(decisions, executeAt).map((d) => [
                    d.action,
                    d.heldBy,
                ]),
            ).toEqual([
                [DataRetentionAction.Anonymize, [DataRetentionHoldReason.UnchargedMembership]],
            ]);
        }

        // Once charged, the member is anonymized
        const charged = planMember(
            facts({ memberships: [{ ...uncharged, isCharged: true }] }),
            input({ [DataRetentionKey.Members]: 24 }),
        );
        expect(
            selectMemberDecisionsToRecord(charged, executeAt).map((d) => [d.action, d.heldBy]),
        ).toEqual([[DataRetentionAction.Anonymize, []]]);
    });

    test('A registration in a working year that is not locked holds anonymizing it and its member, but not deleting an incomplete one', () => {
        const decisions = due(
            planMember(
                facts({
                    incompleteRegistrations: [
                        {
                            id: 'incomplete',
                            groupId: 'group',
                            organizationId: 'organization',
                            createdAt: new Date('2020-01-01'),
                            answerIds: [],
                        },
                    ],
                }),
                input(
                    { [DataRetentionKey.Members]: 24, [DataRetentionKey.Registrations]: 24 },
                    { isPeriodLocked: (periodId) => periodId !== 'period' },
                ),
            ),
        );
        expect(decisions.map((d) => [d.objectType, d.action, d.heldBy])).toEqual([
            [
                DataRetentionObjectType.Registration,
                DataRetentionAction.Anonymize,
                [DataRetentionHoldReason.PeriodNotLocked],
            ],
            [DataRetentionObjectType.Registration, DataRetentionAction.Delete, []],
            [
                DataRetentionObjectType.Member,
                DataRetentionAction.Anonymize,
                [DataRetentionHoldReason.PeriodNotLocked],
            ],
        ]);
    });

    test('An uncharged membership does not hold anonymizing a registration', () => {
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
                input({ [DataRetentionKey.Members]: 120, [DataRetentionKey.Registrations]: 24 }),
            ),
        );
        expect(decisions.map((d) => [d.objectType, d.action, d.heldBy])).toEqual([
            [DataRetentionObjectType.Registration, DataRetentionAction.Anonymize, []],
        ]);
    });

    test('An anonymized member without registrations, but with a document, is not planned again', () => {
        const decisions = planMember(
            facts({ registrations: [], hasDocument: true, anonymizedAt: new Date('2026-01-01') }),
            input({ [DataRetentionKey.Members]: 24 }),
        );
        expect(selectMemberDecisionsToRecord(decisions, executeAt)).toEqual([]);
    });

    test('An anonymized member without registrations is deleted once its document is gone', () => {
        const decisions = planMember(
            facts({ registrations: [], hasDocument: false, anonymizedAt: new Date('2026-01-01') }),
            input({ [DataRetentionKey.Members]: 24 }),
        );
        expect(
            selectMemberDecisionsToRecord(decisions, executeAt).map((d) => [
                d.action,
                d.key,
                d.heldBy,
            ]),
        ).toEqual([[DataRetentionAction.DeleteUnregistered, null, []]]);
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
