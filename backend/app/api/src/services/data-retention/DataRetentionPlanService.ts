import { logs } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { DataRetentionPlan, DataRetentionPlannedItem, DataRetentionRun } from '@stamhoofd/models';
import { SQL, SQLAlias, SQLSelectAs, SQLSum, SQLWhereSign } from '@stamhoofd/node-sql';
import { QueueHandler } from '@stamhoofd/queues';
import type { DataRetentionAction, DataRetentionPlannedFields } from '@stamhoofd/structures';
import {
    DataRetentionCancelReason,
    DataRetentionHoldReason,
    DataRetentionObjectType,
    DataRetentionPlanCancelledCount,
    DataRetentionPlanCount,
    DataRetentionPlanHeldCount,
    DataRetentionPlanSummary,
    getDataRetentionPeriod,
} from '@stamhoofd/structures';

import { TenantContext } from '../../helpers/TenantContext.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { DataRetentionAccountPlanner } from './DataRetentionAccountPlanner.js';
import { DataRetentionAuditLogPlanner } from './DataRetentionAuditLogPlanner.js';
import { DataRetentionDocumentPlanner } from './DataRetentionDocumentPlanner.js';
import { DataRetentionEmailPlanner } from './DataRetentionEmailPlanner.js';
import { DataRetentionInvitationPlanner } from './DataRetentionInvitationPlanner.js';
import { DataRetentionMemberPlanner } from './DataRetentionMemberPlanner.js';
import { DataRetentionOrderPlanner } from './DataRetentionOrderPlanner.js';
import { DataRetentionPaymentPlanner } from './DataRetentionPaymentPlanner.js';
import type { DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { DataRetentionPlannerSources } from './DataRetentionPlannerSources.js';
import { getDecisionMatchKey, recheckPlannedItem } from './DataRetentionPlanner.js';

const logger = logs.getLogger('@stamhoofd/backend');

const RECHECK_BATCH_SIZE = 200;

/**
 * A recalculation that started longer ago is not reported anymore: its server stopped before it could clear it.
 */
const RECALCULATION_TIMEOUT = 60 * 60 * 1000;

/**
 * Every type of data in the plan. A new type of data adds its planner here.
 */
export async function createDataRetentionPlanners(): Promise<DataRetentionObjectPlanner[]> {
    const sources = await DataRetentionPlannerSources.load();
    return [
        DataRetentionMemberPlanner.create(sources),
        DataRetentionInvitationPlanner.create(sources),
        DataRetentionOrderPlanner.create(sources),
        DataRetentionDocumentPlanner.create(sources),
        DataRetentionEmailPlanner.create(sources),
        DataRetentionAccountPlanner.create(sources),
        DataRetentionPaymentPlanner.create(sources),
        DataRetentionAuditLogPlanner.create(sources),
    ];
}

export class DataRetentionPlanService {
    /**
     * The plan that is shown and will run next: recorded, and not executed or closed yet.
     */
    static async getCurrentPlan(organizationId: string | null): Promise<DataRetentionPlan | null> {
        return await DataRetentionPlan.select()
            .where('tenantId', TenantContext.currentOrRoot.tenantId)
            .where('organizationId', organizationId)
            .whereNot('recordedAt', null)
            .where('closedAt', null)
            .orderBy('periodStart', 'DESC')
            .first(false);
    }

    static async getSummary(
        organizationId: string | null,
        now = new Date(),
    ): Promise<DataRetentionPlanSummary> {
        const plan = await this.getCurrentPlan(organizationId);
        if (!plan) {
            const run = await DataRetentionRun.select()
                .where('tenantId', TenantContext.currentOrRoot.tenantId)
                .first(false);
            return DataRetentionPlanSummary.create({
                executeAt: getDataRetentionPeriod(now).end,
                planning: !!run?.phase,
            });
        }

        const recalculating = this.isRecalculating(plan, now);
        if (!plan.currentCounts || !plan.cancelledCounts || !plan.heldCounts) {
            await this.countSummary(plan);
            if (!recalculating) {
                // During a recalculation the counts change: the recalculation stores them when it is done
                await plan.save();
            }
        }

        return DataRetentionPlanSummary.create({
            id: plan.id,
            executeAt: plan.executeAt,
            recordedAt: plan.recordedAt,
            recalculatedAt: plan.recalculatedAt,
            recalculating,
            planned: plan.currentCounts ?? [],
            cancelled: plan.cancelledCounts ?? [],
            held: plan.heldCounts ?? [],
            termNames: plan.termNames,
        });
    }

    /**
     * Counts what the summary shows into the plan, without saving it. Reads every item of the plan, so the summary only
     * does this when the counts were cleared (clearSummaryCounts).
     */
    static async countSummary(plan: DataRetentionPlan) {
        plan.currentCounts = await this.addAuditLogCutoffs(
            plan.id,
            await this.countPlanned(plan.id),
        );
        plan.cancelledCounts = await this.countCancelled(plan.id);
        plan.heldCounts = await this.countHeld(plan.id);
    }

    /**
     * After items of the plan were executed or cancelled: the summary counts them again when it is loaded.
     */
    static async clearSummaryCounts(planId: string) {
        await SQL.update(DataRetentionPlan.table)
            .set('currentCounts', null)
            .set('cancelledCounts', null)
            .set('heldCounts', null)
            .where('id', planId)
            .update();
    }

    /**
     * Items that will run: not held and not cancelled. With executed, only the items that ran.
     */
    static async countPlanned(
        planId: string,
        { executed = false }: { executed?: boolean } = {},
    ): Promise<DataRetentionPlanCount[]> {
        const query = SQL.select(
            SQL.column('objectType'),
            SQL.column('action'),
            SQL.column('key'),
            new SQLSelectAs(new SQLSum(SQL.column('objectCount')), new SQLAlias('data__count')),
        )
            .from(DataRetentionPlannedItem.table)
            .where('planId', planId)
            .where('heldBy', null)
            .where('cancelledAt', null);
        if (executed) {
            query.whereNot('executedAt', null);
        }
        const rows = await query
            .groupBy(SQL.column('objectType'), SQL.column('action'), SQL.column('key'))
            .fetch();

        return rows
            .map((row) => {
                const item = row[DataRetentionPlannedItem.table];
                return DataRetentionPlanCount.create({
                    objectType: item.objectType as DataRetentionObjectType,
                    action: item.action as DataRetentionAction,
                    key: item.key as string | null,
                    count: Number(row.data.count),
                });
            })
            .sort((a, b) => b.count - a.count);
    }

    /**
     * Each planned audit log item holds the lines of one type, so the row of a type can tell before which date they are deleted.
     */
    private static async addAuditLogCutoffs(planId: string, rows: DataRetentionPlanCount[]) {
        if (!rows.some((row) => row.objectType === DataRetentionObjectType.AuditLog)) {
            return rows;
        }
        const items = await DataRetentionPlannedItem.select('id', 'key', 'fields')
            .where('planId', planId)
            .where('objectType', DataRetentionObjectType.AuditLog)
            .where('heldBy', null)
            .where('cancelledAt', null)
            .fetch();
        for (const row of rows) {
            if (row.objectType !== DataRetentionObjectType.AuditLog) {
                continue;
            }
            const befores = items
                .filter((item) => item.key === row.key && item.fields?.before)
                .map((item) => item.fields!.before!.getTime());
            row.before = befores.length > 0 ? new Date(Math.max(...befores)) : null;
        }
        return rows;
    }

    private static async countCancelled(planId: string) {
        const rows = await SQL.select(
            SQL.column('objectType'),
            SQL.column('cancelReason'),
            new SQLSelectAs(new SQLSum(SQL.column('objectCount')), new SQLAlias('data__count')),
        )
            .from(DataRetentionPlannedItem.table)
            .where('planId', planId)
            .whereNot('cancelledAt', null)
            .groupBy(SQL.column('objectType'), SQL.column('cancelReason'))
            .fetch();

        const reasons = Object.values(DataRetentionCancelReason);
        return rows
            .map((row) =>
                DataRetentionPlanCancelledCount.create({
                    objectType: row[DataRetentionPlannedItem.table]
                        .objectType as DataRetentionObjectType,
                    reason: row[DataRetentionPlannedItem.table]
                        .cancelReason as DataRetentionCancelReason,
                    count: Number(row.data.count),
                }),
            )
            .sort((a, b) => reasons.indexOf(a.reason) - reasons.indexOf(b.reason));
    }

    private static async countHeld(planId: string) {
        const items = await DataRetentionPlannedItem.select(
            'id',
            'objectType',
            'heldBy',
            'objectCount',
        )
            .where('planId', planId)
            .whereNot('heldBy', null)
            .fetch();

        const counts = new Map<string, number>();
        const keyOf = (objectType: DataRetentionObjectType, reason: DataRetentionHoldReason) =>
            objectType + '/' + reason;
        for (const item of items) {
            for (const reason of item.heldBy ?? []) {
                const key = keyOf(item.objectType, reason);
                counts.set(key, (counts.get(key) ?? 0) + item.objectCount);
            }
        }
        return Object.values(DataRetentionObjectType).flatMap((objectType) =>
            Object.values(DataRetentionHoldReason)
                .filter((reason) => counts.has(keyOf(objectType, reason)))
                .map((reason) =>
                    DataRetentionPlanHeldCount.create({
                        objectType,
                        reason,
                        count: counts.get(keyOf(objectType, reason))!,
                    }),
                ),
        );
    }

    static isRecalculating(plan: DataRetentionPlan, now = new Date()) {
        return (
            !!plan.recalculationStartedAt &&
            plan.recalculationStartedAt.getTime() > now.getTime() - RECALCULATION_TIMEOUT
        );
    }

    /**
     * From executeAt, the cron executes the plan: a recalculation at the same time would cancel items that are being
     * executed. In production the cron only starts an hour later (see crons/data-retention.ts), so a recalculation
     * that started before executeAt is finished by then.
     */
    static isExecuting(plan: DataRetentionPlan, now = new Date()) {
        return plan.executeAt <= now;
    }

    /**
     * Starts recalculating in the background, so a large plan does not run into the request timeout. Does nothing
     * when the plan is already being recalculated, on any server, or is being executed.
     */
    static async startRecalculate(plan: DataRetentionPlan) {
        if (this.isExecuting(plan)) {
            return;
        }
        const startedAt = new Date();
        startedAt.setMilliseconds(0);

        // Claims the recalculation in one statement, so two servers cannot both start one
        const { changedRows } = await SQL.update(DataRetentionPlan.table)
            .set('recalculationStartedAt', startedAt)
            .where('id', plan.id)
            .where(
                SQL.where('recalculationStartedAt', null).or(
                    'recalculationStartedAt',
                    '<',
                    new Date(startedAt.getTime() - RECALCULATION_TIMEOUT),
                ),
            )
            .update();
        if (changedRows === 0) {
            return;
        }

        QueueHandler.schedule({
            queue: 'data-retention-plan-recalculation',
            id: plan.id,
            handler: async () => {
                try {
                    await this.recalculate(plan);
                } finally {
                    await SQL.update(DataRetentionPlan.table)
                        .set('recalculationStartedAt', null)
                        .where('id', plan.id)
                        .where('recalculationStartedAt', startedAt)
                        .update();
                }
            },
        }).catch((e: unknown) => {
            void reportException({
                error: e,
                boundary: 'backend.data_retention.recalculate_plan',
                logger,
                body: 'Failed to recalculate a data retention plan',
                attributes: {
                    planId: plan.id,
                    errorType: errorDiagnostics(e).errorType,
                },
            });
        });
    }

    /**
     * Checks the open items of the plan again with the current data and terms. What is not due anymore gets a reason,
     * and stays cancelled. Never adds anything: what became due since, is in the next plan.
     */
    static async recalculate(plan: DataRetentionPlan, now = new Date()) {
        if (this.isExecuting(plan, now)) {
            return;
        }
        let cursor: string | null = null;
        const planners = await createDataRetentionPlanners();
        while (true) {
            const items = await this.getOpenItems([plan.id], cursor, RECHECK_BATCH_SIZE);
            if (items.length === 0) {
                break;
            }
            await this.recheckItems(planners, items, plan.executeAt, now, { execute: false });
            cursor = items[items.length - 1].id;
        }
        await this.countSummary(plan);
        plan.recalculatedAt = now;
        await plan.save();
    }

    /**
     * Items that are not held, cancelled or executed yet, in id order after the cursor.
     */
    static async getOpenItems(
        planIds: string[],
        cursor: string | null,
        limit: number,
    ): Promise<DataRetentionPlannedItem[]> {
        if (planIds.length === 0) {
            return [];
        }
        return await DataRetentionPlannedItem.select()
            .where('planId', planIds)
            .where('heldBy', null)
            .where('cancelledAt', null)
            .where('executedAt', null)
            .where('id', SQLWhereSign.Greater, cursor ?? '')
            .orderBy('id', 'ASC')
            .limit(limit)
            .fetch();
    }

    /**
     * Plans the objects of these items again, and cancels what is not due anymore. With execute, runs the rest:
     * only what is in both plans.
     */
    static async recheckItems(
        planners: DataRetentionObjectPlanner[],
        items: DataRetentionPlannedItem[],
        executeAt: Date,
        now: Date,
        options: { execute: false } | { execute: true; deadline: Date },
    ): Promise<DataRetentionPlannedItem[]> {
        const unfinished: DataRetentionPlannedItem[] = [];
        for (const planner of planners) {
            const own = items.filter((item) => planner.objectTypes.includes(item.objectType));
            if (own.length === 0) {
                continue;
            }

            const decisions = new Map(
                (await planner.evaluate(own, { executeAt, now })).map((decision) => [
                    getDecisionMatchKey(decision),
                    decision,
                ]),
            );

            const due: {
                item: DataRetentionPlannedItem;
                fields: DataRetentionPlannedFields | null;
            }[] = [];
            for (const item of own) {
                const result = recheckPlannedItem(
                    item,
                    decisions.get(getDecisionMatchKey(item)),
                    executeAt,
                );
                if ('cancelReason' in result) {
                    item.cancelledAt = now;
                    item.cancelReason = result.cancelReason;
                    await item.save();
                    continue;
                }
                due.push({ item, fields: result.fields });
            }
            if (!options.execute || due.length === 0) {
                continue;
            }

            // One file in the deletion log for the whole batch, written before anything is executed
            const log = await DeletionLogService.addBatch(
                due.flatMap(({ item, fields }) => planner.getDeletionLogEntries(item, fields)),
            );

            for (const { item, fields } of due) {
                try {
                    const executed = await planner.execute(item, fields, {
                        deadline: options.deadline,
                        log,
                    });
                    if (executed === 'unfinished') {
                        unfinished.push(item);
                        continue;
                    }
                    if (executed) {
                        item.cancelledAt = now;
                        item.cancelReason = executed.cancelReason;
                        await item.save();
                        continue;
                    }
                    item.executedAt = now;
                    await item.save();
                } catch (e) {
                    // Not executed and not cancelled: the item is left out of the executed counts
                    void reportException({
                        error: e,
                        boundary: 'backend.data_retention.execute_item',
                        logger,
                        body: 'Failed to execute a planned data retention item',
                        attributes: {
                            itemId: item.id,
                            objectType: item.objectType,
                            action: item.action,
                            errorType: errorDiagnostics(e).errorType,
                        },
                    });
                }
            }
        }
        return unfinished;
    }
}
