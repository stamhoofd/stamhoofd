import {
    BalanceItem,
    Document,
    Member,
    MemberPlatformMembership,
    MemberResponsibilityRecord,
    Order,
    Registration,
    RegistrationPeriod,
    User,
} from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import {
    SQL,
    SQLAlias,
    SQLJsonExtract,
    SQLJsonKeys,
    SQLOrderBy,
    SQLSelectAs,
    SQLWhereSign,
} from '@stamhoofd/node-sql';
import type { ReviewTimeType } from '@stamhoofd/structures';
import { BalanceItemStatus, DocumentStatus } from '@stamhoofd/structures';

import { getOrderAnswerIds } from './DataRetentionOrderAnonymizer.js';

export type MemberRetentionFacts = {
    id: string;
    createdAt: Date;
    organizationId: string | null;
    anonymizedAt: Date | null;
    /**
     * The latest end of the registrations that data retention deleted.
     */
    lastDeletedRegistrationEndAt: Date | null;
    /**
     * Ids of the questions the member has an answer to (MemberDetails.recordAnswers).
     */
    answerIds: string[];
    /**
     * When the member or a parent last checked each step in the member portal (MemberDetails.reviewTimes).
     * Only loaded when a term after last checked exists (DataRetentionFactsLoader.create).
     */
    reviewTimes: Map<ReviewTimeType, Date>;
    /**
     * Per question: when the answer was last checked, or else last changed. Only loaded like reviewTimes.
     */
    answerReviewDates: Map<string, Date>;
    /**
     * Only registrations that were registered. The end date is the deactivation date when that is earlier,
     * and falls back to the end of the group or the period.
     */
    registrations: {
        id: string;
        groupId: string;
        organizationId: string;
        periodId: string;
        registeredAt: Date;
        endDate: Date;
        answerIds: string[];
        /**
         * Like answerReviewDates of the member, for the answers on the registration.
         */
        answerReviewDates: Map<string, Date>;
    }[];
    /**
     * Registrations that were never registered (e.g. an abandoned checkout). They do not count as a registration of the member.
     */
    incompleteRegistrations: {
        id: string;
        groupId: string;
        organizationId: string;
        createdAt: Date;
        answerIds: string[];
    }[];
    /**
     * Without deleted memberships.
     */
    memberships: { organizationId: string; periodId: string; endDate: Date; isCharged: boolean }[];
    /**
     * Without deleted documents.
     */
    hasDocument: boolean;
    hasActiveResponsibility: boolean;
    hasAdminAccount: boolean;
    hasOpenBalance: boolean;
};

const MEMBER_COLUMNS = [
    'id',
    'createdAt',
    'organizationId',
    'anonymizedAt',
    'lastDeletedRegistrationEndAt',
] as const;

const ORDER_COLUMNS = ['id', 'organizationId', 'webshopId', 'createdAt', 'anonymizedAt', 'data'] as const;

export type OrderRetentionFacts = {
    id: string;
    organizationId: string;
    webshopId: string;
    createdAt: Date;
    /**
     * The latest pickup moment or event date of the order, if any.
     */
    eventDate: Date | null;
    anonymizedAt: Date | null;
    hasOpenBalance: boolean;
    /**
     * Ids of the questions the order has an answer to, on the checkout and on the cart items.
     */
    answerIds: string[];
};

/**
 * An account, with what keeps it: accounts with administrator permissions, a linked member or an open balance are never deleted.
 */
export type AccountRetentionFacts = {
    id: string;
    organizationId: string | null;
    lastActiveAt: Date | null;
    createdAt: Date;
    hasAdminPermissions: boolean;
    hasLinkedMember: boolean;
    hasOpenBalance: boolean;
};

const ACCOUNT_COLUMNS = [
    'id',
    'organizationId',
    'memberId',
    'permissions',
    'lastActiveAt',
    'createdAt',
    'email',
    'verified',
] as const;

/**
 * Collects what data retention needs to know about members, orders and accounts, per batch, to avoid a query per object.
 * Only the columns that are used are selected, so large JSON columns (member details, group settings...) are not decoded.
 *
 * Create one per run: it keeps the end dates of groups between batches.
 *
 * Organizations, periods, members and orders are not filtered on the tenant, which is only
 * correct while registerTenantCron does not fan out over tenants (see the warning there).
 */
export class DataRetentionFactsLoader {
    private readonly groupEndDates = new Map<string, Date | null>();

    private constructor(
        private readonly periods: Map<string, { startDate: Date; endDate: Date }>,
        private readonly reviewDates: boolean,
    ) {}

    /**
     * reviewDates: also load when members checked their data, for terms after last checked. Reads the answers of every
     * member, so only when such a term exists.
     */
    static async create({ reviewDates = false }: { reviewDates?: boolean } = {}): Promise<DataRetentionFactsLoader> {
        const periods = new Map<string, { startDate: Date; endDate: Date }>();
        for (const period of await RegistrationPeriod.select('id', 'startDate', 'endDate').fetch()) {
            periods.set(period.id, { startDate: period.startDate, endDate: period.endDate });
        }
        return new DataRetentionFactsLoader(periods, reviewDates);
    }

    /**
     * The next members after the given id, in id order. Returns null when there are none left.
     */
    async loadMemberBatch(
        afterId: string | null,
        limit: number,
        now: Date,
        organizationIds?: string[],
    ): Promise<{ lastId: string; facts: MemberRetentionFacts[] } | null> {
        const query = Member.select(...MEMBER_COLUMNS).where(
            'id',
            SQLWhereSign.Greater,
            afterId ?? '',
        );
        if (organizationIds) {
            query.where('organizationId', organizationIds);
        }
        const members = await query
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();

        if (members.length === 0) {
            return null;
        }
        return {
            lastId: members[members.length - 1].id,
            facts: await this.loadMemberFacts(members, now),
        };
    }

    async loadMembersByIds(memberIds: string[], now: Date): Promise<MemberRetentionFacts[]> {
        if (memberIds.length === 0) {
            return [];
        }
        const members = await Member.select(...MEMBER_COLUMNS)
            .where('id', memberIds)
            .fetch();
        return await this.loadMemberFacts(members, now);
    }

    private async loadMemberFacts(members: Member[], now: Date): Promise<MemberRetentionFacts[]> {
        const memberIds = members.map((m) => m.id);
        const facts = new Map<string, MemberRetentionFacts>(
            members.map((member) => [
                member.id,
                {
                    id: member.id,
                    createdAt: member.createdAt,
                    organizationId: member.organizationId,
                    anonymizedAt: member.anonymizedAt,
                    lastDeletedRegistrationEndAt: member.lastDeletedRegistrationEndAt,
                    answerIds: [],
                    reviewTimes: new Map(),
                    answerReviewDates: new Map(),
                    registrations: [],
                    incompleteRegistrations: [],
                    memberships: [],
                    hasDocument: false,
                    hasActiveResponsibility: false,
                    hasAdminAccount: false,
                    hasOpenBalance: false,
                },
            ]),
        );

        const registrations = await Registration.select(
            'id',
            'memberId',
            'organizationId',
            'groupId',
            'periodId',
            'endDate',
            'deactivatedAt',
            'registeredAt',
            'createdAt',
        )
            .where('memberId', memberIds)
            .fetch();
        await this.loadGroupEndDates(registrations.map((r) => r.groupId));

        const memberAnswerIds = await loadAnswerIds('members', 'details', '$.value.recordAnswers', memberIds);
        for (const [memberId, answerIds] of memberAnswerIds) {
            facts.get(memberId)!.answerIds = answerIds;
        }
        const registrationAnswerIds = await loadAnswerIds(
            'registrations',
            'recordAnswers',
            '$.value',
            registrations.map((r) => r.id),
        );

        let registrationReviewDates = new Map<string, Map<string, Date>>();
        if (this.reviewDates) {
            for (const [memberId, reviewTimes] of await loadReviewTimes(memberIds)) {
                facts.get(memberId)!.reviewTimes = reviewTimes;
            }
            for (const [memberId, dates] of await loadAnswerReviewDates('members', 'details', '$.value.recordAnswers', memberIds)) {
                facts.get(memberId)!.answerReviewDates = dates;
            }
            registrationReviewDates = await loadAnswerReviewDates(
                'registrations',
                'recordAnswers',
                '$.value',
                registrations.map((r) => r.id),
            );
        }

        for (const registration of registrations) {
            const answerIds = registrationAnswerIds.get(registration.id) ?? [];
            if (registration.registeredAt === null) {
                facts.get(registration.memberId)!.incompleteRegistrations.push({
                    id: registration.id,
                    groupId: registration.groupId,
                    organizationId: registration.organizationId,
                    createdAt: registration.createdAt,
                    answerIds,
                });
                continue;
            }
            const endDate = this.getRegistrationEndDate(registration, registration.registeredAt);
            if (!endDate) {
                continue;
            }
            facts.get(registration.memberId)!.registrations.push({
                id: registration.id,
                groupId: registration.groupId,
                organizationId: registration.organizationId,
                periodId: registration.periodId,
                registeredAt: registration.registeredAt,
                endDate,
                answerIds,
                answerReviewDates: registrationReviewDates.get(registration.id) ?? new Map(),
            });
        }

        const memberships = await MemberPlatformMembership.select(
            'id',
            'memberId',
            'organizationId',
            'periodId',
            'endDate',
            'locked',
            'balanceItemId',
        )
            .where('memberId', memberIds)
            .where('deletedAt', null)
            .fetch();
        for (const membership of memberships) {
            facts.get(membership.memberId)!.memberships.push({
                organizationId: membership.organizationId,
                periodId: membership.periodId,
                endDate: membership.endDate,
                // Same condition as MembershipCharger uses to find memberships it still has to charge
                isCharged: membership.locked || membership.balanceItemId !== null,
            });
        }

        const documents = await Document.select('id', 'memberId')
            .where('memberId', memberIds)
            .whereNot('status', DocumentStatus.Deleted)
            .fetch();
        for (const document of documents) {
            facts.get(document.memberId!)!.hasDocument = true;
        }

        const responsibilities = await MemberResponsibilityRecord.select('id', 'memberId')
            .where('memberId', memberIds)
            .where(SQL.where('endDate', null).or('endDate', SQLWhereSign.Greater, now))
            .fetch();
        for (const record of responsibilities) {
            facts.get(record.memberId)!.hasActiveResponsibility = true;
        }

        // Only the member's own account: parents' accounts are linked to the member as well
        const users = await User.select('id', 'memberId', 'permissions')
            .where('memberId', memberIds)
            .where('permissions', '!=', null)
            .fetch();
        for (const user of users) {
            if (user.memberId && user.permissions && !user.permissions.isEmpty) {
                facts.get(user.memberId)!.hasAdminAccount = true;
            }
        }

        for (const memberId of await getIdsWithOpenBalance('memberId', memberIds)) {
            facts.get(memberId)!.hasOpenBalance = true;
        }

        return [...facts.values()];
    }

    /**
     * The next orders after the given id that were not anonymized yet, in id order. Returns null when there are none left.
     */
    async loadOrderBatch(
        afterId: string | null,
        limit: number,
        organizationId?: string | string[],
    ): Promise<{ lastId: string; facts: OrderRetentionFacts[] } | null> {
        const query = Order.select(...ORDER_COLUMNS)
            .where('id', SQLWhereSign.Greater, afterId ?? '')
            .where('anonymizedAt', null);
        if (organizationId) {
            query.where('organizationId', organizationId);
        }
        const orders = await query
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();

        if (orders.length === 0) {
            return null;
        }
        return { lastId: orders[orders.length - 1].id, facts: await this.loadOrderFacts(orders) };
    }

    /**
     * Also orders that were anonymized.
     */
    async loadOrdersByIds(orderIds: string[]): Promise<OrderRetentionFacts[]> {
        if (orderIds.length === 0) {
            return [];
        }
        return await this.loadOrderFacts(
            await Order.select(...ORDER_COLUMNS).where('id', orderIds).fetch(),
        );
    }

    private async loadOrderFacts(orders: Order[]): Promise<OrderRetentionFacts[]> {
        const withOpenBalance = new Set(
            await getIdsWithOpenBalance(
                'orderId',
                orders.map((o) => o.id),
            ),
        );

        return orders.map((order) => {
            const eventDates = [
                order.data.timeSlot?.date,
                ...order.data.cart.items.map((item) => item.product.dateRange?.endDate),
            ].filter((d) => !!d);

            return {
                id: order.id,
                organizationId: order.organizationId,
                webshopId: order.webshopId,
                createdAt: order.createdAt,
                eventDate:
                    eventDates.length > 0
                        ? new Date(Math.max(...eventDates.map((d) => d.getTime())))
                        : null,
                anonymizedAt: order.anonymizedAt,
                hasOpenBalance: withOpenBalance.has(order.id),
                answerIds: [...getOrderAnswerIds(order.data)],
            };
        });
    }

    async loadOrganizationBatch(
        afterId: string | null,
        limit: number,
        organizationIds?: string[],
    ): Promise<{ lastId: string; organizationIds: string[] } | null> {
        const query = SQL.select(SQL.column('id'))
            .from('organizations')
            .where('id', SQLWhereSign.Greater, afterId ?? '');
        if (organizationIds) {
            query.where('id', organizationIds);
        }
        const rows = await query
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();
        if (rows.length === 0) {
            return null;
        }
        const ids = rows.map((row) => row.organizations.id as string);
        return { lastId: ids[ids.length - 1], organizationIds: ids };
    }

    /**
     * The next accounts after the given id, in id order. System and API users are left out.
     * Returns null when there are none left.
     */
    async loadAccountBatch(
        afterId: string | null,
        limit: number,
        organizationId?: string | string[],
    ): Promise<{ lastId: string; facts: AccountRetentionFacts[] } | null> {
        const query = User.select(...ACCOUNT_COLUMNS).where('id', SQLWhereSign.Greater, afterId ?? '');
        if (organizationId) {
            query.where('organizationId', organizationId);
        }
        const users = await query
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();

        if (users.length === 0) {
            return null;
        }
        return { lastId: users[users.length - 1].id, facts: await this.loadAccountFacts(users) };
    }

    async loadAccountsByIds(userIds: string[]): Promise<AccountRetentionFacts[]> {
        if (userIds.length === 0) {
            return [];
        }
        return await this.loadAccountFacts(
            await User.select(...ACCOUNT_COLUMNS).where('id', userIds).fetch(),
        );
    }

    private async loadAccountFacts(users: User[]): Promise<AccountRetentionFacts[]> {
        const accounts = users.filter((user) => !user.isSystemUser && !user.isApiUser);
        const userIds = accounts.map((u) => u.id);
        if (userIds.length === 0) {
            return [];
        }
        const linked = new Set(
            (
                await SQL.select(SQL.column('usersId'))
                    .from('_members_users')
                    .where('usersId', userIds)
                    .fetch()
            ).map((row) => row._members_users.usersId as string),
        );
        const withOpenBalance = new Set(await getIdsWithOpenBalance('userId', userIds));

        return accounts.map((user) => ({
            id: user.id,
            organizationId: user.organizationId,
            lastActiveAt: user.lastActiveAt,
            createdAt: user.createdAt,
            hasAdminPermissions: !!user.permissions && !user.permissions.isEmpty,
            hasLinkedMember: !!user.memberId || linked.has(user.id),
            hasOpenBalance: withOpenBalance.has(user.id),
        }));
    }

    /**
     * The end of a registration: its own end date, or else the end of its group, or else the end of its period.
     * Groups are often reused in later periods without updating their dates, so a group end date before the start of
     * the period is ignored. A registration never ends before it was registered, and ends earlier when it was deactivated.
     */
    private getRegistrationEndDate(
        registration: { endDate: Date | null; deactivatedAt: Date | null; groupId: string; periodId: string },
        registeredAt: Date,
    ): Date | null {
        const period = this.periods.get(registration.periodId);
        const groupEndDate = this.groupEndDates.get(registration.groupId) ?? null;
        const validGroupEndDate =
            groupEndDate && (!period || groupEndDate >= period.startDate) ? groupEndDate : null;

        let endDate = registration.endDate ?? validGroupEndDate ?? period?.endDate ?? null;
        if (!endDate) {
            return null;
        }
        if (endDate < registeredAt) {
            endDate = registeredAt;
        }
        if (registration.deactivatedAt && registration.deactivatedAt < endDate) {
            endDate = registration.deactivatedAt;
        }
        return endDate;
    }

    /**
     * Reads only settings.endDate, because group settings are large.
     */
    private async loadGroupEndDates(groupIds: string[]) {
        const missing = [...new Set(groupIds)].filter((id) => !this.groupEndDates.has(id));
        if (missing.length === 0) {
            return;
        }

        const rows = await SQL.select(
            SQL.column('id'),
            new SQLSelectAs(
                SQL.jsonValue(SQL.column('settings'), '$.value.endDate', 'UNSIGNED'),
                new SQLAlias('groups__endDate'),
            ),
        )
            .from('groups')
            .where('id', missing)
            .fetch();

        for (const id of missing) {
            this.groupEndDates.set(id, null);
        }
        for (const row of rows) {
            const endDate = row.groups.endDate as number | null;
            this.groupEndDates.set(
                row.groups.id as string,
                endDate === null ? null : new Date(endDate),
            );
        }
    }
}

/**
 * The keys of the map of answers in a JSON column, without decoding the column. Rows stored before answers were a map
 * (an array) have no keys here: those answers are never seen as answers to deleted questions.
 */
async function loadAnswerIds(
    table: 'members' | 'registrations',
    column: string,
    path: string,
    ids: string[],
): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    if (ids.length === 0) {
        return result;
    }
    const rows = await SQL.select(
        SQL.column('id'),
        new SQLSelectAs(
            new SQLJsonKeys(new SQLJsonExtract(SQL.column(column), SQL.scalar(path))),
            new SQLAlias(table + '__answerIds'),
        ),
    )
        .from(table)
        .where('id', ids)
        .fetch();
    for (const row of rows) {
        const value = row[table].answerIds as unknown;
        const keys = typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
        if (Array.isArray(keys)) {
            result.set(
                row[table].id as string,
                keys.filter((key): key is string => typeof key === 'string'),
            );
        }
    }
    return result;
}

/**
 * MemberDetails.reviewTimes per member, without decoding the details.
 */
async function loadReviewTimes(memberIds: string[]): Promise<Map<string, Map<ReviewTimeType, Date>>> {
    const result = new Map<string, Map<ReviewTimeType, Date>>();
    if (memberIds.length === 0) {
        return result;
    }
    const [rows] = await Database.select(
        "SELECT `id`, JSON_EXTRACT(`details`, '$.value.reviewTimes.times') AS `times` FROM `members` WHERE `id` IN (?)",
        [memberIds],
    );
    for (const row of rows) {
        const value = parseJsonValue(row[''].times);
        if (!Array.isArray(value)) {
            continue;
        }
        const times = new Map<ReviewTimeType, Date>();
        for (const time of value as unknown[]) {
            if (time && typeof time === 'object' && 'name' in time && 'reviewedAt' in time && typeof time.name === 'string') {
                const date = toDate(time.reviewedAt);
                if (date) {
                    times.set(time.name as ReviewTimeType, date);
                }
            }
        }
        result.set(row.members.id as string, times);
    }
    return result;
}

/**
 * Per row and per question: reviewedAt of the answer, or else its date (the last change). Answers stored before they had
 * a date, or before answers were a map, have none.
 */
async function loadAnswerReviewDates(
    table: 'members' | 'registrations',
    column: string,
    path: string,
    ids: string[],
): Promise<Map<string, Map<string, Date>>> {
    const result = new Map<string, Map<string, Date>>();
    if (ids.length === 0) {
        return result;
    }
    // Paths and the column name are constants of this file, the ids are parameters
    const answerPath = "CONCAT(?, JSON_QUOTE(`answers`.`recordId`), ?)";
    const [rows] = await Database.select(
        `SELECT \`t\`.\`id\`, \`answers\`.\`recordId\`, ` +
            `JSON_EXTRACT(\`t\`.\`${column}\`, ${answerPath}) AS \`reviewedAt\`, ` +
            `JSON_EXTRACT(\`t\`.\`${column}\`, ${answerPath}) AS \`date\` ` +
            `FROM \`${table}\` AS \`t\`, ` +
            `JSON_TABLE(JSON_KEYS(\`t\`.\`${column}\`, ?), '$[*]' COLUMNS (\`recordId\` varchar(255) PATH '$')) AS \`answers\` ` +
            `WHERE \`t\`.\`id\` IN (?)`,
        [path + '.', '.reviewedAt', path + '.', '.date', path, ids],
    );
    for (const row of rows) {
        const date = toDate(parseJsonValue(row[''].reviewedAt)) ?? toDate(parseJsonValue(row[''].date));
        if (!date) {
            continue;
        }
        const id = row.t.id as string;
        const dates = result.get(id) ?? new Map<string, Date>();
        dates.set(row.answers.recordId as string, date);
        result.set(id, dates);
    }
    return result;
}

function parseJsonValue(value: unknown): unknown {
    return typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
}

/**
 * Dates in encoded structures are milliseconds.
 */
function toDate(value: unknown): Date | null {
    return typeof value === 'number' && Number.isFinite(value) ? new Date(value) : null;
}

/**
 * Same condition as the outstanding balance in CachedBalance: something is still open or a payment is still pending.
 */
async function getIdsWithOpenBalance(
    column: 'memberId' | 'orderId' | 'userId',
    ids: string[],
): Promise<string[]> {
    if (ids.length === 0) {
        return [];
    }
    const items = await BalanceItem.select('id', column)
        .where(column, ids)
        .whereNot('status', BalanceItemStatus.Hidden)
        .where(
            SQL.where(SQL.column('priceOpen'), SQLWhereSign.NotEqual, 0).or(
                'pricePending',
                SQLWhereSign.NotEqual,
                0,
            ),
        )
        .fetch();
    return items.map((item) => item[column]).filter((id) => id !== null);
}
