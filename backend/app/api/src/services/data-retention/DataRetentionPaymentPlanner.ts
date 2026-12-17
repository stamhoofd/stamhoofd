import { logs, SeverityNumber } from '@opentelemetry/api';
import { Email } from '@stamhoofd/email';
import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { BalanceItem, BalanceItemPayment, DataRetentionPlan, Payment } from '@stamhoofd/models';
import { SQL, SQLOrderBy, SQLWhereExists, SQLWhereSign } from '@stamhoofd/node-sql';
import type { DataRetentionTermLookup } from '@stamhoofd/structures';
import {
    addDataRetentionMonths,
    DataRetentionAction,
    DataRetentionCancelReason,
    DataRetentionKey,
    DataRetentionObjectType,
    DataRetentionPlannedFields,
    DataRetentionPlanStatisticMetric,
    getDataRetentionMinimumMonths,
    getDataRetentionTerm,
    isDataRetentionPaymentsEnabled,
} from '@stamhoofd/structures';

import { TenantContext } from '../../helpers/TenantContext.js';
import type { DataRetentionPlannerSources } from './DataRetentionPlannerSources.js';
import type {
    LoadedPaymentGroup,
    PaymentGroupFacts,
    PaymentGroupPart,
} from './DataRetentionPaymentGroupLoader.js';
import { DataRetentionPaymentGroupLoader } from './DataRetentionPaymentGroupLoader.js';
import type { DeletionLogBatch, DeletionLogRef } from '../DeletionLogService.js';
import {
    DataRetentionPaymentDeleter,
    getPaymentGroupDeletionLogEntries,
} from './DataRetentionPaymentDeleter.js';
import type {
    DataRetentionDecision,
    DataRetentionObjectPlanner,
    DataRetentionPlanBatch,
    DataRetentionStatistic,
} from './DataRetentionPlanner.js';
import { emptyDataRetentionContext, isDecisionDue } from './DataRetentionPlanner.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Which plan the payments of an organization are in, and whose terms apply to them.
 */
export type PaymentGroupLevels = {
    /**
     * The level of the data of this organization: the organization, or null for the platform.
     * Undefined when its data is never planned (data retention is off for it, or there is no platform level).
     */
    getLevel(organizationId: string | null): string | null | undefined;
    /**
     * What Stamhoofd itself charges or collects: it always stays.
     */
    isStamhoofd(organizationId: string): boolean;
    getLookup(level: string | null): DataRetentionTermLookup;
};

/**
 * The term of a group starts at the latest date of all its parts.
 */
export function getPaymentGroupTermStart(facts: PaymentGroupFacts): Date {
    const dates = [...facts.balanceItems, ...facts.payments, ...facts.invoices].flatMap(
        (part) => part.dates,
    );
    return new Date(Math.max(...dates.map((date) => date.getTime())));
}

function getPaymentsTerm(lookup: DataRetentionTermLookup): number | null {
    return getDataRetentionTerm(DataRetentionKey.Payments, lookup, emptyDataRetentionContext);
}

/**
 * The longest term of the levels: one level that keeps them forever keeps the group.
 */
function getLongestTerm(
    levels: (string | null)[],
    getLookup: (level: string | null) => DataRetentionTermLookup,
) {
    let longest: number | null = 0;
    for (const level of new Set(levels)) {
        const term = getPaymentsTerm(getLookup(level));
        if (term === null) {
            return null;
        }
        longest = Math.max(longest, term);
    }
    return longest;
}

/**
 * The anchor of the group: its smallest balance item id, or its smallest payment id without balance items.
 */
export function getPaymentGroupObjectId(
    facts: Pick<PaymentGroupFacts, 'balanceItems' | 'payments'>,
): string | null {
    const ids = (facts.balanceItems.length > 0 ? facts.balanceItems : facts.payments)
        .map((part) => part.id)
        .sort();
    return ids[0] ?? null;
}

/**
 * Payments and balance items that are linked to each other are deleted together, with their invoices, when the term of
 * every part passed: otherwise a paid balance item would be open again. Also open and pending amounts are deleted:
 * the minimum term of one year is the safety. Nothing keeps a group.
 *
 * The group is in the plan of the organization it belongs to. When the platform and an organization are both in it
 * (an organization paying its memberships), the longest term applies. Returns null when the group is never planned:
 * what Stamhoofd itself charges or collects, and data of levels without data retention.
 */
export function planPaymentGroup(
    facts: PaymentGroupFacts,
    levels: PaymentGroupLevels,
): DataRetentionDecision | null {
    const parts = [...facts.balanceItems, ...facts.payments, ...facts.invoices];
    const objectId = getPaymentGroupObjectId(facts);
    if (!objectId || facts.billsApplicationFee) {
        return null;
    }

    if (
        parts.some(
            (part) =>
                (part.organizationId !== null && levels.isStamhoofd(part.organizationId)) ||
                (part.payingOrganizationId !== null &&
                    levels.isStamhoofd(part.payingOrganizationId)),
        )
    ) {
        return null;
    }

    const owners = new Set(parts.map((part) => levels.getLevel(part.organizationId)));
    if (owners.size !== 1) {
        return null;
    }
    const [owner] = owners;
    if (owner === undefined) {
        return null;
    }

    const payers = parts
        .filter((part) => part.payingOrganizationId !== null)
        .map((part) => levels.getLevel(part.payingOrganizationId))
        .filter((level): level is string | null => level !== undefined);

    const termMonths = getLongestTerm([owner, ...payers], (level) => levels.getLookup(level));
    const startAt = getPaymentGroupTermStart(facts);

    return {
        objectType: DataRetentionObjectType.PaymentGroup,
        objectId,
        organizationId: owner,
        action: DataRetentionAction.Delete,
        key: DataRetentionKey.Payments,
        keyName: null,
        fields: DataRetentionPlannedFields.create({
            balanceItemIds: facts.balanceItems.map((part) => part.id).sort(),
            paymentIds: facts.payments.map((part) => part.id).sort(),
            invoiceIds: facts.invoices.map((part) => part.id).sort(),
        }),
        objectCount: facts.balanceItems.length + facts.payments.length,
        termMonths,
        startAt,
        dueAt: termMonths === null ? null : addDataRetentionMonths(startAt, termMonths),
        heldBy: [],
    };
}

/**
 * A planned group was complete and below the size limit. When it is too large to load now, parts were added since.
 * The parts that were not loaded can't be compared, so the group is never executed: the decision starts after the
 * execution with the same term, which cancels the item with a later start (a more recent payment or balance item).
 * The next plan takes the larger group.
 */
function getGrownGroupDecision(
    item: DataRetentionPlannedItem,
    executeAt: Date,
): DataRetentionDecision {
    return {
        objectType: DataRetentionObjectType.PaymentGroup,
        objectId: item.objectId,
        organizationId: item.organizationId,
        action: item.action,
        key: item.key,
        keyName: null,
        fields: null,
        termMonths: item.termMonths,
        startAt: executeAt,
        dueAt: item.termMonths === null ? null : addDataRetentionMonths(executeAt, item.termMonths),
        heldBy: [],
    };
}

/**
 * Whether a part can be due by itself. The term of its group is at least the term of its own level and starts at
 * its latest date or later, so a part that is not due keeps its whole group.
 */
export function isPaymentGroupPartDue(
    part: PaymentGroupPart,
    levels: PaymentGroupLevels,
    executeAt: Date,
): boolean {
    if (part.organizationId !== null && levels.isStamhoofd(part.organizationId)) {
        return false;
    }
    const level = levels.getLevel(part.organizationId);
    if (level === undefined) {
        return false;
    }
    const term = getPaymentsTerm(levels.getLookup(level));
    if (term === null || part.dates.length === 0) {
        return false;
    }
    const start = new Date(Math.max(...part.dates.map((date) => date.getTime())));
    return addDataRetentionMonths(start, term) <= executeAt;
}

/**
 * Parts created after this date can't be due at executeAt, with any term the server accepts.
 */
function getYoungestDueDate(executeAt: Date): Date {
    return addDataRetentionMonths(
        executeAt,
        -(getDataRetentionMinimumMonths(DataRetentionKey.Payments) ?? 0),
    );
}

type PaymentPlannerCursor = {
    /**
     * Balance items first, then payments without balance items.
     */
    source: 'balanceItems' | 'payments';
    after: string;
};

export class DataRetentionPaymentPlanner implements DataRetentionObjectPlanner {
    readonly name = 'PaymentGroup';
    readonly objectTypes = [DataRetentionObjectType.PaymentGroup];

    /**
     * The groups loaded in this call, by the id of each of their balance items and payments.
     */
    private readonly loadedGroups = new Map<string, LoadedPaymentGroup>();

    private constructor(
        private readonly levels: PaymentGroupLevels,
        /**
         * Without the payments flag, the groups are only counted.
         */
        private readonly countOnly: boolean,
    ) {}

    static create(sources: DataRetentionPlannerSources): DataRetentionPaymentPlanner {
        const { terms, platform } = sources;
        const membershipOrganizationId = platform.membershipOrganizationId;
        const enabled = sources.organizationIds ? new Set(sources.organizationIds) : null;

        const levels: PaymentGroupLevels = {
            getLevel(organizationId) {
                if (STAMHOOFD.userMode === 'platform') {
                    // What the platform charges through its membership organization belongs to the platform
                    return organizationId === null || organizationId === membershipOrganizationId
                        ? null
                        : organizationId;
                }
                if (organizationId === null || !enabled?.has(organizationId)) {
                    return undefined;
                }
                return organizationId;
            },
            isStamhoofd(organizationId) {
                // In userMode organization, the membership organization is Stamhoofd itself
                return (
                    STAMHOOFD.userMode === 'organization' &&
                    organizationId === membershipOrganizationId
                );
            },
            getLookup(level) {
                return terms.getLevelLookup(level);
            },
        };

        return new DataRetentionPaymentPlanner(
            levels,
            !isDataRetentionPaymentsEnabled(platform.config.featureFlags),
        );
    }

    async planBatch(
        cursor: string | null,
        options: { executeAt: Date; now: Date; limit: number },
    ): Promise<DataRetentionPlanBatch | null> {
        const { executeAt, limit } = options;
        const state: PaymentPlannerCursor = cursor
            ? (JSON.parse(cursor) as PaymentPlannerCursor)
            : { source: 'balanceItems', after: '' };

        const seeds =
            state.source === 'balanceItems'
                ? await this.loadBalanceItemSeeds(state.after, limit, executeAt)
                : await this.loadOrphanPaymentSeeds(state.after, limit, executeAt);

        if (seeds.length === 0) {
            if (state.source === 'balanceItems') {
                return this.planBatch(
                    JSON.stringify({
                        source: 'payments',
                        after: '',
                    } satisfies PaymentPlannerCursor),
                    options,
                );
            }
            if (this.countOnly) {
                await this.reportCounted(executeAt);
            }
            return null;
        }

        const seedIds = new Set(seeds);
        const groups = await this.loadSeedGroups(seeds, state.source, executeAt);

        const decisions: DataRetentionDecision[] = [];
        const statistics = new PaymentStatistics();
        for (const group of groups) {
            if (group.blocked) {
                this.countKept(group, seedIds, executeAt, statistics);
                continue;
            }
            const decision = planPaymentGroup(group, this.levels);
            // A group that spans several batches is planned once: in the batch of its anchor
            if (
                !decision ||
                !seedIds.has(decision.objectId) ||
                !isDecisionDue(decision, executeAt)
            ) {
                continue;
            }
            if (this.countOnly) {
                const size = decision.objectCount ?? 1;
                statistics.add(
                    decision.organizationId,
                    DataRetentionPlanStatisticMetric.Counted,
                    size,
                    size,
                );
                continue;
            }
            decisions.push(decision);
        }

        return {
            cursor: JSON.stringify({
                ...state,
                after: seeds[seeds.length - 1],
            } satisfies PaymentPlannerCursor),
            decisions,
            statistics: statistics.list(),
        };
    }

    async evaluate(
        items: DataRetentionPlannedItem[],
        { executeAt }: { executeAt: Date; now: Date },
    ) {
        const fields = items
            .map((item) => item.fields)
            .filter((f): f is DataRetentionPlannedFields => f !== null);
        const groups = await DataRetentionPaymentGroupLoader.load({
            balanceItemIds: fields.flatMap((f) => f.balanceItemIds),
            paymentIds: fields.flatMap((f) => f.paymentIds),
            invoiceIds: fields.flatMap((f) => f.invoiceIds),
        });

        const groupsByPart = new Map<string, LoadedPaymentGroup>();
        for (const group of groups) {
            for (const part of [...group.balanceItems, ...group.payments, ...group.invoices]) {
                groupsByPart.set(part.id, group);
            }
        }

        const decisions: DataRetentionDecision[] = [];
        for (const item of items) {
            if (!item.fields) {
                continue;
            }
            const group = [
                ...item.fields.balanceItemIds,
                ...item.fields.paymentIds,
                ...item.fields.invoiceIds,
            ]
                .map((id) => groupsByPart.get(id))
                .find((g) => g !== undefined);
            if (!group) {
                continue;
            }
            if (group.tooLarge) {
                decisions.push(getGrownGroupDecision(item, executeAt));
                continue;
            }
            if (group.blocked) {
                continue;
            }
            const decision = planPaymentGroup(group, this.levels);
            if (!decision) {
                continue;
            }
            // The anchor can change when parts are deleted or added: the group is matched by its parts
            decisions.push({ ...decision, objectId: item.objectId });
        }
        return decisions;
    }

    getDeletionLogEntries(
        item: DataRetentionPlannedItem,
        fields: DataRetentionPlannedFields | null,
    ): DeletionLogRef[] {
        const parts = fields ?? item.fields;
        return parts ? getPaymentGroupDeletionLogEntries(parts) : [];
    }

    async execute(
        item: DataRetentionPlannedItem,
        fields: DataRetentionPlannedFields | null,
        { log }: { log: DeletionLogBatch },
    ): Promise<void | { cancelReason: DataRetentionCancelReason }> {
        const parts = fields ?? item.fields;
        if (!parts) {
            return;
        }
        const deleted = await DataRetentionPaymentDeleter.delete(
            {
                balanceItemIds: parts.balanceItemIds,
                paymentIds: parts.paymentIds,
                invoiceIds: parts.invoiceIds,
            },
            { onlyIfUnchanged: true, log },
        );
        if (!deleted) {
            // A part was added since the plan was checked again: as in recheckPlannedItem
            return { cancelReason: DataRetentionCancelReason.LaterStart };
        }
    }

    /**
     * A group with parts in several batches is loaded once per call. Only complete groups, and groups that are too
     * large, are kept: a group that stopped at a part that is not due can look different from another seed.
     */
    private async loadSeedGroups(
        seeds: string[],
        source: PaymentPlannerCursor['source'],
        executeAt: Date,
    ): Promise<LoadedPaymentGroup[]> {
        const groups = new Set<LoadedPaymentGroup>();
        const missing: string[] = [];
        for (const seed of seeds) {
            const group = this.loadedGroups.get(seed);
            if (group) {
                groups.add(group);
            } else {
                missing.push(seed);
            }
        }
        if (missing.length === 0) {
            return [...groups];
        }

        const loaded = await DataRetentionPaymentGroupLoader.load(
            source === 'balanceItems' ? { balanceItemIds: missing } : { paymentIds: missing },
            (_kind, part) => isPaymentGroupPartDue(part, this.levels, executeAt),
        );
        for (const group of loaded) {
            groups.add(group);
            if (group.blocked && !group.tooLarge) {
                continue;
            }
            for (const part of [...group.balanceItems, ...group.payments]) {
                this.loadedGroups.set(part.id, group);
            }
        }
        return [...groups];
    }

    /**
     * Balance items younger than the shortest possible term can't be due, nor can their group: they are skipped.
     */
    private async loadBalanceItemSeeds(
        after: string,
        limit: number,
        executeAt: Date,
    ): Promise<string[]> {
        const rows = await BalanceItem.select('id')
            .where('id', SQLWhereSign.Greater, after)
            .where('createdAt', SQLWhereSign.LessEqual, getYoungestDueDate(executeAt))
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();
        return rows.map((row) => row.id);
    }

    /**
     * Payments that are not linked to a balance item (anymore), e.g. after the balance item was deleted.
     */
    private async loadOrphanPaymentSeeds(
        after: string,
        limit: number,
        executeAt: Date,
    ): Promise<string[]> {
        const rows = await Payment.select('id')
            .where('id', SQLWhereSign.Greater, after)
            .where('createdAt', SQLWhereSign.LessEqual, getYoungestDueDate(executeAt))
            .where(
                new SQLWhereExists(
                    SQL.select()
                        .from(SQL.table(BalanceItemPayment.table))
                        .where(
                            SQL.column(BalanceItemPayment.table, 'paymentId'),
                            SQL.column(Payment.table, 'id'),
                        ),
                ).inverted(),
            )
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();
        return rows.map((row) => row.id);
    }

    /**
     * Seeds that are due by themselves, in a group that is not planned because of another part: one that is not due
     * yet, or one that was not loaded because the group is too large. Groups that are never planned (e.g. what
     * Stamhoofd charges) are not counted.
     */
    private countKept(
        group: LoadedPaymentGroup,
        seedIds: Set<string>,
        executeAt: Date,
        statistics: PaymentStatistics,
    ) {
        if (!group.tooLarge && !planPaymentGroup(group, this.levels)) {
            return;
        }
        const size = group.balanceItems.length + group.payments.length + group.invoices.length;
        const metric = group.tooLarge
            ? DataRetentionPlanStatisticMetric.KeptTooLarge
            : DataRetentionPlanStatisticMetric.KeptChained;
        for (const part of [...group.balanceItems, ...group.payments]) {
            if (!seedIds.has(part.id) || !isPaymentGroupPartDue(part, this.levels, executeAt)) {
                continue;
            }
            const level = this.levels.getLevel(part.organizationId);
            if (level !== undefined) {
                statistics.add(level, metric, 1, size);
            }
        }
    }

    /**
     * At the end of the counting phase: the webmaster gets the total of the plans of this period.
     */
    private async reportCounted(executeAt: Date) {
        const plans = await DataRetentionPlan.select()
            .where('tenantId', TenantContext.currentOrRoot.tenantId)
            .where('executeAt', executeAt)
            .fetch();
        let organizations = 0;
        let objects = 0;
        let maxSize = 0;
        for (const plan of plans) {
            const row = plan.statistics?.find(
                (statistic) =>
                    statistic.objectType === DataRetentionObjectType.PaymentGroup &&
                    statistic.metric === DataRetentionPlanStatisticMetric.Counted,
            );
            if (row && row.count > 0) {
                organizations += 1;
                objects += row.count;
                maxSize = Math.max(maxSize, row.maxSize);
            }
        }
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Data retention counted payment groups',
            attributes: { organizations, objects, maxSize },
        });
        if (objects === 0) {
            return;
        }
        Email.sendWebmaster({
            subject: 'Telling bewaartermijnen van betalingen',
            text:
                'Zonder de feature flag data-retention-payments worden betalingen en aanrekeningen enkel geteld. ' +
                'Met de flag zouden in dit plan verwijderd worden:\n\n' +
                '- Betalingen en aanrekeningen: ' +
                objects +
                '\n' +
                '- Plannen (verenigingen of het platform): ' +
                organizations +
                '\n' +
                '- Grootste geheel: ' +
                maxSize +
                '\n\n' +
                'De aantallen per plan staan in data_retention_plans.statistics (metric Counted).',
        });
    }
}

/**
 * The statistics of one batch, per level and metric.
 */
class PaymentStatistics {
    private readonly rows = new Map<string, DataRetentionStatistic>();

    add(
        organizationId: string | null,
        metric: DataRetentionPlanStatisticMetric,
        count: number,
        size: number,
    ) {
        const key = `${organizationId ?? ''}:${metric}`;
        let row = this.rows.get(key);
        if (!row) {
            row = {
                organizationId,
                objectType: DataRetentionObjectType.PaymentGroup,
                metric,
                count: 0,
                maxSize: 0,
            };
            this.rows.set(key, row);
        }
        row.count += count;
        row.maxSize = Math.max(row.maxSize, size);
    }

    list(): DataRetentionStatistic[] {
        return [...this.rows.values()];
    }
}
