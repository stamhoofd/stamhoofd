import { DataRetentionPlannedItem } from '@stamhoofd/models';
import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    SQL,
    SQLConcat,
    SQLJsonContains,
    SQLValueType,
} from '@stamhoofd/node-sql';
import type { DataRetentionObjectType } from '@stamhoofd/structures';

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
        fieldsArray,
    }: {
        /**
         * For a planned item about several objects (a payment group): the array in fields that holds their ids.
         * JSON columns are stored as { value, version }.
         */
        fieldsArray?: 'balanceItemIds' | 'paymentIds';
    } = {},
) {
    const query = SQL.select()
        .from(SQL.table(table))
        .where(SQL.column(table, 'objectType'), objectType);
    if (fieldsArray) {
        query.where(
            new SQLJsonContains(
                SQL.column(table, 'fields'),
                new SQLConcat(SQL.scalar('"'), SQL.column(parentTable, 'id'), SQL.scalar('"')),
                SQL.scalar('$.value.' + fieldsArray),
            ),
        );
    } else {
        query.where(SQL.column(table, 'objectId'), SQL.column(parentTable, 'id'));
    }
    return createExistsFilter(query, plannedItemFilterCompilers);
}
