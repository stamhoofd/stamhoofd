import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { AuditLog, Organization } from '@stamhoofd/models';
import type { SQLWhere } from '@stamhoofd/node-sql';
import {
    SQL,
    SQLAlias,
    SQLCount,
    SQLMin,
    SQLOrderBy,
    SQLSelectAs,
    SQLWhereOr,
    SQLWhereSign,
} from '@stamhoofd/node-sql';
import type {
    DataRetentionPlannedFields as PlannedFields,
    DataRetentionTermLookup,
} from '@stamhoofd/structures';
import {
    addDataRetentionMonths,
    AuditLogType,
    DATA_RETENTION_PLATFORM_OBJECT_ID,
    DataRetentionAction,
    DataRetentionObjectType,
    DataRetentionPlannedFields,
    getAuditLogTypeName,
    getDataRetentionAuditLogTerm,
    getDataRetentionAuditLogTypeKey,
    parseDataRetentionAuditLogTypeKey,
} from '@stamhoofd/structures';

import type { DataRetentionPlannerSources } from './DataRetentionPlannerSources.js';
import type { DataRetentionDecision, DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';
import { emptyDataRetentionContext } from './DataRetentionPlanner.js';

const DELETE_BATCH_SIZE = 1000;

/**
 * Per type of audit log lines: the lines created before this date are due when the plan runs. Types without a term are left out.
 */
export function getAuditLogCutoffs(
    lookup: DataRetentionTermLookup,
    executeAt: Date,
): Map<AuditLogType, Date> {
    const cutoffs = new Map<AuditLogType, Date>();
    for (const type of Object.values(AuditLogType)) {
        const termMonths = getDataRetentionAuditLogTerm(type, lookup, emptyDataRetentionContext);
        if (termMonths !== null) {
            cutoffs.set(type, addDataRetentionMonths(executeAt, -termMonths));
        }
    }
    return cutoffs;
}

export type AuditLogTypeRetentionFacts = {
    /**
     * Null for the platform.
     */
    organizationId: string | null;
    type: AuditLogType;
    /**
     * How many lines of this type were created before the cutoff, and the oldest of them. Zero when there are none.
     */
    count: number;
    oldest: Date | null;
};

/**
 * One decision for all lines of one type of one level: the audit log is planned per type, not per line.
 * Without lines before the cutoff, the decision is not due (it starts when the plan runs), so a planned item that is checked again
 * gets the right reason: a longer term, or else a later start.
 */
export function planAuditLogType(
    facts: AuditLogTypeRetentionFacts,
    lookup: DataRetentionTermLookup,
    executeAt: Date,
): DataRetentionDecision {
    const termMonths = getDataRetentionAuditLogTerm(facts.type, lookup, emptyDataRetentionContext);
    const due = termMonths !== null && facts.count > 0 && facts.oldest !== null;
    const startAt = due ? facts.oldest! : executeAt;
    return {
        objectType: DataRetentionObjectType.AuditLog,
        objectId: facts.organizationId ?? DATA_RETENTION_PLATFORM_OBJECT_ID,
        organizationId: facts.organizationId,
        action: DataRetentionAction.Delete,
        key: getDataRetentionAuditLogTypeKey(facts.type),
        keyName: getAuditLogTypeName(facts.type),
        fields: due
            ? DataRetentionPlannedFields.create({
                  before: addDataRetentionMonths(executeAt, -termMonths!),
              })
            : null,
        termMonths,
        startAt,
        dueAt: termMonths === null ? null : getDueAt(startAt, termMonths, due, executeAt),
        heldBy: [],
        objectCount: due ? facts.count : 0,
    };
}

/**
 * Lines before the cutoff are due by definition: the due date never passes the run, also when months are rounded at the end of a month.
 */
function getDueAt(startAt: Date, termMonths: number, due: boolean, executeAt: Date): Date {
    const dueAt = addDataRetentionMonths(startAt, termMonths);
    return due && dueAt > executeAt ? executeAt : dueAt;
}

/**
 * Deletes audit log lines after the term of their type. The lines of the platform are in its plan (only within a platform),
 * the lines of an organization in the plan of that organization. Each item is about the lines of one type of one level,
 * with fields.before the date before which they are deleted.
 */
export class DataRetentionAuditLogPlanner implements DataRetentionObjectPlanner {
    readonly name = 'AuditLog';
    readonly objectTypes = [DataRetentionObjectType.AuditLog];

    private constructor(
        private readonly terms: DataRetentionTerms,
        /**
         * In userMode organization, only organizations that turned data retention on. Undefined for all organizations.
         */
        private readonly organizationIds: string[] | undefined,
    ) {}

    static create(sources: DataRetentionPlannerSources): DataRetentionAuditLogPlanner {
        return new DataRetentionAuditLogPlanner(sources.terms, sources.organizationIds);
    }

    /**
     * The cursor is the id of the last organization. Within a platform, the platform comes first (cursor null), followed by cursor ''.
     */
    async planBatch(
        cursor: string | null,
        { executeAt, limit }: { executeAt: Date; now: Date; limit: number },
    ) {
        if (cursor === null && STAMHOOFD.userMode === 'platform') {
            return { cursor: '', decisions: await this.planLevel(null, executeAt) };
        }
        if (this.organizationIds?.length === 0) {
            return null;
        }

        const query = Organization.select('id').where('id', SQLWhereSign.Greater, cursor ?? '');
        if (this.organizationIds) {
            query.where('id', this.organizationIds);
        }
        const organizations = await query
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();
        if (organizations.length === 0) {
            return null;
        }

        const decisions: DataRetentionDecision[] = [];
        for (const organization of organizations) {
            decisions.push(...(await this.planLevel(organization.id, executeAt)));
        }
        return { cursor: organizations[organizations.length - 1].id, decisions };
    }

    async evaluate(
        items: DataRetentionPlannedItem[],
        { executeAt }: { executeAt: Date; now: Date },
    ) {
        const decisions: DataRetentionDecision[] = [];
        const levels = new Map<string | null, AuditLogType[]>();
        for (const item of items) {
            const type = item.key ? parseDataRetentionAuditLogTypeKey(item.key) : null;
            if (!type) {
                continue;
            }
            const list = levels.get(item.organizationId) ?? [];
            list.push(type);
            levels.set(item.organizationId, list);
        }

        for (const [organizationId, types] of levels) {
            const lookup = this.terms.getLevelLookup(organizationId);
            const counts = await this.countLines(
                organizationId,
                getAuditLogCutoffs(lookup, executeAt),
            );
            for (const type of types) {
                const found = counts.get(type);
                decisions.push(
                    planAuditLogType(
                        {
                            organizationId,
                            type,
                            count: found?.count ?? 0,
                            oldest: found?.oldest ?? null,
                        },
                        lookup,
                        executeAt,
                    ),
                );
            }
        }
        return decisions;
    }

    /**
     * Not in the deletion log: lines that a restored backup brings back are in the next plan again.
     */
    getDeletionLogEntries() {
        return [];
    }

    /**
     * The first run can delete millions of lines, so this stops at the deadline and the next call continues.
     * It only stops while lines are left: the recheck of the next call cancels an item without lines.
     * objectCount stays the number of lines that was planned: counting what was deleted would have to be kept
     * between calls, and only data retention deletes these lines.
     */
    async execute(
        item: DataRetentionPlannedItem,
        fields: PlannedFields | null,
        { deadline }: { deadline: Date },
    ): Promise<void | 'unfinished'> {
        const type = item.key ? parseDataRetentionAuditLogTypeKey(item.key) : null;
        if (!type || !fields?.before) {
            return;
        }

        let deletedBatch = false;
        while (true) {
            const rows = await SQL.select(SQL.column('id'))
                .from(AuditLog.table)
                .where('organizationId', item.organizationId)
                .where('type', type)
                .where('createdAt', SQLWhereSign.Less, fields.before)
                .limit(DELETE_BATCH_SIZE)
                .fetch();
            if (rows.length === 0) {
                return;
            }
            if (deletedBatch && Date.now() >= deadline.getTime()) {
                return 'unfinished';
            }
            await AuditLog.delete().where(
                'id',
                rows.map((row) => row[AuditLog.table].id as string),
            );
            deletedBatch = true;
        }
    }

    private async planLevel(
        organizationId: string | null,
        executeAt: Date,
    ): Promise<DataRetentionDecision[]> {
        const lookup = this.terms.getLevelLookup(organizationId);
        const counts = await this.countLines(organizationId, getAuditLogCutoffs(lookup, executeAt));
        return [...counts.entries()].map(([type, { count, oldest }]) =>
            planAuditLogType({ organizationId, type, count, oldest }, lookup, executeAt),
        );
    }

    /**
     * One query per level: the lines per type that were created before the cutoff of their type.
     */
    private async countLines(
        organizationId: string | null,
        cutoffs: Map<AuditLogType, Date>,
    ): Promise<Map<AuditLogType, { count: number; oldest: Date }>> {
        const byCutoff = new Map<number, AuditLogType[]>();
        for (const [type, before] of cutoffs) {
            const list = byCutoff.get(before.getTime()) ?? [];
            list.push(type);
            byCutoff.set(before.getTime(), list);
        }
        const result = new Map<AuditLogType, { count: number; oldest: Date }>();
        if (byCutoff.size === 0) {
            return result;
        }

        const conditions: SQLWhere[] = [...byCutoff].map(([time, types]) =>
            SQL.where('type', types).and('createdAt', SQLWhereSign.Less, new Date(time)),
        );
        const rows = await SQL.select(
            SQL.column('type'),
            new SQLSelectAs(new SQLCount(), new SQLAlias('data__count')),
            new SQLSelectAs(new SQLMin(SQL.column('createdAt')), new SQLAlias('data__oldest')),
        )
            .from(AuditLog.table)
            .where('organizationId', organizationId)
            .where(new SQLWhereOr(conditions))
            .groupBy(SQL.column('type'))
            .fetch();

        for (const row of rows) {
            const count = Number(row.data.count);
            if (count === 0) {
                continue;
            }
            result.set(row[AuditLog.table].type as AuditLogType, {
                count,
                oldest: new Date(row.data.oldest as string | Date),
            });
        }
        return result;
    }
}
