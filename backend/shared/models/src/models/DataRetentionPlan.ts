import { ArrayDecoder, MapDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import {
    DataRetentionPlanCancelledCount,
    DataRetentionPlanCount,
    DataRetentionPlanHeldCount,
    DataRetentionPlanStatistic,
    DataRetentionTerm,
} from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

/**
 * The plan of one level (the platform, or an organization) for one period. What it will erase is in DataRetentionPlannedItem.
 * After execution the items are deleted, and this row keeps the counts, so the next plan can compare with them.
 */
export class DataRetentionPlan extends QueryableModel {
    static table = 'data_retention_plans';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    tenantId: string;

    /**
     * Null for the plan of the platform.
     */
    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    /**
     * The start of the period in which the plan was recorded (getDataRetentionPeriod).
     */
    @column({ type: 'datetime' })
    periodStart: Date;

    /**
     * The start of the next period: the plan runs from then on.
     */
    @column({ type: 'datetime' })
    executeAt: Date;

    /**
     * Null while the items are still being planned: the plan is not shown and not sent yet.
     */
    @column({ type: 'datetime', nullable: true })
    recordedAt: Date | null = null;

    /**
     * When the main administrators were emailed about the plan, with execution enabled. Only announced plans are executed:
     * a plan recorded while execution was off was never sent, so it is closed without executing anything.
     */
    @column({ type: 'datetime', nullable: true })
    announcedAt: Date | null = null;

    @column({ type: 'datetime', nullable: true })
    recalculatedAt: Date | null = null;

    /**
     * Set while a recalculation runs, on whichever server started it. Stored here so every server reports the same status.
     */
    @column({ type: 'datetime', nullable: true })
    recalculationStartedAt: Date | null = null;

    /**
     * When the plan stopped being the current plan: after execution, or when execution is not enabled yet.
     */
    @column({ type: 'datetime', nullable: true })
    closedAt: Date | null = null;

    /**
     * What was planned when the plan was recorded, without held items.
     */
    @column({ type: 'json', decoder: new ArrayDecoder(DataRetentionPlanCount) })
    counts: DataRetentionPlanCount[] = [];

    /**
     * What was executed. Null when the plan was not executed.
     */
    @column({ type: 'json', decoder: new ArrayDecoder(DataRetentionPlanCount), nullable: true })
    executedCounts: DataRetentionPlanCount[] | null = null;

    /**
     * What is planned now, without held and cancelled items, as shown in the summary of the plan. Counted again after a
     * recalculation, and after the plan is executed in part. Null when it has to be counted again.
     */
    @column({ type: 'json', decoder: new ArrayDecoder(DataRetentionPlanCount), nullable: true })
    currentCounts: DataRetentionPlanCount[] | null = null;

    /**
     * Like currentCounts, for the cancelled items.
     */
    @column({
        type: 'json',
        decoder: new ArrayDecoder(DataRetentionPlanCancelledCount),
        nullable: true,
    })
    cancelledCounts: DataRetentionPlanCancelledCount[] | null = null;

    /**
     * Like currentCounts, for the held items.
     */
    @column({ type: 'json', decoder: new ArrayDecoder(DataRetentionPlanHeldCount), nullable: true })
    heldCounts: DataRetentionPlanHeldCount[] | null = null;

    /**
     * What the planners skipped or only counted, for the developers. A plan with only statistics is never recorded.
     */
    @column({ type: 'json', decoder: new ArrayDecoder(DataRetentionPlanStatistic), nullable: true })
    statistics: DataRetentionPlanStatistic[] | null = null;

    /**
     * The stored terms when the plan was recorded, to warn administrators about shorter terms in the next plan.
     */
    @column({ type: 'json', decoder: new ArrayDecoder(DataRetentionTerm) })
    terms: DataRetentionTerm[] = [];

    /**
     * Names of the keys in the plan, e.g. of record categories, which can belong to groups the screens do not load.
     */
    @column({ type: 'json', decoder: new MapDecoder(StringDecoder, StringDecoder) })
    termNames: Map<string, string> = new Map();

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;
}
