import { DataRetentionPlannedItem } from '@stamhoofd/models';
import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    SQL,
    SQLValueType,
} from '@stamhoofd/node-sql';
import type { DataRetentionObjectType } from '@stamhoofd/structures';

import { DATA_RETENTION_PLANNED_ITEM_PARTS_TABLE } from '../services/data-retention/DataRetentionPlannedItemParts.js';

const table = DataRetentionPlannedItem.table;

const plannedItemFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    ...(['planId', 'action', 'key', 'cancelReason'] as const).map(
        (column) =>
            [
                column,
                createColumnFilter({
                    expression: SQL.column(table, column),
                    type: SQLValueType.String,
                    nullable: column === 'key' || column === 'cancelReason',
                }),
            ] as const,
    ),
    [
        'heldBy',
        createColumnFilter({
            expression: SQL.column(table, 'heldBy'),
            type: SQLValueType.JSONArray,
            nullable: true,
        }),
    ],
]);

/**
 * Whether the object is in a plan of the data retention terms, e.g.
 * { dataRetentionPlannedItems: { $elemMatch: { planId, action, key, heldBy: null, cancelReason: null } } }.
 * Only tells which objects are in a plan: the endpoint of the table still decides which objects the user can see.
 */
export function createDataRetentionPlannedItemsFilter(
    objectType: DataRetentionObjectType,
    parentTable: string,
    {
        throughParts = false,
    }: {
        /**
         * For a planned item about several objects (a payment group): match the object through the parts of the item.
         */
        throughParts?: boolean;
    } = {},
) {
    const query = SQL.select()
        .from(SQL.table(table))
        .where(SQL.column(table, 'objectType'), objectType);
    if (throughParts) {
        query
            .join(
                SQL.join(SQL.table(DATA_RETENTION_PLANNED_ITEM_PARTS_TABLE)).where(
                    SQL.column(DATA_RETENTION_PLANNED_ITEM_PARTS_TABLE, 'plannedItemId'),
                    SQL.column(table, 'id'),
                ),
            )
            .where(SQL.column(DATA_RETENTION_PLANNED_ITEM_PARTS_TABLE, 'objectId'), SQL.column(parentTable, 'id'));
    } else {
        query.where(SQL.column(table, 'objectId'), SQL.column(parentTable, 'id'));
    }
    return createExistsFilter(query, plannedItemFilterCompilers);
}
