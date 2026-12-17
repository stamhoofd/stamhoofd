import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import type {
    DataRetentionAction,
    DataRetentionHoldReason,
    DataRetentionObjectType,
    DataRetentionPlannedFields,
    DataRetentionPlanStatisticMetric,
} from '@stamhoofd/structures';
import {
    buildDataRetentionContext,
    DataRetentionCancelReason,
    DataRetentionTermStart,
} from '@stamhoofd/structures';

import type { DeletionLogBatch, DeletionLogRef } from '../DeletionLogService.js';

/**
 * For terms that never depend on record categories, events or webshops, e.g. of payments, accounts or audit logs.
 * The same in both user modes: without categories and events, nothing in it depends on the mode.
 */
export const emptyDataRetentionContext = buildDataRetentionContext({
    platformCategories: [],
    organizationCategories: [],
    groups: [],
});

/**
 * What the current terms and data say about one action on one object, for one key.
 */
export type DataRetentionDecision = {
    objectType: DataRetentionObjectType;
    objectId: string;
    /**
     * The level whose plan this belongs to: null for the platform.
     */
    organizationId: string | null;
    action: DataRetentionAction;
    key: string | null;
    /**
     * How administrators know the key, e.g. the name of a record category. Null for keys without a name of their own.
     */
    keyName: string | null;
    fields: DataRetentionPlannedFields | null;
    /**
     * Null when the term is never.
     */
    termMonths: number | null;
    startAt: Date;
    /**
     * Set when termMonths and startAt are the term after last checked, because that one passes first.
     */
    termStart?: DataRetentionTermStart | null;
    /**
     * When the data was last checked, when the key has a term after last checked. Tells whether data was checked again.
     */
    reviewedStartAt?: Date | null;
    /**
     * Null when the term is never.
     */
    dueAt: Date | null;
    /**
     * Only filled in when the decision is due.
     */
    heldBy: DataRetentionHoldReason[];
    /**
     * How many objects the decision is about, when it is more than one (audit log lines of one type).
     */
    objectCount?: number;
};

/**
 * Added to the statistics of the plan of this level: counts are summed, maxSize is the largest.
 */
export type DataRetentionStatistic = {
    organizationId: string | null;
    objectType: DataRetentionObjectType;
    metric: DataRetentionPlanStatisticMetric;
    count: number;
    maxSize: number;
};

export type DataRetentionPlanBatch = {
    cursor: string;
    decisions: DataRetentionDecision[];
    statistics?: DataRetentionStatistic[];
};

export function isDecisionDue(decision: DataRetentionDecision, executeAt: Date): boolean {
    return decision.dueAt !== null && decision.dueAt <= executeAt;
}

/**
 * Plans one or more object types. To add a type of data to the plan, implement this and add it to
 * createDataRetentionPlanners.
 */
export interface DataRetentionObjectPlanner {
    /**
     * Stored in DataRetentionRun.objectType while the run plans with this planner, so a run continues with it on the
     * next call. Unique, and never changed: a run that stored the old name would plan everything again.
     */
    readonly name: string;

    /**
     * The object types of the items this planner creates and executes.
     */
    readonly objectTypes: DataRetentionObjectType[];

    /**
     * The next batch after the cursor, with only the decisions to record: due, with the data still present,
     * and without decisions that another decision of the same object already covers.
     * Returns null when there is nothing left.
     */
    planBatch(
        cursor: string | null,
        options: { executeAt: Date; now: Date; limit: number },
    ): Promise<DataRetentionPlanBatch | null>;

    /**
     * All decisions (also those that are not due) for the objects of these items, to check the items again.
     * An object that is gone has no decisions. A due decision for data that is gone is left out.
     */
    evaluate(
        items: DataRetentionPlannedItem[],
        options: { executeAt: Date; now: Date },
    ): Promise<DataRetentionDecision[]>;

    /**
     * What executing the item writes to the deletion log, so a restored backup gets it deleted or anonymized again.
     * Empty when it changes nothing that a backup brings back (e.g. erasing fields) or replaying is not needed.
     */
    getDeletionLogEntries(
        item: DataRetentionPlannedItem,
        fields: DataRetentionPlannedFields | null,
    ): DeletionLogRef[];

    /**
     * fields is what is still due of item.fields. Can lower item.objectCount to what was executed; the caller saves the item.
     * Returns 'unfinished' when it stopped at the deadline: the item stays open and the next call executes it again.
     * Returns a cancel reason when the data changed since it was checked again, and nothing was executed.
     *
     * log already holds the entries of getDeletionLogEntries. What is not deleted or anonymized after all must be
     * removed from it.
     */
    execute(
        item: DataRetentionPlannedItem,
        fields: DataRetentionPlannedFields | null,
        options: { deadline: Date; log: DeletionLogBatch },
    ): Promise<void | 'unfinished' | { cancelReason: DataRetentionCancelReason }>;
}

export type DataRetentionRecheckResult =
    | { cancelReason: DataRetentionCancelReason }
    | { fields: DataRetentionPlannedFields | null };

/**
 * Checks a planned item again with the current decision for the same object, action and key.
 * Only what is in both is executed: never more than what was planned.
 */
export function recheckPlannedItem(
    item: Pick<DataRetentionPlannedItem, 'termMonths' | 'startAt' | 'fields' | 'termStart'>,
    current: DataRetentionDecision | undefined,
    executeAt: Date,
): DataRetentionRecheckResult {
    if (!current) {
        return { cancelReason: DataRetentionCancelReason.Deleted };
    }

    if (!isDecisionDue(current, executeAt)) {
        if (item.termStart === DataRetentionTermStart.Reviewed) {
            // The start of the planned term is the same as before, so the term after last checked is longer or gone
            if (current.reviewedStartAt && item.startAt && current.reviewedStartAt > item.startAt) {
                return { cancelReason: DataRetentionCancelReason.Reviewed };
            }
            return { cancelReason: DataRetentionCancelReason.TermExtended };
        }
        if (
            current.termMonths === null ||
            (item.termMonths !== null && current.termMonths > item.termMonths)
        ) {
            return { cancelReason: DataRetentionCancelReason.TermExtended };
        }
        return { cancelReason: DataRetentionCancelReason.LaterStart };
    }

    if (current.heldBy.length > 0) {
        return { cancelReason: DataRetentionCancelReason.Held };
    }

    if (!item.fields) {
        return { fields: null };
    }

    const fields = item.fields.clone();
    if (fields.balanceItemIds.length > 0 || fields.paymentIds.length > 0) {
        // Payment groups are only deleted as a whole: a part that was not planned means the group changed
        const planned = new Set([
            ...fields.balanceItemIds,
            ...fields.paymentIds,
            ...fields.invoiceIds,
        ]);
        const parts = current.fields ?? fields;
        if (
            [...parts.balanceItemIds, ...parts.paymentIds, ...parts.invoiceIds].some(
                (id) => !planned.has(id),
            )
        ) {
            return { cancelReason: DataRetentionCancelReason.LaterStart };
        }
        fields.balanceItemIds = [...parts.balanceItemIds];
        fields.paymentIds = [...parts.paymentIds];
        fields.invoiceIds = [...parts.invoiceIds];
        return { fields };
    }
    if (fields.before !== null) {
        // Audit logs: only the lines that are due in both
        const currentBefore = current.fields?.before ?? null;
        if (currentBefore === null) {
            return { cancelReason: DataRetentionCancelReason.Deleted };
        }
        if (currentBefore < fields.before) {
            fields.before = currentBefore;
        }
        return { fields };
    }
    if (fields.field !== null && current.fields?.field !== fields.field) {
        fields.field = null;
    }
    if (fields.orderField !== null && current.fields?.orderField !== fields.orderField) {
        fields.orderField = null;
    }
    fields.recordIds = fields.recordIds.filter((id) => current.fields?.recordIds.includes(id));
    if (fields.field === null && fields.orderField === null && fields.recordIds.length === 0) {
        return { cancelReason: DataRetentionCancelReason.Deleted };
    }
    return { fields };
}

export function getDecisionMatchKey(
    value: Pick<DataRetentionDecision, 'objectType' | 'objectId' | 'action' | 'key'>,
): string {
    return [value.objectType, value.objectId, value.action, value.key ?? ''].join('/');
}
