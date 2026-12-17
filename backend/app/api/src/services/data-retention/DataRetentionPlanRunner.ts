import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import type { DataRetentionRun } from '@stamhoofd/models';
import {
    DataRetentionPlan,
    DataRetentionPlannedItem,
    DataRetentionRunPhase,
    Platform,
} from '@stamhoofd/models';
import { SQLWhereSign } from '@stamhoofd/node-sql';
import type { DataRetentionObjectType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import {
    DataRetentionPlanStatistic,
    getDataRetentionPeriod,
    isDataRetentionExecutionEnabled,
} from '@stamhoofd/structures';

import { TenantContext } from '../../helpers/TenantContext.js';
import { DataRetentionAuditLogService } from './DataRetentionAuditLogService.js';
import {
    addDataRetentionPlannedItemParts,
    insertDataRetentionPlannedItems,
} from './DataRetentionPlannedItemParts.js';
import { DataRetentionPlanEmail } from './DataRetentionPlanEmail.js';
import type {
    DataRetentionDecision,
    DataRetentionObjectPlanner,
    DataRetentionStatistic,
} from './DataRetentionPlanner.js';
import {
    createDataRetentionPlanners,
    DataRetentionPlanService,
} from './DataRetentionPlanService.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';

const logger = logs.getLogger('@stamhoofd/backend');

const BATCH_SIZE = 100;

/**
 * A plan is only announced, and so executed, when it is recorded at most this many days after the start of its period.
 * Later (e.g. a run that took a week, or the feature turned on halfway a period) the notice would be too short:
 * the plan is still shown, but closed without executing anything, and the next plan takes what is due.
 */
const MAXIMUM_ANNOUNCEMENT_DELAY_DAYS = 7;

function isAnnouncedInTime(periodStart: Date, now: Date): boolean {
    return (
        now <=
        Formatter.luxon(periodStart).plus({ days: MAXIMUM_ANNOUNCEMENT_DELAY_DAYS }).toJSDate()
    );
}

/**
 * Runs once per period, in portions over several calls (and nights when needed):
 * 1. Execute: checks the items of the previous plans again, and executes only what is still due.
 * 2. Plan: records the plan of the new period, for everything that is due by the start of the next period.
 * 3. Notify: marks the new plans as recorded, logs their counts and emails the main administrators. A plan with only
 *    statistics and nothing planned is not recorded: nobody sees it, and it is closed with the others.
 */
export class DataRetentionPlanRunner {
    /**
     * Returns true when the run of the current period is complete.
     */
    static async continueRun(
        run: DataRetentionRun,
        {
            now = new Date(),
            deadline,
            batchSize = BATCH_SIZE,
            maxBatches = Infinity,
        }: { now?: Date; deadline: Date; batchSize?: number; maxBatches?: number },
    ): Promise<boolean> {
        const period = getDataRetentionPeriod(now);

        if (!run.phase) {
            if (run.periodStart && run.periodStart >= period.start) {
                return true;
            }
            run.phase = DataRetentionRunPhase.Execute;
            run.periodStart = period.start;
            run.objectType = null;
            run.cursor = null;
            run.startedAt = now;
            run.finishedAt = null;
            run.delayReportedAt = null;
            await run.save();
        }

        const periodStart = run.periodStart!;
        const executeAt = getDataRetentionPeriod(periodStart).end;
        const platform = await Platform.getSharedStruct();
        const executeEnabled = isDataRetentionExecutionEnabled(platform.config.featureFlags);
        const planners = await createDataRetentionPlanners();

        let batches = 0;
        while (Date.now() < deadline.getTime() && batches < maxBatches) {
            switch (run.phase) {
                case DataRetentionRunPhase.Execute: {
                    if (
                        await this.continueExecute(run, planners, {
                            now,
                            deadline,
                            batchSize,
                            executeEnabled,
                        })
                    ) {
                        batches += 1;
                        break;
                    }
                    run.phase = DataRetentionRunPhase.Plan;
                    run.objectType = planners[0].name;
                    run.cursor = null;
                    break;
                }

                case DataRetentionRunPhase.Plan: {
                    const index = planners.findIndex((planner) => planner.name === run.objectType);
                    if (index === -1) {
                        // E.g. a planner that was renamed or removed: planning again replaces what was planned
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Unknown data retention planner in the run: planning starts again',
                            attributes: { planner: run.objectType ?? '' },
                        });
                        run.objectType = planners[0].name;
                        run.cursor = null;
                        break;
                    }
                    const planner = planners[index];
                    const batch = await planner.planBatch(run.cursor, {
                        executeAt,
                        now,
                        limit: batchSize,
                    });
                    if (batch) {
                        await this.recordDecisions(
                            batch.decisions,
                            planner.objectTypes,
                            periodStart,
                            executeAt,
                        );
                        await this.recordStatistics(batch.statistics ?? [], periodStart, executeAt);
                        run.cursor = batch.cursor;
                        batches += 1;
                        break;
                    }
                    const next = planners.at(index + 1);
                    run.objectType = next?.name ?? null;
                    run.cursor = null;
                    if (!next) {
                        run.phase = DataRetentionRunPhase.Notify;
                    }
                    break;
                }

                case DataRetentionRunPhase.Notify: {
                    const result = await this.notify(periodStart, now, executeEnabled, deadline);
                    if (result === 'deadline') {
                        batches += 1;
                        break;
                    }
                    if (result === 'failed') {
                        // The next call emails the plans that failed again
                        await run.save();
                        return false;
                    }
                    run.phase = null;
                    run.objectType = null;
                    run.cursor = null;
                    run.finishedAt = now;
                    await run.save();
                    return true;
                }

                default:
                    return true;
            }
            await run.save();
        }

        await run.save();
        return false;
    }

    /**
     * Executes the next batch of the plans of earlier periods. Returns false when nothing is left, after closing those plans.
     * Without the execute flag, those plans are closed without executing anything. So are plans that were never emailed
     * to the main administrators (announcedAt), e.g. because execution was turned on after they were recorded.
     */
    private static async continueExecute(
        run: DataRetentionRun,
        planners: DataRetentionObjectPlanner[],
        {
            now,
            deadline,
            batchSize,
            executeEnabled,
        }: { now: Date; deadline: Date; batchSize: number; executeEnabled: boolean },
    ): Promise<boolean> {
        const plans = await DataRetentionPlan.select()
            .where('tenantId', run.tenantId)
            .where('closedAt', null)
            .where('periodStart', SQLWhereSign.Less, run.periodStart!)
            .fetch();

        const announced = plans.filter((plan) => plan.announcedAt !== null);
        if (executeEnabled) {
            const items = await DataRetentionPlanService.getOpenItems(
                announced.map((plan) => plan.id),
                run.cursor,
                batchSize,
            );
            if (items.length > 0) {
                const unfinished = new Set<string>();
                for (const plan of announced) {
                    const own = items.filter((item) => item.planId === plan.id);
                    if (own.length > 0) {
                        const result = await DataRetentionPlanService.recheckItems(
                            planners,
                            own,
                            plan.executeAt,
                            now,
                            { execute: true, deadline },
                        );
                        for (const item of result) {
                            unfinished.add(item.id);
                        }
                        await DataRetentionPlanService.clearSummaryCounts(plan.id);
                    }
                }
                // The next call starts again at the first item that is not finished
                const firstUnfinished = items.findIndex((item) => unfinished.has(item.id));
                run.cursor =
                    firstUnfinished === -1
                        ? items[items.length - 1].id
                        : firstUnfinished === 0
                          ? run.cursor
                          : items[firstUnfinished - 1].id;
                return true;
            }
        }

        for (const plan of plans) {
            if (executeEnabled && plan.announcedAt) {
                plan.executedCounts = await DataRetentionPlanService.countPlanned(plan.id, {
                    executed: true,
                });
                await DataRetentionAuditLogService.logPlanExecuted(plan);
            }
            plan.closedAt = now;
            await plan.save();
            await DataRetentionPlannedItem.delete().where('planId', plan.id);
        }
        return false;
    }

    private static async getPeriodPlans(periodStart: Date): Promise<DataRetentionPlan[]> {
        return await DataRetentionPlan.select()
            .where('tenantId', TenantContext.currentOrRoot.tenantId)
            .where('periodStart', periodStart)
            .fetch();
    }

    private static async getOrCreatePlan(
        plans: Map<string | null, DataRetentionPlan>,
        organizationId: string | null,
        periodStart: Date,
        executeAt: Date,
    ): Promise<DataRetentionPlan> {
        let plan = plans.get(organizationId);
        if (!plan) {
            plan = new DataRetentionPlan();
            plan.tenantId = TenantContext.currentOrRoot.tenantId;
            plan.organizationId = organizationId;
            plan.periodStart = periodStart;
            plan.executeAt = executeAt;
            await plan.save();
            plans.set(organizationId, plan);
        }
        return plan;
    }

    /**
     * A batch that runs again after a crash adds its statistics again: they are an indication, not an exact count.
     */
    private static async recordStatistics(
        statistics: DataRetentionStatistic[],
        periodStart: Date,
        executeAt: Date,
    ) {
        if (statistics.length === 0) {
            return;
        }
        const plans = new Map(
            (await this.getPeriodPlans(periodStart)).map((plan) => [plan.organizationId, plan]),
        );
        const changedPlans = new Set<DataRetentionPlan>();
        for (const statistic of statistics) {
            const plan = await this.getOrCreatePlan(
                plans,
                statistic.organizationId,
                periodStart,
                executeAt,
            );
            const list = plan.statistics ?? [];
            let row = list.find(
                (existing) =>
                    existing.objectType === statistic.objectType &&
                    existing.metric === statistic.metric,
            );
            if (!row) {
                row = DataRetentionPlanStatistic.create({
                    objectType: statistic.objectType,
                    metric: statistic.metric,
                });
                list.push(row);
            }
            row.count += statistic.count;
            row.maxSize = Math.max(row.maxSize, statistic.maxSize);
            // Assign a new array: the column only saves when it changed
            plan.statistics = [...list];
            changedPlans.add(plan);
        }
        for (const plan of changedPlans) {
            await plan.save();
        }
    }

    private static async recordDecisions(
        decisions: DataRetentionDecision[],
        objectTypes: DataRetentionObjectType[],
        periodStart: Date,
        executeAt: Date,
    ) {
        if (decisions.length === 0) {
            return;
        }

        const plans = new Map(
            (await this.getPeriodPlans(periodStart)).map((plan) => [plan.organizationId, plan]),
        );

        // A batch that ran before but was not saved (e.g. a deploy halfway) is planned again.
        // Only items of this planner: another type of object can have the same id (audit logs use the organization id).
        const objectIds = [...new Set(decisions.map((decision) => decision.objectId))];
        if (plans.size > 0) {
            await DataRetentionPlannedItem.delete()
                .where(
                    'planId',
                    [...plans.values()].map((plan) => plan.id),
                )
                .where('objectType', objectTypes)
                .where('objectId', objectIds);
        }

        const changedPlans = new Set<DataRetentionPlan>();
        const items: DataRetentionPlannedItem[] = [];
        for (const decision of decisions) {
            const plan = await this.getOrCreatePlan(
                plans,
                decision.organizationId,
                periodStart,
                executeAt,
            );

            if (decision.key && decision.keyName && !plan.termNames.has(decision.key)) {
                plan.termNames.set(decision.key, decision.keyName);
                changedPlans.add(plan);
            }

            const item = new DataRetentionPlannedItem();
            item.planId = plan.id;
            item.organizationId = decision.organizationId;
            item.objectType = decision.objectType;
            item.objectId = decision.objectId;
            item.action = decision.action;
            item.key = decision.key;
            item.fields = decision.fields;
            item.objectCount = decision.objectCount ?? 1;
            item.termMonths = decision.termMonths;
            item.startAt = decision.startAt;
            item.termStart = decision.termStart ?? null;
            item.heldBy = decision.heldBy.length > 0 ? decision.heldBy : null;
            items.push(item);
        }
        await insertDataRetentionPlannedItems(items);
        // Not in one transaction with the items: when the parts are missing after a crash, the cursor of the run has not
        // moved yet, so the batch is planned again and the delete above removes the items (and their parts) first.
        await addDataRetentionPlannedItemParts(items);

        for (const plan of changedPlans) {
            // termNames is a Map: mark it as changed
            plan.termNames = new Map(plan.termNames);
            await plan.save();
        }
    }

    /**
     * Records and announces the plans of the period. Returns 'deadline' when the deadline passed before every plan was
     * done, and 'failed' when the email of a plan failed: the other plans are still announced, and the next call
     * continues, also with a plan that was recorded but not yet emailed. A plan that can't be announced in time anymore
     * is not emailed again, so a failing email never keeps the run from finishing.
     */
    private static async notify(
        periodStart: Date,
        now: Date,
        executeEnabled: boolean,
        deadline: Date,
    ): Promise<'done' | 'deadline' | 'failed'> {
        const terms = await DataRetentionTerms.load();
        let failed = false;
        for (const plan of await this.getPeriodPlans(periodStart)) {
            if (Date.now() >= deadline.getTime()) {
                return 'deadline';
            }
            if (!plan.recordedAt) {
                const hasItems = await DataRetentionPlannedItem.select('id')
                    .where('planId', plan.id)
                    .first(false);
                if (!hasItems) {
                    continue;
                }
                plan.counts = await DataRetentionPlanService.countPlanned(plan.id);
                await DataRetentionPlanService.countSummary(plan);
                plan.terms = terms.getPlanTerms(plan.organizationId);
                plan.recordedAt = now;
                await plan.save();
                await DataRetentionAuditLogService.logPlanRecorded(plan);
            }

            if (executeEnabled && !plan.announcedAt && isAnnouncedInTime(periodStart, now)) {
                const previous = await DataRetentionPlan.select()
                    .where('tenantId', plan.tenantId)
                    .where('organizationId', plan.organizationId)
                    .where('periodStart', SQLWhereSign.Less, plan.periodStart)
                    .whereNot('recordedAt', null)
                    .orderBy('periodStart', 'DESC')
                    .first(false);
                try {
                    await DataRetentionPlanEmail.send(plan, previous);
                } catch (e) {
                    failed = true;
                    void reportException({
                        error: e,
                        boundary: 'backend.data_retention.email_plan',
                        logger,
                        body: 'Failed to email a data retention plan',
                        attributes: { planId: plan.id, errorType: errorDiagnostics(e).errorType },
                    });
                    continue;
                }

                // Only after the email: a plan whose email failed is never executed
                plan.announcedAt = now;
                await plan.save();
            }
        }
        return failed ? 'failed' : 'done';
    }
}
