import type { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { expect } from 'vitest';

/**
 * Waits for rows that are read from IndexedDB. That can take more than the default second when many tests run at once.
 * The state of the table in the failure message shows whether the rows were still loading or never came.
 */
export async function waitForRows(table: TableObjectFetcher<PrivateOrderWithTickets>, read: () => unknown, expected: unknown) {
    try {
        await expect.poll(read, { timeout: 5_000 }).toEqual(expected);
    } catch (error) {
        if (error instanceof Error) {
            const state = {
                loading: table.fetchingData,
                counting: table.fetchingCount || table.fetchingFilteredCount,
                retrying: table.retryTimer !== null,
                error: table.errorState?.message ?? null,
                rows: table.objects.length,
                total: table.totalFilteredCount,
            };
            error.message += `\nTable: ${JSON.stringify(state)}`;
        }
        throw error;
    }
}

/**
 * Stores many items in small transactions. The test files run at the same time and share the storage of the browser,
 * so one transaction with thousands of items makes the other tests wait.
 */
export async function putInBatches<T>(store: { putAll: (items: T[]) => Promise<unknown> }, items: T[]) {
    const size = 250;
    for (let start = 0; start < items.length; start += size) {
        await store.putAll(items.slice(start, start + size));
    }
}
