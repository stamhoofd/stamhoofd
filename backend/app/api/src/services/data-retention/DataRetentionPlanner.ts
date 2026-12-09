import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import type {
    DataRetentionAction,
    DataRetentionHoldReason,
    DataRetentionObjectType,
    DataRetentionPlannedFields,
} from '@stamhoofd/structures';
import { DataRetentionCancelReason } from '@stamhoofd/structures';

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

export function isDecisionDue(decision: DataRetentionDecision, executeAt: Date): boolean {
    return decision.dueAt !== null && decision.dueAt <= executeAt;
}

/**
 * Plans one or more object types. To add a type of data to the plan, implement this and add it to dataRetentionPlanners.
 */
export interface DataRetentionObjectPlanner {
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
    ): Promise<{ cursor: string; decisions: DataRetentionDecision[] } | null>;

    /**
     * All decisions (also those that are not due) for the objects of these items, to check the items again.
     * An object that is gone has no decisions. A due decision for data that is gone is left out.
     */
    evaluate(
        items: DataRetentionPlannedItem[],
        options: { executeAt: Date; now: Date },
    ): Promise<DataRetentionDecision[]>;

    /**
     * fields is what is still due of item.fields. Can lower item.objectCount to what was executed; the caller saves the item.
     */
    execute(item: DataRetentionPlannedItem, fields: DataRetentionPlannedFields | null): Promise<void>;
}

export type DataRetentionRecheckResult =
    | { cancelReason: DataRetentionCancelReason }
    | { fields: DataRetentionPlannedFields | null };

/**
 * Checks a planned item again with the current decision for the same object, action and key.
 * Only what is in both is executed: never more than what was planned.
 */
export function recheckPlannedItem(
    item: Pick<DataRetentionPlannedItem, 'termMonths' | 'startAt' | 'fields'>,
    current: DataRetentionDecision | undefined,
    executeAt: Date,
): DataRetentionRecheckResult {
    if (!current) {
        return { cancelReason: DataRetentionCancelReason.Deleted };
    }

    if (!isDecisionDue(current, executeAt)) {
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
