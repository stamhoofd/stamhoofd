import { reportCaughtException } from '#errors/reportCaughtException';
import { onBeforeUnmount, shallowReactive, watch } from 'vue';
import type { TableObjectFetcher } from '../classes/TableObjectFetcher';
import type { TableGrouping } from './useTableViewPreferences';

export function useTableGroupCounts<Value extends { id: string }>(
    fetcher: () => TableObjectFetcher<Value>,
    grouping: () => TableGrouping<Value> | null | undefined,
) {
    // Keep numbers (including zero) available when a heading leaves the virtual window.
    // null means pending, undefined after a failure avoids retrying on every scroll.
    const groupCounts = shallowReactive(new Map<unknown, number | null | undefined>());
    // Only zero counts change the layout of collapsed headings.
    const emptyGroups = shallowReactive(new Set<unknown>());
    const report = reportCaughtException('browser.table.group_count');
    let controller = new AbortController();

    function clearGroupCounts() {
        controller.abort();
        controller = new AbortController();
        groupCounts.clear();
        emptyGroups.clear();
    }

    watch([fetcher, grouping, () => fetcher().groupCountGeneration], clearGroupCounts, { flush: 'sync' });
    onBeforeUnmount(() => controller.abort());

    async function requestGroupCount(key: unknown) {
        const group = grouping()?.column.group;
        if (!group || groupCounts.has(key)) {
            return;
        }
        const { signal } = controller;
        groupCounts.set(key, null);
        try {
            const table = fetcher();
            if (table.objectFetcher.isGroupRefreshPending?.(table.loadSignal)) {
                return;
            }
            const count = await table.fetchGroupCount(group.getFilter(key), signal);
            // A partial download can already change a count while the old rows are
            // still visible. The final refresh clears pending headings with the rows.
            if (!signal.aborted && !table.objectFetcher.isGroupRefreshPending?.(table.loadSignal)) {
                if (count === 0) {
                    emptyGroups.add(key);
                }
                groupCounts.set(key, count);
            }
        } catch (error) {
            if (!signal.aborted) {
                groupCounts.set(key, undefined);
                report(error);
            }
        }
    }

    return { groupCounts, emptyGroups, requestGroupCount, clearGroupCounts };
}
