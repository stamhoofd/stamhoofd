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
    // The other counts are from before the last reload. They stay visible until the new ones are known.
    const requested = new Set<unknown>();
    const report = reportCaughtException('browser.table.group_count');
    let controller = new AbortController();

    function clearGroupCounts() {
        expireGroupCounts();
        groupCounts.clear();
        emptyGroups.clear();
    }

    function expireGroupCounts() {
        controller.abort();
        controller = new AbortController();
        requested.clear();
        for (const [key, count] of groupCounts) {
            if (typeof count !== 'number') {
                groupCounts.delete(key);
            }
        }
    }

    watch([fetcher, grouping], clearGroupCounts, { flush: 'sync' });
    watch(() => fetcher().groupCountGeneration, () => {
        if (fetcher().isReloading) {
            expireGroupCounts();
        } else {
            clearGroupCounts();
        }
    }, { flush: 'sync' });
    watch(() => fetcher().deletedRows, (rows) => {
        const column = grouping()?.column;
        const { group, compare } = column ?? {};
        if (!group || !compare) {
            return;
        }
        for (const row of rows) {
            // Every row can have its own instance of a key. The heading uses the one of its first row.
            const isSameGroup = (key: unknown) => compare(key, group.getKey(row)) === 0;
            const key = [...groupCounts.keys()].find(isSameGroup);
            const count = groupCounts.get(key);
            if (!count) {
                continue;
            }
            groupCounts.set(key, count - 1);
            const first = fetcher().shown.objects.find(other => isSameGroup(group.getKey(other)));
            if (first) {
                groupCounts.set(group.getKey(first), count - 1);
            }
        }
    }, { flush: 'sync' });
    onBeforeUnmount(() => controller.abort());

    function needsGroupCount(key: unknown) {
        return !requested.has(key);
    }

    async function requestGroupCount(key: unknown) {
        const group = grouping()?.column.group;
        if (!group || requested.has(key)) {
            return;
        }
        const { signal } = controller;
        requested.add(key);
        if (!groupCounts.has(key)) {
            groupCounts.set(key, null);
        }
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
                } else {
                    emptyGroups.delete(key);
                }
                groupCounts.set(key, count);
            }
        } catch (error) {
            if (!signal.aborted) {
                groupCounts.set(key, undefined);
                emptyGroups.delete(key);
                report(error);
            }
        }
    }

    return { groupCounts, emptyGroups, needsGroupCount, requestGroupCount, clearGroupCounts };
}
