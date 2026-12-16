import { DataRetentionPlannedItem } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';

/**
 * Stores the balance items and payments of the planned payment groups in DataRetentionPlannedItem.partsTable,
 * in one insert for all items.
 */
export async function addDataRetentionPlannedItemParts(items: DataRetentionPlannedItem[]) {
    const rows: [string, string][] = [];
    for (const item of items) {
        const ids = new Set([...(item.fields?.balanceItemIds ?? []), ...(item.fields?.paymentIds ?? [])]);
        for (const id of ids) {
            rows.push([item.id, id]);
        }
    }
    if (rows.length === 0) {
        return;
    }
    await SQL.insert(DataRetentionPlannedItem.partsTable)
        .columns('plannedItemId', 'objectId')
        .values(...rows)
        .insert();
}
