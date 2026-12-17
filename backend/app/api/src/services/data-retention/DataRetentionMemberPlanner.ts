import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import {
    Event,
    Group,
    Member,
    Organization,
    Registration,
    RegistrationPeriod,
} from '@stamhoofd/models';
import type {
    DataRetentionContext,
    DataRetentionTermLookup,
    Platform as PlatformStruct,
    RecordCategory,
} from '@stamhoofd/structures';
import {
    addDataRetentionMonths,
    buildDataRetentionContext,
    DATA_RETENTION_UNREGISTERED_MEMBER_MONTHS,
    DataRetentionAction,
    DataRetentionHoldReason,
    DataRetentionKey,
    DataRetentionMemberField,
    DataRetentionObjectType,
    DataRetentionPlannedFields,
    DataRetentionTermStart,
    getDataRetentionEventTypeKey,
    getDataRetentionMemberFieldKey,
    getDataRetentionRecordCategoryKey,
    getDataRetentionRecordKey,
    getDataRetentionTerm,
    getDataRetentionTermName,
    getOwnDataRetentionTerm,
    getReviewedDataRetentionTerm,
    GroupType,
    isKnownDataRetentionKey,
    OrganizationRecordsConfiguration,
} from '@stamhoofd/structures';

import type { DeletionLogBatch, DeletionLogRef, DeletionLogType } from '../DeletionLogService.js';
import type { MemberRetentionFacts } from './DataRetentionFactsLoader.js';
import { DataRetentionFactsLoader } from './DataRetentionFactsLoader.js';
import { DataRetentionMemberAnonymizer } from './DataRetentionMemberAnonymizer.js';
import { DataRetentionMemberDeleter } from './DataRetentionMemberDeleter.js';
import { DataRetentionMemberFieldEraser } from './DataRetentionMemberFieldEraser.js';
import type { DataRetentionPlannerSources } from './DataRetentionPlannerSources.js';
import { hasMemberFieldData } from './DataRetentionMemberFields.js';
import type { DataRetentionMemberData } from './DataRetentionMemberTermStart.js';
import {
    doesRecordsConfigurationAsk,
    getMemberDataTermStart,
    getMemberFieldReviewTimeTypes,
    getReviewedTermStart,
} from './DataRetentionMemberTermStart.js';
import type { DataRetentionDecision, DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { DataRetentionRegistrationAnonymizer } from './DataRetentionRegistrationAnonymizer.js';
import { DataRetentionRegistrationDeleter } from './DataRetentionRegistrationDeleter.js';
import { isDecisionDue } from './DataRetentionPlanner.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';

/**
 * Record categories with the terms of their owner: the platform or the organization of the categories. Ids are chosen
 * by the client, so the terms of another organization with the same id must not apply.
 */
export type OwnedRecordCategories = {
    categories: RecordCategory[];
    lookup: DataRetentionTermLookup;
};

/**
 * What planMember needs besides the facts of the member. Built per member by DataRetentionMemberPlanner.
 */
export type MemberPlanInput = {
    /**
     * The level whose plan the member is in: null for the platform.
     */
    planOrganizationId: string | null;
    lookup: DataRetentionTermLookup;
    context: DataRetentionContext;
    /**
     * Record categories whose answers are stored on the member: of the platform, the organizations and recordsConfiguration of the groups.
     */
    memberRecordCategories: OwnedRecordCategories[];
    /**
     * Record categories of a group whose answers are stored on the registration (settings.recordCategories).
     */
    getRegistrationRecordCategories: (groupId: string) => OwnedRecordCategories;
    /**
     * The records configuration that applies to registrations for this group, or null when the group is gone.
     */
    getGroupRecordsConfiguration: (groupId: string) => OrganizationRecordsConfiguration | null;
    /**
     * The key of the term of registrations for this group: a type of event, events, waiting lists or all registrations.
     */
    getRegistrationTermKey: (groupId: string) => string;
    /**
     * Whether a question still exists anywhere (DataRetentionExistingRecords).
     */
    isExistingRecord: (recordId: string) => boolean;
    /**
     * Whether the working year is locked. Always true in userMode organization: see DataRetentionHoldReason.PeriodNotLocked.
     */
    isPeriodLocked: (periodId: string) => boolean;
    executeAt: Date;
    now: Date;
};

/**
 * Everything the terms say about one member, also what is not due yet (needed to tell why a planned item is not executed anymore).
 * Does not check whether the data is still there: see DataRetentionMemberPlanner.
 */
export function planMember(
    facts: MemberRetentionFacts,
    input: MemberPlanInput,
): DataRetentionDecision[] {
    const decisions: DataRetentionDecision[] = [];
    const base = {
        objectType: DataRetentionObjectType.Member,
        objectId: facts.id,
        organizationId: input.planOrganizationId,
    };

    // Registrations that data retention deleted still count, so deleting old registrations never makes a member's terms start sooner
    const termRegistrations = facts.lastDeletedRegistrationEndAt
        ? [...facts.registrations, { groupId: '', endDate: facts.lastDeletedRegistrationEndAt }]
        : facts.registrations;

    // The end of the last registration or platform membership, or when the member was created.
    // A membership is a reason to keep the member, just like a registration.
    const memberStart = getMemberDataTermStart({
        createdAt: facts.createdAt,
        registrations: [
            ...termRegistrations,
            ...facts.memberships.map((membership) => ({
                groupId: '',
                endDate: membership.endDate,
            })),
        ],
        isAskedByGroup: () => false,
    });

    const decide = (
        decision: Omit<DataRetentionDecision, 'dueAt' | 'heldBy'>,
        getHolds: () => DataRetentionHoldReason[],
    ) => {
        const dueAt =
            decision.termMonths === null
                ? null
                : addDataRetentionMonths(decision.startAt, decision.termMonths);
        const due = dueAt !== null && dueAt <= input.executeAt;
        decisions.push({ ...decision, dueAt, heldBy: due ? getHolds() : [] });
    };

    /**
     * With a term after last checked, the term that passes first applies. getReviewedStart is only called when there is one.
     */
    const withReviewedTerm = (
        decision: Omit<DataRetentionDecision, 'dueAt' | 'heldBy'>,
        reviewedMonths: number | null,
        getReviewedStart: () => Date,
    ): Omit<DataRetentionDecision, 'dueAt' | 'heldBy'> => {
        if (reviewedMonths === null) {
            return decision;
        }
        const reviewedStartAt = getReviewedStart();
        const usualDueAt =
            decision.termMonths === null
                ? null
                : addDataRetentionMonths(decision.startAt, decision.termMonths);
        if (
            usualDueAt !== null &&
            usualDueAt <= addDataRetentionMonths(reviewedStartAt, reviewedMonths)
        ) {
            return { ...decision, reviewedStartAt };
        }
        return {
            ...decision,
            termMonths: reviewedMonths,
            startAt: reviewedStartAt,
            termStart: DataRetentionTermStart.Reviewed,
            reviewedStartAt,
        };
    };

    // A member with a platform membership or a document is anonymized instead of deleted: those stay, linked to the
    // anonymized member. A platform membership is also a reason to keep the member: the term of members applies to it.
    const keepsMember = facts.memberships.length > 0 || facts.hasDocument;
    const unregistered = {
        ...base,
        action: keepsMember
            ? DataRetentionAction.Anonymize
            : DataRetentionAction.DeleteUnregistered,
        key: null,
        keyName: null,
        fields: null,
        termMonths: DATA_RETENTION_UNREGISTERED_MEMBER_MONTHS,
    };
    if (termRegistrations.length > 0) {
        // Never due anymore, but tells why a planned item is cancelled: the member registered since
        decisions.push({ ...unregistered, startAt: memberStart, dueAt: null, heldBy: [] });
    } else if (facts.memberships.length > 0) {
        // Never due anymore, but tells why a planned item is cancelled: plans made before anonymized these members
        // after 6 months, now the (longer) term of members applies
        decisions.push({
            ...unregistered,
            termMonths: getDataRetentionTerm(DataRetentionKey.Members, input.lookup, input.context),
            startAt: memberStart,
            dueAt: null,
            heldBy: [],
        });
    } else if (!(keepsMember && facts.anonymizedAt)) {
        decide({ ...unregistered, startAt: facts.createdAt }, () =>
            getMemberHolds(facts, input.now),
        );
    }

    if (facts.anonymizedAt) {
        // Anonymizing already erased everything else, and gave each registration its own anonymized member
        return decisions;
    }

    // A registration moves to its own anonymized member, so it still counts in its group.
    // One that was never completed counts nowhere, so it is deleted.
    const planRegistration = (
        registration: { id: string; groupId: string },
        startAt: Date,
        action: DataRetentionAction,
        getHolds: () => DataRetentionHoldReason[],
    ) => {
        const key = input.getRegistrationTermKey(registration.groupId);
        decide(
            {
                objectType: DataRetentionObjectType.Registration,
                objectId: registration.id,
                organizationId: input.planOrganizationId,
                action,
                key,
                keyName: getDataRetentionTermName(key, input.context),
                fields: null,
                termMonths: getDataRetentionTerm(key, input.lookup, input.context),
                startAt,
            },
            getHolds,
        );
    };
    for (const registration of facts.registrations) {
        planRegistration(registration, registration.endDate, DataRetentionAction.Anonymize, () =>
            input.isPeriodLocked(registration.periodId)
                ? []
                : [DataRetentionHoldReason.PeriodNotLocked],
        );
    }
    for (const registration of facts.incompleteRegistrations) {
        // Counts in no group, so it never changes the statistics
        planRegistration(
            registration,
            registration.createdAt,
            DataRetentionAction.Delete,
            () => [],
        );
    }

    decide(
        {
            ...base,
            action: DataRetentionAction.Anonymize,
            key: DataRetentionKey.Members,
            keyName: null,
            fields: null,
            termMonths: getDataRetentionTerm(DataRetentionKey.Members, input.lookup, input.context),
            startAt: memberStart,
        },
        () => [
            ...getMemberHolds(facts, input.now),
            ...(facts.registrations.some(
                (registration) => !input.isPeriodLocked(registration.periodId),
            )
                ? [DataRetentionHoldReason.PeriodNotLocked]
                : []),
        ],
    );

    // Faster erasing is never held: a running registration that asks for the data keeps the term from starting
    const eraseMemberData = (
        key: string,
        data: DataRetentionMemberData,
        recordIds: string[],
        lookup: DataRetentionTermLookup,
    ) => {
        const getReviewedStart = () =>
            'field' in data
                ? getReviewedTermStart(
                      getMemberFieldReviewTimeTypes(data.field).map((type) =>
                          facts.reviewTimes.get(type),
                      ),
                      facts.createdAt,
                  )
                : getReviewedTermStart(
                      recordIds.map((id) => facts.answerReviewDates.get(id)),
                      facts.createdAt,
                  );
        decide(
            withReviewedTerm(
                {
                    ...base,
                    action: DataRetentionAction.EraseData,
                    key,
                    keyName: getDataRetentionTermName(key, input.context),
                    fields: DataRetentionPlannedFields.create({
                        field: 'field' in data ? data.field : null,
                        recordIds,
                    }),
                    termMonths: getDataRetentionTerm(key, lookup, input.context),
                    startAt: getMemberDataTermStart({
                        createdAt: facts.createdAt,
                        registrations: termRegistrations,
                        isAskedByGroup: (groupId) => {
                            const config = input.getGroupRecordsConfiguration(groupId);
                            return !!config && doesRecordsConfigurationAsk(config, data);
                        },
                    }),
                },
                getReviewedDataRetentionTerm(key, lookup),
                getReviewedStart,
            ),
            () => [],
        );
    };

    for (const field of Object.values(DataRetentionMemberField)) {
        const key = getDataRetentionMemberFieldKey(field);
        if (getOwnDataRetentionTerm(key, input.lookup) !== null) {
            eraseMemberData(key, { field }, [], input.lookup);
        }
    }

    forEachKeyWithOwnTerm(input.memberRecordCategories, eraseMemberData);

    // Answers to questions that were deleted are erased in the next plan, without a term
    const eraseDeletedAnswers = (
        objectType: DataRetentionObjectType,
        objectId: string,
        answerIds: string[],
    ) => {
        const recordIds = answerIds.filter((id) => !input.isExistingRecord(id));
        if (recordIds.length === 0) {
            return;
        }
        decide(
            {
                objectType,
                objectId,
                organizationId: input.planOrganizationId,
                action: DataRetentionAction.EraseDeletedAnswers,
                key: null,
                keyName: null,
                fields: DataRetentionPlannedFields.create({ recordIds }),
                termMonths: 0,
                // Due in every plan, also when it is checked again after the plan ran
                startAt: input.executeAt,
            },
            () => [],
        );
    };
    eraseDeletedAnswers(DataRetentionObjectType.Member, facts.id, facts.answerIds);
    for (const registration of [...facts.registrations, ...facts.incompleteRegistrations]) {
        eraseDeletedAnswers(
            DataRetentionObjectType.Registration,
            registration.id,
            registration.answerIds,
        );
    }

    for (const registration of facts.registrations) {
        forEachKeyWithOwnTerm(
            [input.getRegistrationRecordCategories(registration.groupId)],
            (key, _, recordIds, lookup) => {
                decide(
                    withReviewedTerm(
                        {
                            objectType: DataRetentionObjectType.Registration,
                            objectId: registration.id,
                            organizationId: input.planOrganizationId,
                            action: DataRetentionAction.EraseData,
                            key,
                            keyName: getDataRetentionTermName(key, input.context),
                            fields: DataRetentionPlannedFields.create({ recordIds }),
                            termMonths: getDataRetentionTerm(key, lookup, input.context),
                            // The answers belong to this registration only
                            startAt: registration.endDate,
                        },
                        getReviewedDataRetentionTerm(key, lookup),
                        () =>
                            getReviewedTermStart(
                                recordIds.map((id) => registration.answerReviewDates.get(id)),
                                // Answers without a date were given when registering
                                registration.registeredAt,
                            ),
                    ),
                    () => [],
                );
            },
        );
    }

    return decisions;
}

/**
 * Calls back once per record category or record that has its own term in the terms of its owner, with the records it
 * holds. When owners use the same id and both have a term for it, only the first is used.
 */
function forEachKeyWithOwnTerm(
    owned: OwnedRecordCategories[],
    callback: (
        key: string,
        data: DataRetentionMemberData,
        recordIds: string[],
        lookup: DataRetentionTermLookup,
    ) => void,
) {
    const used = new Set<string>();
    const visit = (category: RecordCategory, lookup: DataRetentionTermLookup) => {
        const key = getDataRetentionRecordCategoryKey(category.id);
        if (!used.has(key) && getOwnDataRetentionTerm(key, lookup) !== null) {
            used.add(key);
            callback(
                key,
                { recordCategoryId: category.id },
                category.getAllRecords().map((record) => record.id),
                lookup,
            );
        }
        for (const record of category.records) {
            const recordKey = getDataRetentionRecordKey(record.id);
            if (!used.has(recordKey) && getOwnDataRetentionTerm(recordKey, lookup) !== null) {
                used.add(recordKey);
                callback(recordKey, { recordId: record.id }, [record.id], lookup);
            }
        }
        for (const child of category.childCategories) {
            visit(child, lookup);
        }
    };
    for (const { categories, lookup } of owned) {
        for (const category of categories) {
            visit(category, lookup);
        }
    }
}

/**
 * What keeps a member from being anonymized or deleted. A running registration needs no hold:
 * the term only starts at the end of the last registration.
 */
export function getMemberHolds(facts: MemberRetentionFacts, now: Date): DataRetentionHoldReason[] {
    const holds: DataRetentionHoldReason[] = [];
    if (facts.hasActiveResponsibility) {
        holds.push(DataRetentionHoldReason.ActiveResponsibility);
    }
    if (facts.memberships.some((membership) => membership.endDate >= now)) {
        holds.push(DataRetentionHoldReason.ActiveMembership);
    }
    if (facts.hasAdminAccount) {
        holds.push(DataRetentionHoldReason.AdminAccount);
    }
    if (facts.hasOpenBalance) {
        holds.push(DataRetentionHoldReason.OpenBalance);
    }
    // MembershipCharger calculates the price from the data of the member when it charges
    if (facts.memberships.some((membership) => !membership.isCharged)) {
        holds.push(DataRetentionHoldReason.UnchargedMembership);
    }
    return holds;
}

/**
 * The decisions of one member that go in the plan. Deleting includes anonymizing, and anonymizing erases all data
 * (also the answers on registrations) and moves each registration to its own anonymized member, so those are left out
 * when they would run anyway. Anonymizing or deleting a registration includes erasing its answers.
 * Held decisions are kept, so administrators can see what is kept, but only the strongest one.
 */
export function selectMemberDecisionsToRecord(
    decisions: DataRetentionDecision[],
    executeAt: Date,
): DataRetentionDecision[] {
    const due = decisions.filter((decision) => isDecisionDue(decision, executeAt));
    const isMemberDeletion = (decision: DataRetentionDecision) =>
        decision.objectType === DataRetentionObjectType.Member &&
        decision.action === DataRetentionAction.DeleteUnregistered;

    const deletion = due.find(
        (decision) => isMemberDeletion(decision) && decision.heldBy.length === 0,
    );
    if (deletion) {
        return [deletion];
    }

    const registrationAnonymizations = due.filter(
        (decision) =>
            decision.objectType === DataRetentionObjectType.Registration &&
            (decision.action === DataRetentionAction.Anonymize ||
                decision.action === DataRetentionAction.Delete),
    );
    const anonymizedRegistrationIds = new Set(
        registrationAnonymizations.map((decision) => decision.objectId),
    );

    const heldDeletion = due.find((decision) => isMemberDeletion(decision));
    const anonymize = due.find(
        (decision) =>
            decision.objectType === DataRetentionObjectType.Member &&
            decision.action === DataRetentionAction.Anonymize,
    );
    const erase = due.filter(
        (decision) =>
            (decision.action === DataRetentionAction.EraseData ||
                decision.action === DataRetentionAction.EraseDeletedAnswers) &&
            !(
                decision.objectType === DataRetentionObjectType.Registration &&
                anonymizedRegistrationIds.has(decision.objectId)
            ),
    );

    // Anonymizing the member also moves each registration to its own anonymized member
    if (anonymize && anonymize.heldBy.length === 0) {
        return [anonymize];
    }

    const held = heldDeletion ?? anonymize;
    return [...(held ? [held] : []), ...registrationAnonymizations, ...erase];
}

/**
 * Plans members, and the answers to record categories of groups that are stored on their registrations.
 * Create one per call of the cron or per request: it caches groups and organizations.
 */
export class DataRetentionMemberPlanner implements DataRetentionObjectPlanner {
    readonly name = 'Member';
    readonly objectTypes = [DataRetentionObjectType.Member, DataRetentionObjectType.Registration];

    private readonly groups = new Map<string, Group | null>();
    /**
     * The type of event (typeId) of the event of a group, or null when the group is not the group of an event.
     */
    private readonly eventTypeIds = new Map<string, string | null>();
    private readonly organizations = new Map<string, Organization | null>();
    /**
     * Whether each working year is locked. Only loaded in userMode platform.
     */
    private readonly lockedPeriods = new Map<string, boolean>();
    private readonly recordsConfigurations = new Map<
        string,
        OrganizationRecordsConfiguration | null
    >();

    private constructor(
        private readonly loader: DataRetentionFactsLoader,
        private readonly sources: DataRetentionPlannerSources,
        private readonly terms: DataRetentionTerms,
        private readonly platform: PlatformStruct,
        /**
         * In userMode organization, only organizations that turned data retention on. Undefined for all members.
         */
        private readonly organizationIds: string[] | undefined,
    ) {}

    static create(sources: DataRetentionPlannerSources): DataRetentionMemberPlanner {
        return new DataRetentionMemberPlanner(
            DataRetentionFactsLoader.create({
                periods: sources.periods,
                reviewDates: sources.terms.hasReviewedTerms,
            }),
            sources,
            sources.terms,
            sources.platform,
            sources.organizationIds,
        );
    }

    async planBatch(
        cursor: string | null,
        { executeAt, now, limit }: { executeAt: Date; now: Date; limit: number },
    ) {
        const batch = await this.loader.loadMemberBatch(cursor, limit, now, this.organizationIds);
        if (!batch) {
            return null;
        }
        const byMember = await this.evaluateMembers(batch.facts, executeAt, now);
        return {
            cursor: batch.lastId,
            decisions: [...byMember.values()].flatMap((decisions) =>
                selectMemberDecisionsToRecord(decisions, executeAt),
            ),
        };
    }

    async evaluate(
        items: DataRetentionPlannedItem[],
        { executeAt, now }: { executeAt: Date; now: Date },
    ) {
        const memberIds = new Set(
            items
                .filter((item) => item.objectType === DataRetentionObjectType.Member)
                .map((item) => item.objectId),
        );
        const registrationIds = items
            .filter((item) => item.objectType === DataRetentionObjectType.Registration)
            .map((item) => item.objectId);
        if (registrationIds.length > 0) {
            for (const registration of await Registration.select('id', 'memberId')
                .where('id', registrationIds)
                .fetch()) {
                memberIds.add(registration.memberId);
            }
        }

        const facts = await this.loader.loadMembersByIds([...memberIds], now);
        return [...(await this.evaluateMembers(facts, executeAt, now)).values()].flat();
    }

    getDeletionLogEntries(item: DataRetentionPlannedItem): DeletionLogRef[] {
        const type = getMemberDeletionLogType(item);
        return type ? [{ type, id: item.objectId }] : [];
    }

    async execute(
        item: DataRetentionPlannedItem,
        fields: DataRetentionPlannedFields | null,
        { log }: { log: DeletionLogBatch },
    ) {
        if (item.objectType === DataRetentionObjectType.Registration) {
            if (item.action === DataRetentionAction.Anonymize) {
                await DataRetentionRegistrationAnonymizer.anonymize(item.objectId, { log });
                return;
            }
            if (item.action === DataRetentionAction.Delete) {
                await DataRetentionRegistrationDeleter.delete(item.objectId, { log });
                return;
            }
            await DataRetentionMemberFieldEraser.eraseRegistrationAnswers(
                item.objectId,
                fields?.recordIds ?? [],
            );
            return;
        }

        switch (item.action) {
            case DataRetentionAction.Anonymize:
                await DataRetentionMemberAnonymizer.anonymize(item.objectId, { log });
                return;
            case DataRetentionAction.DeleteUnregistered:
                await DataRetentionMemberDeleter.delete(item.objectId, { log });
                return;
            case DataRetentionAction.EraseData:
            case DataRetentionAction.EraseDeletedAnswers:
                await DataRetentionMemberFieldEraser.eraseMemberData(item.objectId, {
                    fields: fields?.field ? [fields.field] : [],
                    recordIds: fields?.recordIds ?? [],
                });
                return;
        }
    }

    /**
     * All decisions per member, without due data that is already gone.
     */
    private async evaluateMembers(
        factsList: MemberRetentionFacts[],
        executeAt: Date,
        now: Date,
    ): Promise<Map<string, DataRetentionDecision[]>> {
        await this.loadGroupsAndOrganizations(factsList);
        const existingRecords = await this.sources.getExistingRecords();

        const byMember = new Map<string, DataRetentionDecision[]>();
        for (const facts of factsList) {
            const planOrganizationId = getMemberPlanOrganizationId(facts);
            if (planOrganizationId === undefined) {
                continue;
            }
            byMember.set(
                facts.id,
                planMember(facts, {
                    ...this.buildInput(facts, planOrganizationId, executeAt, now),
                    isExistingRecord: (id) => existingRecords.has(id),
                }),
            );
        }

        await this.removeMissingData(byMember, executeAt);
        return byMember;
    }

    private buildInput(
        facts: MemberRetentionFacts,
        planOrganizationId: string | null,
        executeAt: Date,
        now: Date,
    ): Omit<MemberPlanInput, 'isExistingRecord'> {
        const organizations = [
            ...new Set([
                ...(facts.organizationId ? [facts.organizationId] : []),
                ...facts.registrations.map((registration) => registration.organizationId),
            ]),
        ]
            .map((id) => this.organizations.get(id))
            .filter((organization) => !!organization);
        const groups = [...new Set(facts.registrations.map((registration) => registration.groupId))]
            .map((id) => this.groups.get(id))
            .filter((group) => !!group && group.deletedAt === null) as Group[];

        const platformCategories =
            STAMHOOFD.userMode === 'platform'
                ? this.platform.config.recordsConfiguration.recordCategories
                : [];
        const organizationCategories = organizations.flatMap(
            (organization) => organization.meta.recordsConfiguration.recordCategories,
        );

        const context = buildDataRetentionContext({
            eventTypes: this.platform.config.eventTypes,
            platformCategories,
            organizationCategories,
            groups: groups.map((group) => ({
                recordCategories: [
                    ...group.settings.recordsConfiguration.recordCategories,
                    ...group.settings.recordCategories,
                ],
                // Only decides who sets a term, which the planner does not need
                isPlatformEvent: false,
            })),
        });

        const lookup = this.terms.getMemberLookup(planOrganizationId);
        const getOwnerLookup = (organizationId: string | null) =>
            this.terms.getRecordLookup(planOrganizationId, organizationId);

        return {
            planOrganizationId,
            lookup,
            context,
            memberRecordCategories: [
                { categories: platformCategories, lookup: getOwnerLookup(null) },
                ...organizations.map((organization) => ({
                    categories: organization.meta.recordsConfiguration.recordCategories,
                    lookup: getOwnerLookup(organization.id),
                })),
                ...groups.map((group) => ({
                    categories: group.settings.recordsConfiguration.recordCategories,
                    lookup: getOwnerLookup(group.organizationId),
                })),
            ],
            getRegistrationRecordCategories: (groupId) => {
                const group = this.groups.get(groupId);
                return group && group.deletedAt === null
                    ? {
                          categories: group.settings.recordCategories,
                          lookup: getOwnerLookup(group.organizationId),
                      }
                    : { categories: [], lookup };
            },
            getGroupRecordsConfiguration: (groupId) => this.getGroupRecordsConfiguration(groupId),
            getRegistrationTermKey: (groupId) => this.getRegistrationTermKey(groupId, context),
            // A working year that no longer exists cannot be locked anymore, so it holds nothing
            isPeriodLocked: (periodId) =>
                STAMHOOFD.userMode !== 'platform' || (this.lockedPeriods.get(periodId) ?? true),
            executeAt,
            now,
        };
    }

    private getRegistrationTermKey(groupId: string, context: DataRetentionContext): string {
        const eventTypeId = this.eventTypeIds.get(groupId);
        if (eventTypeId) {
            const key = getDataRetentionEventTypeKey(eventTypeId);
            if (isKnownDataRetentionKey(key, context)) {
                return key;
            }
        }
        const type = this.groups.get(groupId)?.type;
        if (typeof eventTypeId === 'string' || type === GroupType.EventRegistration) {
            return DataRetentionKey.Events;
        }
        if (type === GroupType.WaitingList) {
            return DataRetentionKey.WaitingLists;
        }
        return DataRetentionKey.Registrations;
    }

    private getGroupRecordsConfiguration(groupId: string): OrganizationRecordsConfiguration | null {
        if (this.recordsConfigurations.has(groupId)) {
            return this.recordsConfigurations.get(groupId)!;
        }
        const group = this.groups.get(groupId);
        let config: OrganizationRecordsConfiguration | null = null;
        if (group && group.deletedAt === null) {
            const organization = this.organizations.get(group.organizationId);
            config = OrganizationRecordsConfiguration.build({
                platform: this.platform,
                organization: organization?.getBaseStructure() ?? null,
                group: group.getStructure(),
                includeGroup: true,
            });
        }
        this.recordsConfigurations.set(groupId, config);
        return config;
    }

    private async loadGroupsAndOrganizations(factsList: MemberRetentionFacts[]) {
        const groupIds = [
            ...new Set(
                factsList.flatMap((facts) => [
                    ...facts.registrations.map((r) => r.groupId),
                    ...facts.incompleteRegistrations.map((r) => r.groupId),
                ]),
            ),
        ].filter((id) => !this.groups.has(id));
        if (groupIds.length > 0) {
            const groups = await Group.select().where('id', groupIds).fetch();
            for (const id of groupIds) {
                this.groups.set(id, groups.find((group) => group.id === id) ?? null);
            }
            const events = await Event.select('id', 'groupId', 'typeId')
                .where('groupId', groupIds)
                .fetch();
            for (const id of groupIds) {
                const event = events.find((e) => e.groupId === id);
                this.eventTypeIds.set(id, event ? event.typeId : null);
            }
        }

        if (STAMHOOFD.userMode === 'platform') {
            const periodIds = [
                ...new Set(
                    factsList.flatMap((facts) => facts.registrations.map((r) => r.periodId)),
                ),
            ].filter((id) => !this.lockedPeriods.has(id));
            if (periodIds.length > 0) {
                for (const period of await RegistrationPeriod.select('id', 'locked')
                    .where('id', periodIds)
                    .fetch()) {
                    this.lockedPeriods.set(period.id, period.locked);
                }
            }
        }

        const organizationIds = [
            ...new Set([
                ...factsList.flatMap((facts) =>
                    facts.organizationId ? [facts.organizationId] : [],
                ),
                ...factsList.flatMap((facts) => facts.registrations.map((r) => r.organizationId)),
                ...[...this.groups.values()].flatMap((group) =>
                    group ? [group.organizationId] : [],
                ),
            ]),
        ].filter((id) => !this.organizations.has(id));
        if (organizationIds.length > 0) {
            const organizations = await Organization.getByIDs(...organizationIds);
            for (const id of organizationIds) {
                this.organizations.set(
                    id,
                    organizations.find((organization) => organization.id === id) ?? null,
                );
            }
        }
    }

    /**
     * Leaves out due erasing of data that is not there (anymore), so the plan only counts members that have the data.
     */
    private async removeMissingData(
        byMember: Map<string, DataRetentionDecision[]>,
        executeAt: Date,
    ) {
        const toCheck = [...byMember.values()]
            .flat()
            .filter(
                (decision) =>
                    decision.action === DataRetentionAction.EraseData &&
                    isDecisionDue(decision, executeAt),
            );
        if (toCheck.length === 0) {
            return;
        }

        const memberIds = [
            ...new Set(
                toCheck
                    .filter((decision) => decision.objectType === DataRetentionObjectType.Member)
                    .map((decision) => decision.objectId),
            ),
        ];
        const registrationIds = [
            ...new Set(
                toCheck
                    .filter(
                        (decision) => decision.objectType === DataRetentionObjectType.Registration,
                    )
                    .map((decision) => decision.objectId),
            ),
        ];

        const members = new Map(
            memberIds.length
                ? (await Member.select('id', 'details').where('id', memberIds).fetch()).map((m) => [
                      m.id,
                      m,
                  ])
                : [],
        );
        const registrations = new Map(
            registrationIds.length
                ? (
                      await Registration.select('id', 'recordAnswers')
                          .where('id', registrationIds)
                          .fetch()
                  ).map((r) => [r.id, r])
                : [],
        );

        const missing = new Set<DataRetentionDecision>();
        for (const decision of toCheck) {
            const fields = decision.fields!;
            if (decision.objectType === DataRetentionObjectType.Member) {
                const details = members.get(decision.objectId)?.details;
                if (fields.field && (!details || !hasMemberFieldData(details, fields.field))) {
                    fields.field = null;
                }
                fields.recordIds = fields.recordIds.filter((id) => details?.recordAnswers.has(id));
            } else {
                const answers = registrations.get(decision.objectId)?.recordAnswers;
                fields.recordIds = fields.recordIds.filter((id) => answers?.has(id));
            }
            if (fields.field === null && fields.recordIds.length === 0) {
                missing.add(decision);
            }
        }

        for (const [memberId, decisions] of byMember) {
            byMember.set(
                memberId,
                decisions.filter((decision) => !missing.has(decision)),
            );
        }
    }
}

/**
 * Erasing fields and answers is not in the deletion log: only deleting and anonymizing.
 */
function getMemberDeletionLogType(item: DataRetentionPlannedItem): DeletionLogType | null {
    if (item.objectType === DataRetentionObjectType.Registration) {
        switch (item.action) {
            case DataRetentionAction.Anonymize:
                return 'anonymized-registration';
            case DataRetentionAction.Delete:
                return 'retention-deleted-registration';
            default:
                return null;
        }
    }
    switch (item.action) {
        case DataRetentionAction.Anonymize:
            return 'anonymized-member';
        case DataRetentionAction.DeleteUnregistered:
            return 'retention-deleted-member';
        default:
            return null;
    }
}

/**
 * Within a platform, members are in the plan of the platform. In userMode organization, in the plan of their organization.
 * Undefined when the member is in no plan.
 */
function getMemberPlanOrganizationId(facts: MemberRetentionFacts): string | null | undefined {
    if (STAMHOOFD.userMode === 'platform') {
        return null;
    }
    return facts.organizationId ?? undefined;
}
