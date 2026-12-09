import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { Group, Member, Organization, Platform, Registration } from '@stamhoofd/models';
import type {
    DataRetentionContext,
    DataRetentionTermLookup,
    Platform as PlatformStruct,
    RecordCategory,
} from '@stamhoofd/structures';
import {
    addDataRetentionMonths,
    buildDataRetentionContext,
    DATA_RETENTION_FEATURE_FLAG,
    DATA_RETENTION_UNREGISTERED_MEMBER_MONTHS,
    DataRetentionAction,
    DataRetentionHoldReason,
    DataRetentionKey,
    DataRetentionMemberField,
    DataRetentionObjectType,
    DataRetentionPlannedFields,
    getDataRetentionMemberFieldKey,
    getDataRetentionRecordCategoryKey,
    getDataRetentionRecordKey,
    getDataRetentionTerm,
    getDataRetentionTermName,
    getOwnDataRetentionTerm,
    OrganizationRecordsConfiguration,
} from '@stamhoofd/structures';

import type { MemberRetentionFacts } from './DataRetentionFactsLoader.js';
import { DataRetentionFactsLoader } from './DataRetentionFactsLoader.js';
import { DataRetentionMemberAnonymizer } from './DataRetentionMemberAnonymizer.js';
import { DataRetentionMemberDeleter } from './DataRetentionMemberDeleter.js';
import { DataRetentionMemberFieldEraser } from './DataRetentionMemberFieldEraser.js';
import { hasMemberFieldData } from './DataRetentionMemberFields.js';
import type { DataRetentionMemberData } from './DataRetentionMemberTermStart.js';
import { doesRecordsConfigurationAsk, getMemberDataTermStart } from './DataRetentionMemberTermStart.js';
import type { DataRetentionDecision, DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { isDecisionDue } from './DataRetentionPlanner.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';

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
    memberRecordCategories: RecordCategory[];
    /**
     * Record categories of a group whose answers are stored on the registration (settings.recordCategories).
     */
    getRegistrationRecordCategories: (groupId: string) => RecordCategory[];
    /**
     * The records configuration that applies to registrations for this group, or null when the group is gone.
     */
    getGroupRecordsConfiguration: (groupId: string) => OrganizationRecordsConfiguration | null;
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

    // The end of the last registration, or when the member was created
    const memberStart = getMemberDataTermStart({
        createdAt: facts.createdAt,
        registrations: facts.registrations,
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

    const unregistered = {
        ...base,
        action: DataRetentionAction.DeleteUnregistered,
        key: null,
        keyName: null,
        fields: null,
        termMonths: DATA_RETENTION_UNREGISTERED_MEMBER_MONTHS,
    };
    if (facts.registrations.length === 0) {
        decide({ ...unregistered, startAt: facts.createdAt }, () =>
            getMemberHolds(facts, input.now, true),
        );
    } else {
        // Never due anymore, but tells why a planned deletion is cancelled: the member registered since
        decisions.push({ ...unregistered, startAt: memberStart, dueAt: null, heldBy: [] });
    }

    decide(
        {
            ...base,
            action: DataRetentionAction.Delete,
            key: DataRetentionKey.MemberDeletion,
            keyName: null,
            fields: null,
            termMonths: getDataRetentionTerm(
                DataRetentionKey.MemberDeletion,
                input.lookup,
                input.context,
            ),
            startAt: memberStart,
        },
        () => getMemberHolds(facts, input.now, true),
    );

    if (facts.anonymizedAt) {
        // Anonymizing already erased everything else
        return decisions;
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
        () => getMemberHolds(facts, input.now, false),
    );

    // Faster erasing is never held: a running registration that asks for the data keeps the term from starting
    const eraseMemberData = (key: string, data: DataRetentionMemberData, recordIds: string[]) => {
        decide(
            {
                ...base,
                action: DataRetentionAction.EraseData,
                key,
                keyName: getDataRetentionTermName(key, input.context),
                fields: DataRetentionPlannedFields.create({
                    field: 'field' in data ? data.field : null,
                    recordIds,
                }),
                termMonths: getDataRetentionTerm(key, input.lookup, input.context),
                startAt: getMemberDataTermStart({
                    createdAt: facts.createdAt,
                    registrations: facts.registrations,
                    isAskedByGroup: (groupId) => {
                        const config = input.getGroupRecordsConfiguration(groupId);
                        return !!config && doesRecordsConfigurationAsk(config, data);
                    },
                }),
            },
            () => [],
        );
    };

    for (const field of Object.values(DataRetentionMemberField)) {
        const key = getDataRetentionMemberFieldKey(field);
        if (getOwnDataRetentionTerm(key, input.lookup) !== null) {
            eraseMemberData(key, { field }, []);
        }
    }

    forEachKeyWithOwnTerm(input.memberRecordCategories, input.lookup, (key, data, recordIds) =>
        eraseMemberData(key, data, recordIds),
    );

    for (const registration of facts.registrations) {
        forEachKeyWithOwnTerm(
            input.getRegistrationRecordCategories(registration.groupId),
            input.lookup,
            (key, _, recordIds) => {
                decide(
                    {
                        objectType: DataRetentionObjectType.Registration,
                        objectId: registration.id,
                        organizationId: input.planOrganizationId,
                        action: DataRetentionAction.EraseData,
                        key,
                        keyName: getDataRetentionTermName(key, input.context),
                        fields: DataRetentionPlannedFields.create({ recordIds }),
                        termMonths: getDataRetentionTerm(key, input.lookup, input.context),
                        // The answers belong to this registration only
                        startAt: registration.endDate,
                    },
                    () => [],
                );
            },
        );
    }

    return decisions;
}

/**
 * Calls back once per record category or record that has its own term, with the records it holds.
 */
function forEachKeyWithOwnTerm(
    categories: RecordCategory[],
    lookup: DataRetentionTermLookup,
    callback: (key: string, data: DataRetentionMemberData, recordIds: string[]) => void,
) {
    const seen = new Set<string>();
    const visit = (category: RecordCategory) => {
        const key = getDataRetentionRecordCategoryKey(category.id);
        if (!seen.has(key)) {
            seen.add(key);
            if (getOwnDataRetentionTerm(key, lookup) !== null) {
                callback(
                    key,
                    { recordCategoryId: category.id },
                    category.getAllRecords().map((record) => record.id),
                );
            }
        }
        for (const record of category.records) {
            const recordKey = getDataRetentionRecordKey(record.id);
            if (!seen.has(recordKey)) {
                seen.add(recordKey);
                if (getOwnDataRetentionTerm(recordKey, lookup) !== null) {
                    callback(recordKey, { recordId: record.id }, [record.id]);
                }
            }
        }
        category.childCategories.forEach(visit);
    };
    categories.forEach(visit);
}

/**
 * What keeps a member from being anonymized or deleted. A running registration needs no hold:
 * the term only starts at the end of the last registration.
 */
export function getMemberHolds(
    facts: MemberRetentionFacts,
    now: Date,
    forDeletion: boolean,
): DataRetentionHoldReason[] {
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
    if (forDeletion && facts.memberships.some((membership) => !membership.isCharged)) {
        holds.push(DataRetentionHoldReason.UnchargedMembership);
    }
    return holds;
}

/**
 * The decisions of one member that go in the plan. Deleting includes anonymizing, and anonymizing erases all data
 * (also the answers on registrations), so those are left out when they would run anyway.
 * Held decisions are kept, so administrators can see what is kept, but only the strongest one.
 */
export function selectMemberDecisionsToRecord(
    decisions: DataRetentionDecision[],
    executeAt: Date,
): DataRetentionDecision[] {
    const due = decisions.filter((decision) => isDecisionDue(decision, executeAt));
    const isDeletion = (decision: DataRetentionDecision) =>
        decision.action === DataRetentionAction.Delete ||
        decision.action === DataRetentionAction.DeleteUnregistered;

    const deletion = due.find((decision) => isDeletion(decision) && decision.heldBy.length === 0);
    if (deletion) {
        return [deletion];
    }

    const heldDeletion = due.find((decision) => isDeletion(decision));
    const anonymize = due.find((decision) => decision.action === DataRetentionAction.Anonymize);
    const erase = due.filter((decision) => decision.action === DataRetentionAction.EraseData);

    if (anonymize && anonymize.heldBy.length === 0) {
        return heldDeletion ? [anonymize, heldDeletion] : [anonymize];
    }

    const held = heldDeletion ?? anonymize;
    return held ? [held, ...erase] : erase;
}

/**
 * Plans members, and the answers to record categories of groups that are stored on their registrations.
 * Create one per call of the cron or per request: it caches groups and organizations.
 */
export class DataRetentionMemberPlanner implements DataRetentionObjectPlanner {
    readonly objectTypes = [DataRetentionObjectType.Member, DataRetentionObjectType.Registration];

    private readonly groups = new Map<string, Group | null>();
    private readonly organizations = new Map<string, Organization | null>();
    private readonly recordsConfigurations = new Map<string, OrganizationRecordsConfiguration | null>();

    private constructor(
        private readonly loader: DataRetentionFactsLoader,
        private readonly terms: DataRetentionTerms,
        private readonly platform: PlatformStruct,
        /**
         * In userMode organization, only organizations that turned data retention on. Undefined for all members.
         */
        private readonly organizationIds: string[] | undefined,
    ) {}

    static async create(): Promise<DataRetentionMemberPlanner> {
        return new DataRetentionMemberPlanner(
            await DataRetentionFactsLoader.create(),
            await DataRetentionTerms.load(),
            await Platform.getSharedStruct(),
            STAMHOOFD.userMode === 'organization' ? await loadEnabledOrganizationIds() : undefined,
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

    async execute(item: DataRetentionPlannedItem, fields: DataRetentionPlannedFields | null) {
        if (item.objectType === DataRetentionObjectType.Registration) {
            await DataRetentionMemberFieldEraser.eraseRegistrationAnswers(
                item.objectId,
                fields?.recordIds ?? [],
            );
            return;
        }

        switch (item.action) {
            case DataRetentionAction.Anonymize:
                await DataRetentionMemberAnonymizer.anonymize(item.objectId);
                return;
            case DataRetentionAction.Delete:
            case DataRetentionAction.DeleteUnregistered:
                await DataRetentionMemberDeleter.delete(item.objectId);
                return;
            case DataRetentionAction.EraseData:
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

        const byMember = new Map<string, DataRetentionDecision[]>();
        for (const facts of factsList) {
            const planOrganizationId = getMemberPlanOrganizationId(facts);
            if (planOrganizationId === undefined) {
                continue;
            }
            byMember.set(
                facts.id,
                planMember(facts, this.buildInput(facts, planOrganizationId, executeAt, now)),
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
    ): MemberPlanInput {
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

        return {
            planOrganizationId,
            lookup: this.terms.getMemberLookup(planOrganizationId),
            context: buildDataRetentionContext({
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
            }),
            memberRecordCategories: [
                ...platformCategories,
                ...organizationCategories,
                ...groups.flatMap((group) => group.settings.recordsConfiguration.recordCategories),
            ],
            getRegistrationRecordCategories: (groupId) => {
                const group = this.groups.get(groupId);
                return group && group.deletedAt === null ? group.settings.recordCategories : [];
            },
            getGroupRecordsConfiguration: (groupId) => this.getGroupRecordsConfiguration(groupId),
            executeAt,
            now,
        };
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
            ...new Set(factsList.flatMap((facts) => facts.registrations.map((r) => r.groupId))),
        ].filter((id) => !this.groups.has(id));
        if (groupIds.length > 0) {
            const groups = await Group.select().where('id', groupIds).fetch();
            for (const id of groupIds) {
                this.groups.set(id, groups.find((group) => group.id === id) ?? null);
            }
        }

        const organizationIds = [
            ...new Set([
                ...factsList.flatMap((facts) => (facts.organizationId ? [facts.organizationId] : [])),
                ...factsList.flatMap((facts) => facts.registrations.map((r) => r.organizationId)),
                ...[...this.groups.values()].flatMap((group) => (group ? [group.organizationId] : [])),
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
 * Within a platform, members are in the plan of the platform. In userMode organization, in the plan of their organization.
 * Undefined when the member is in no plan.
 */
function getMemberPlanOrganizationId(facts: MemberRetentionFacts): string | null | undefined {
    if (STAMHOOFD.userMode === 'platform') {
        return null;
    }
    return facts.organizationId ?? undefined;
}

async function loadEnabledOrganizationIds(): Promise<string[]> {
    const organizations = await Organization.select('id', 'privateMeta').fetch();
    return organizations
        .filter((organization) =>
            organization.privateMeta.featureFlags.includes(DATA_RETENTION_FEATURE_FLAG),
        )
        .map((organization) => organization.id);
}
