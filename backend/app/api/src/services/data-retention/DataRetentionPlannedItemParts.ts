import { DataRetentionPlannedItem } from '@stamhoofd/models';
import type { SQLScalarValue } from '@stamhoofd/node-sql';
import { SQL } from '@stamhoofd/node-sql';

/**
 * Inserts new planned items in one query, with the same values save() would store. A batch of the planner has up to
 * one item per object, so saving them one by one costs a query each. No model events are sent: nothing listens to them.
 */
export async function insertDataRetentionPlannedItems(items: DataRetentionPlannedItem[]) {
    if (items.length === 0) {
        return;
    }
    const rows = items.map((item) => {
        item.beforeSave();
        return item.getChangedDatabaseProperties().fields;
    });
    const columns = Object.keys(rows[0]);
    await SQL.insert(DataRetentionPlannedItem.table)
        .columns(...columns)
        .values(...rows.map((row) => columns.map((column) => row[column] as SQLScalarValue | null)))
        .insert();
    items.forEach((item, index) => item.markSaved(rows[index]));
}

/**
 * Stores the balance items and payments of the planned payment groups in DataRetentionPlannedItem.partsTable,
 * in one insert for all items.
 */
export async function addDataRetentionPlannedItemParts(items: DataRetentionPlannedItem[]) {
    const rows: [string, string][] = [];
    for (const item of items) {
        const ids = new Set([
            ...(item.fields?.balanceItemIds ?? []),
            ...(item.fields?.paymentIds ?? []),
        ]);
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
