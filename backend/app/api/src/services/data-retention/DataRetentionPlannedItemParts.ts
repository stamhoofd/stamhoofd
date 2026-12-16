import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';

/**
 * One row per balance item and payment of a planned payment group. The tables of balance items and payments find
 * what is in a plan through the index on objectId: searching the ids in the JSON of every planned group took seconds.
 * The rows are deleted with their planned item (ON DELETE CASCADE).
 */
export const DATA_RETENTION_PLANNED_ITEM_PARTS_TABLE = 'data_retention_planned_item_parts';

export async function addDataRetentionPlannedItemParts(item: DataRetentionPlannedItem) {
    const ids = new Set([...(item.fields?.balanceItemIds ?? []), ...(item.fields?.paymentIds ?? [])]);
    if (ids.size === 0) {
        return;
    }
    await SQL.insert(DATA_RETENTION_PLANNED_ITEM_PARTS_TABLE)
        .columns('plannedItemId', 'objectId')
        .values(...[...ids].map((id) => [item.id, id]))
        .insert();
}
