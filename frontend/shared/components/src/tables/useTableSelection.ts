import { reportCaughtException } from '#errors/reportCaughtException';
import { useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import type { TableAction, TableActionSelection } from '#tables/classes/TableAction.ts';
import { AsyncTableAction } from '#tables/classes/TableAction.ts';
import type { TableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { LimitedFilteredRequest, mergeFilters } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { v4 as uuidv4 } from 'uuid';
import { useShallowMap } from './hooks/useShallowMap';
import TableActionsContextMenu from './TableActionsContextMenu.vue';

export interface TableListable {
    id: string;
}

export class VisibleRow<T> {
    id = uuidv4();
    y = 0;

    /**
      * currentIndex = null -> available for reuse
      */
    currentIndex: null | number = null;

    /**
      * value = null -> show loading indicator
      */
    value: T | null = null;

    cachedSelectionValue = false;

    skeletonPercentage = Math.random() * 0.5 + 0.5;
}

export function useTableSelection<Value extends TableListable>(
    props: { tableObjectFetcher: TableObjectFetcher<Value>; actions: TableAction<Value>[] },
    wrapColumns: Ref<boolean>,
    hasClickListener: Ref<boolean>,
    openRow: (value: Value) => Promise<void>,
    supportsGrouping?: Ref<boolean>,
) {
    const present = usePresent();
    const isIOS = useIsIOS();
    const showSelection = ref(!wrapColumns.value);
    const selectsOnClick = computed(() => !hasClickListener.value || (wrapColumns.value && showSelection.value));
    const canLeaveSelectionMode = computed(() => wrapColumns.value || !hasClickListener.value);
    const values = computed(() => props.tableObjectFetcher.objects);
    const visibleRows = ref([]) as Ref<VisibleRow<Value>[]>;

    // If the user selects a row, we'll add it in the selectedRows. But if the user selects all rows,
    // we don't want to add them all, that would be a performance hit. So'ill invert it and only save the unselected values here.
    const markedRows = useShallowMap<string, Value>();
    const isRightClicking = ref(false);
    const customFocusedRows = ref(null) as Ref<null | Set<string>>;

    /**
     * When true: only the marked rows are selected.
     * When false: all rows are selected, except the marked rows
     */
    const markedRowsAreSelected = ref(true);
    const grouped = computed(() => !!props.tableObjectFetcher.objectFetcher.getBulkSort?.(getActionSort()));
    // A selection in a table that supports grouping can cross layouts and outlive its original query.
    const selectedInGroup = ref(false);
    const hiddenMatches = shallowRef<Set<string> | null>(null);
    // A confirmed zero belongs to the current query. An unconfirmed last exclusion blocks later queries too.
    const partialSelectionCount = ref<number | null | 'blocked'>(null);
    type ExclusionCheck = {
        controller: AbortController;
        loadSignal: AbortSignal;
        isCurrent?: () => Promise<boolean>;
        queryChanged: boolean;
        total: number | null;
        counts?: { remaining: number; excluded: number };
    };
    let pendingCheck: ExclusionCheck | undefined;
    watch([() => markedRows.size, markedRowsAreSelected], ([size, explicit], [previousSize]) => {
        hiddenMatches.value = null;
        pendingCheck?.controller.abort();
        pendingCheck = undefined;
        // Toggled rows match the current query, even when other exclusions are on unloaded pages.
        // Leave the last deselection to checkLastExclusion.
        const count = partialSelectionCount.value;
        const remaining = !explicit && size > 0 && typeof count === 'number' ? count + previousSize - size : 0;
        partialSelectionCount.value = remaining > 0 ? remaining : null;
    }, { flush: 'sync' });
    watch([
        () => props.tableObjectFetcher.filter,
        () => props.tableObjectFetcher.searchQuery,
    ], () => {
        hiddenMatches.value = null;
        // Only a new selection can supersede the last manual exclusion in the original query.
        if (pendingCheck) {
            if (!pendingCheck.queryChanged) {
                pendingCheck.queryChanged = true;
                if (pendingCheck.total === null) {
                    void finishExclusionCheck(pendingCheck);
                }
            }
        } else if (partialSelectionCount.value !== 'blocked') {
            partialSelectionCount.value = null;
        }
    }, { flush: 'sync' });
    onScopeDispose(() => pendingCheck?.controller.abort());

    // Choices made before grouping must still respect the filter after returning to columns.
    watch(grouped, (active) => {
        if (active && markedRows.size) {
            selectedInGroup.value = true;
        }
    });

    const matchingMarkedRows = computed(() => {
        if (!markedRows.size || (!grouped.value && !selectedInGroup.value)) {
            return null;
        }
        const partial = props.tableObjectFetcher.totalFilteredCount !== values.value.length;
        const matches = partial && markedRowsAreSelected.value ? hiddenMatches.value : null;
        if (partial && !matches) {
            return null;
        }
        const ids = new Set(values.value.map(row => row.id));
        if (ids.size !== values.value.length) {
            return null;
        }
        return [...markedRows.value.values()].filter(row => ids.has(row.id) || matches?.has(row.id));
    });

    // Sorting discards the loaded pages, but keeps the same query and selection.
    watch(() => props.tableObjectFetcher.sort, () => {
        if (!markedRowsAreSelected.value && matchingMarkedRows.value && partialSelectionCount.value !== 'blocked') {
            const remaining = values.value.length - matchingMarkedRows.value.length;
            partialSelectionCount.value = remaining > 0 ? remaining : null;
        }
    }, { flush: 'sync' });
    watch(() => props.tableObjectFetcher.totalFilteredCount, (total) => {
        if (partialSelectionCount.value !== 'blocked') {
            partialSelectionCount.value = null;
        } else if (pendingCheck && !pendingCheck.queryChanged && pendingCheck.total === null && total !== null
            && (!pendingCheck.loadSignal.aborted || pendingCheck.isCurrent)) {
            // A sort replaces the request. finishExclusionCheck still validates the original page version.
            pendingCheck.total = total;
            void finishExclusionCheck(pendingCheck);
        }
    }, { flush: 'sync' });

    // Appending pages keeps the same load signal. A version change resets it even when the total stays the same.
    const partialLoad = computed(() => {
        const { totalFilteredCount: total, objects, loadSignal } = props.tableObjectFetcher;
        return total !== null && objects.length > 0 && objects.length < total ? loadSignal : null;
    });
    watch([
        partialLoad, markedRows.map, markedRowsAreSelected, grouped, selectedInGroup, partialSelectionCount,
        () => props.tableObjectFetcher.filter,
        () => props.tableObjectFetcher.searchQuery,
    ], async ([loadSignal], _, onCleanup) => {
        hiddenMatches.value = null;
        if (!loadSignal || !markedRows.size || partialSelectionCount.value !== null || (!grouped.value && !selectedInGroup.value)) {
            return;
        }
        const marked = [...markedRows.value.values()];
        const controller = new AbortController();
        onCleanup(() => controller.abort());
        try {
            if (markedRowsAreSelected.value) {
                // Resolve only the choices outside the loaded page, keeping the original marks for later searches.
                const loaded = new Set(values.value.map(row => row.id));
                const hidden = marked.filter(row => !loaded.has(row.id));
                if (!hidden.length) {
                    return;
                }
                const selection = buildSelectionObject(hidden, true);
                const ids = new Set<string>();
                let request: LimitedFilteredRequest | undefined = selection.filter;
                while (request) {
                    const page: Awaited<ReturnType<typeof selection.fetcher.fetch>> = await selection.fetcher.fetch(request, { bulk: true, signal: controller.signal });
                    if (controller.signal.aborted || loadSignal.aborted) {
                        return;
                    }
                    for (const row of page.results) {
                        ids.add(row.id);
                    }
                    request = page.next;
                }
                hiddenMatches.value = ids;
                return;
            }
            const selection = buildSelectionObject(marked, false);
            const validate = props.tableObjectFetcher.firstPageVersionCheck;
            const remaining = await selection.fetcher.fetchCount(selection.filter, { signal: controller.signal });
            // A scan can replace an excluded order without changing the filtered total.
            if (controller.signal.aborted || loadSignal.aborted || (validate && !await validate())) {
                return;
            }
            if (!controller.signal.aborted && !loadSignal.aborted && partialSelectionCount.value === null) {
                partialSelectionCount.value = remaining;
            }
        } catch (error) {
            if (!controller.signal.aborted) {
                reportCaughtException('browser.table.selection_count')(error);
            }
        }
    });

    const groupedSelectionCount = computed(() => {
        if (markedRowsAreSelected.value) {
            return matchingMarkedRows.value?.length ?? null;
        }
        if (!grouped.value && !selectedInGroup.value) {
            return null;
        }

        if (partialSelectionCount.value === 'blocked') {
            return 0;
        }
        // Exclusions can outlive a filter. Only subtract those known to be in the current result.
        const total = props.tableObjectFetcher.totalFilteredCount ?? values.value.length;
        if (matchingMarkedRows.value) {
            return total - matchingMarkedRows.value.length;
        }
        if (partialSelectionCount.value !== null) {
            return partialSelectionCount.value;
        }
        // An open menu keeps its filter. Don't give it an inverse selection if every match might be excluded.
        if (markedRows.size >= total && values.value.every(row => markedRows.value.has(row.id))) {
            return 0;
        }
        const excluded = new Set<string>();
        for (const row of values.value) {
            if (markedRows.value.has(row.id)) {
                excluded.add(row.id);
            }
        }
        return Math.max(0, total - excluded.size);
    });

    const matchingSelection = computed(() => {
        if (grouped.value || selectedInGroup.value) {
            return null;
        }
        const total = props.tableObjectFetcher.totalFilteredCount;
        const loaded = values.value;
        if (total === loaded.length) {
            const count = loaded.filter(isValueSelected).length;
            return { count, all: count > 0 && count === total };
        }

        // Marks can belong to a different search. Keep possible matches until the action verifies them.
        if (markedRowsAreSelected.value) {
            return { count: markedRows.size, all: false };
        }
        const excluded = loaded.filter(row => markedRows.value.has(row.id)).length;
        const count = total === null ? Math.max(1, loaded.length - excluded) : total - excluded;
        return { count, all: markedRows.size === 0 };
    });

    const isAllSelected = computed({
        get: () => {
            if (matchingSelection.value) {
                return matchingSelection.value.all;
            }
            if (markedRowsAreSelected.value) {
                const count = matchingMarkedRows.value?.length ?? markedRows.size;
                return count > 0 && count === (props.tableObjectFetcher.totalFilteredCount ?? values.value.length);
            }
            if (!matchingMarkedRows.value && typeof partialSelectionCount.value === 'number') {
                return partialSelectionCount.value === props.tableObjectFetcher.totalFilteredCount;
            }
            return partialSelectionCount.value !== 'blocked' && (matchingMarkedRows.value?.length ?? markedRows.size) === 0;
        },
        set: (selected: boolean) => {
            markedRowsAreSelected.value = !selected;
            selectedInGroup.value = selected && (grouped.value || !!supportsGrouping?.value);
            markedRows.clear();

            for (const visibleRow of visibleRows.value) {
                visibleRow.cachedSelectionValue = selected;
            }
        },
    });
    const hasSelection = computed(() => {
        if (matchingSelection.value) {
            return matchingSelection.value.count > 0;
        }
        if (markedRowsAreSelected.value) {
            return (matchingMarkedRows.value?.length ?? markedRows.size) > 0;
        }

        const total = props.tableObjectFetcher.totalFilteredCount ?? values.value.length;
        return (groupedSelectionCount.value ?? (total - markedRows.size)) > 0;
    });

    function setShowSelection(s: boolean) {
        showSelection.value = s;
        if (!s) {
            isAllSelected.value = false;
        }
    }

    function getActionSort() {
        const { objectFetcher, sort } = props.tableObjectFetcher;
        return objectFetcher.extendSort?.([...sort]) ?? sort;
    }

    function buildSelectionObject(customMarkedRows?: Value[], customMarkedRowsSelected?: boolean): TableActionSelection<Value> {
        const fetcher = props.tableObjectFetcher.objectFetcher;
        const sort = getActionSort();
        // Grouped pages can overlap after a sync even when the row count looks complete.
        const getFilteredCount = () => props.tableObjectFetcher.totalFilteredCount;
        const localSelection = fetcher.preserveExplicitSelection === 'local' && (customMarkedRows !== undefined || !markedRowsAreSelected.value);
        const canUseCache = !grouped.value && !selectedInGroup.value && getFilteredCount() === props.tableObjectFetcher.objects.length;
        const explicitGroupSelection = selectedInGroup.value && (customMarkedRowsSelected ?? markedRowsAreSelected.value);
        const isPageCurrent = grouped.value || localSelection || explicitGroupSelection ? props.tableObjectFetcher.firstPageVersionCheck : undefined;
        const getLoadedRows = grouped.value || explicitGroupSelection ? () => props.tableObjectFetcher.objects : undefined;
        function invalidateQuery(membershipChanged: boolean) {
            if (grouped.value || explicitGroupSelection || localSelection) {
                props.tableObjectFetcher.reset(membershipChanged, true);
            }
        }

        let forceFilter = true;
        if (customMarkedRows === undefined && showSelection.value) {
            if (groupedSelectionCount.value === 0) {
                // An empty inverse selection must not pick up new orders when the action fetches them.
                customMarkedRows = [];
                customMarkedRowsSelected = true;
            } else if (hasSelection.value) {
                // Keep all exclusions in the query in case a hidden order reappears during a sync.
                customMarkedRows = markedRowsAreSelected.value && matchingMarkedRows.value ? matchingMarkedRows.value : [...markedRows.value.values()];
                customMarkedRowsSelected = markedRowsAreSelected.value;

                if (canUseCache) {
                    const map = new Set(props.tableObjectFetcher.objects.map(i => i.id));
                    // Little optimization where we remove all selected rows that are not in the current rows - as this won't make sense.
                    // Keep all excluded rows: the action can run later, when they do match the filter.
                    if (customMarkedRowsSelected) {
                        customMarkedRows = customMarkedRows.filter(r => map.has(r.id));
                    } else if (!props.tableObjectFetcher.objectFetcher.preserveExplicitSelection && matchingSelection.value!.count < customMarkedRows.length) {
                        // Shorter request when most rows are excluded. The table itself keeps the exclusions, they still count after the search.
                        customMarkedRows = props.tableObjectFetcher.objects.filter(isValueSelected);
                        customMarkedRowsSelected = true;
                    }
                    forceFilter = props.tableObjectFetcher.objectFetcher.preserveExplicitSelection === 'server';
                }
            }
        }

        if (customMarkedRows === undefined && showSelection.value && !hasSelection.value && markedRows.size > 0) {
            // No result of this search is selected. Auto-select actions must not fall back to every result.
            customMarkedRows = [];
            customMarkedRowsSelected = true;
        }

        if (customMarkedRows !== undefined) {
            if (customMarkedRowsSelected === undefined) {
                customMarkedRowsSelected = true;
            }

            const idFilter = getSelectionIdFilter(customMarkedRows);
            const filter = customMarkedRowsSelected
                ? (forceFilter ? mergeFilters([idFilter, props.tableObjectFetcher.filter]) : idFilter)
                : mergeFilters([props.tableObjectFetcher.filter, customMarkedRows.length ? { $not: idFilter } : null]);

            return {
                filter: new LimitedFilteredRequest({
                    filter,
                    sort,
                    limit: props.tableObjectFetcher.maxLimit,
                    search: props.tableObjectFetcher.searchQuery,
                }),
                fetcher,
                explicitGroupSelection,
                getLoadedRows,
                getFilteredCount,
                isPageCurrent,
                invalidateQuery,
                markedRows: new Map(customMarkedRows.map(i => [i.id, i])),
                markedRowsAreSelected: customMarkedRowsSelected ?? true,
                filterWithoutSelection: props.tableObjectFetcher.filter,
            };
        }

        return {
            filter: new LimitedFilteredRequest({
                filter: props.tableObjectFetcher.filter,
                sort,
                limit: props.tableObjectFetcher.maxLimit,
                search: props.tableObjectFetcher.searchQuery,
            }),
            fetcher,
            getLoadedRows,
            getFilteredCount,
            isPageCurrent,
            invalidateQuery,
            cachedAllValues: canUseCache ? props.tableObjectFetcher.objects : undefined,
            markedRows: new Map(),
            markedRowsAreSelected: null,
        };
    }

    let lastRowIndex: number | null = null;
    let shiftStack: number[] = [];
    /**
     * Set shifted values to true or false
     */
    let shiftMode = true;

    function resetRange() {
        lastRowIndex = null;
        shiftStack = [];
    }

    watch(() => props.tableObjectFetcher.selectionReset, () => {
        isAllSelected.value = false;
        customFocusedRows.value = null;
        resetRange();
    }, { flush: 'sync' });

    function toggleRow(row: VisibleRow<Value>, setValue: boolean | null = null) {
        lastRowIndex = row.currentIndex;
        const v = setValue ?? !getSelectionValue(row);
        shiftStack = [];
        shiftMode = v;
        setSelectionValue(row, v);
    }

    async function onClickRow(row: VisibleRow<Value>, event: MouseEvent) {
        if (event.metaKey || event.ctrlKey) {
            // Multi select rows
            toggleRow(row);
            event.preventDefault();
            return;
        }

        // Shift has lower priority over ctrl/meta
        if (event.shiftKey && row.currentIndex !== null) {
            // Select all between current selection and end selection
            if (lastRowIndex === null) {
                toggleRow(row);
                return;
            }
            const s = lastRowIndex;
            const e = row.currentIndex;
            const startIndex = Math.min(s, e);
            const endIndex = Math.max(s, e);

            // Revert all shiftstack items
            for (const index of shiftStack) {
                const r = visibleRows.value.find(r => r.currentIndex === index);
                if (r) {
                    setSelectionValue(r, !shiftMode, true);
                } else {
                    const v = values.value[index] ?? null;
                    if (v) {
                        setInvisibleSelectionValue(v, !shiftMode, true);
                    }
                }
            }

            shiftStack = [];
            for (let i = startIndex; i <= endIndex; i++) {
                const r = visibleRows.value.find(r => r.currentIndex === i);
                if (r) {
                    setSelectionValue(r, shiftMode, true);
                    shiftStack.push(i);
                } else {
                    const v = values.value[i] ?? null;
                    if (v) {
                        setInvisibleSelectionValue(v, shiftMode, true);
                        shiftStack.push(i);
                    }
                }
            }
            if (!shiftMode && !markedRowsAreSelected.value && shiftStack.length) {
                checkDeselection();
            }
            return;
        }

        if (selectsOnClick.value) {
            // On mobile, tapping a column means selecting it when we are in editing modus
            toggleRow(row);
            return;
        }

        if (row.value) {
            await openRow(row.value);
        }
    }

    // Both menus are built synchronously. Resolve a lone selection beyond the loaded
    // page as soon as the count is confirmed, without changing the bulk exclusions.
    const needsHiddenSingle = computed(() => !markedRowsAreSelected.value && partialSelectionCount.value === 1
        && (grouped.value || selectedInGroup.value) && values.value.length > 0
        && values.value.every(row => markedRows.value.has(row.id)));
    const hiddenSingleQuery = computed(() => needsHiddenSingle.value ? buildSelectionObject([...markedRows.value.values()], false) : null);
    const hiddenSingle = shallowRef<{ query: TableActionSelection<Value>; row: Value } | null>(null);
    watch(hiddenSingleQuery, async (query, _, onCleanup) => {
        hiddenSingle.value = null;
        if (!query) {
            return;
        }
        const controller = new AbortController();
        onCleanup(() => controller.abort());
        const { signal } = controller;
        try {
            const request = new LimitedFilteredRequest({ ...query.filter, limit: 2 });
            const { results, next } = await query.fetcher.fetch(request, { bulk: true, signal });
            if (!signal.aborted && !next && results.length === 1) {
                hiddenSingle.value = { query, row: results[0] };
            }
        } catch (error) {
            if (!signal.aborted) {
                reportCaughtException('browser.table.hidden_selection')(error);
            }
        }
    });

    function buildMenuSelection() {
        const selection = buildSelectionObject();
        if (selection.markedRowsAreSelected === false && selection.fetcher.preserveExplicitSelection === 'local') {
            const loadedIds = values.value.filter(row => !markedRows.value.has(row.id)).map(row => row.id);
            const total = props.tableObjectFetcher.totalFilteredCount;
            const unloaded = total === null ? null : total - values.value.length;
            const allMarksLoaded = values.value.length - loadedIds.length === markedRows.size;
            // An excluded row on a page that is not loaded only counts once partialSelectionCount is known.
            const count = unloaded !== null && (unloaded === 0 || allMarksLoaded) ? loadedIds.length + unloaded : partialSelectionCount.value;
            selection.shownInverseSelection = { loadedIds, count: typeof count === 'number' ? count : null };
        }
        // Pin single-row actions to the remaining order while bulk actions keep the inverse filter.
        if ((grouped.value || selectedInGroup.value) && selection.markedRowsAreSelected === false && groupedSelectionCount.value === 1 && (matchingMarkedRows.value || partialSelectionCount.value === 1)) {
            const remaining = values.value.filter(row => !selection.markedRows.has(row.id));
            if (remaining.length === 1) {
                return { selection, singleSelection: buildSelectionObject(remaining, true) };
            }
            const single = hiddenSingle.value;
            if (!remaining.length && single && single.query === hiddenSingleQuery.value) {
                return { selection, singleSelection: buildSelectionObject([single.row], true) };
            }
        }
        return { selection };
    }

    async function onRightClickRow(row: VisibleRow<Value>, event: MouseEvent | TouchEvent) {
        if (!row.value) {
            return;
        }

        if (wrapColumns.value && !showSelection.value && !isIOS) {
            // On Android, the default long press action is switching to editing mode
            setSelectionValue(row, true);
            setShowSelection(true);
            return;
        }

        isRightClicking.value = true;
        const filteredActions = props.actions.filter(a => a.needsSelection);
        const useSelection = row.cachedSelectionValue && showSelection.value;
        const menuSelection = useSelection ? buildMenuSelection() : { selection: buildSelectionObject([row.value], true) };

        if (useSelection) {
            filteredActions.push(new AsyncTableAction({
                name: $t('%12A'),
                groupIndex: 1,
                priority: 10,
                handler: () => {
                    // Clear selection
                    isAllSelected.value = false;
                },
            }));

            customFocusedRows.value = null;
        } else {
            // Only focus this row
            // Add select action
            filteredActions.push(new AsyncTableAction({
                name: $t('%jc'),
                groupIndex: !showSelection.value ? -1 : 1,
                priority: 10,
                handler: () => {
                    setSelectionValue(row, true);
                    setShowSelection(true);
                },
            }));

            customFocusedRows.value = new Set([row.value.id]);
        }

        // Show a context menu to select the available columns
        const displayedComponent = new ComponentWithProperties(TableActionsContextMenu, {
            x: 'changedTouches' in event ? event.changedTouches[0].pageX : event.clientX,
            y: 'changedTouches' in event ? event.changedTouches[0].pageY : event.clientY,
            actions: filteredActions,
            onDismiss: () => {
                isRightClicking.value = false;
            },
            ...menuSelection,
        });

        await present(displayedComponent.setDisplayStyle('overlay'));
    }

    function isValueSelected(value: Value) {
        const found = markedRows.value.has(value.id);

        if (markedRowsAreSelected.value) {
            return found;
        } else {
            return partialSelectionCount.value !== 'blocked' && !found;
        }
    }

    function isRowFocused(row: VisibleRow<Value>) {
        if (!isRightClicking.value) {
            return false;
        }

        if (customFocusedRows.value !== null) {
            if (!row.value) {
                return false;
            }
            return customFocusedRows.value.has(row.value.id);
        }

        return row.cachedSelectionValue;
    }

    function getSelectionValue(row: VisibleRow<Value>) {
        const value = row.value;
        if (!value) {
            return isAllSelected.value;
        }

        return isValueSelected(value);
    }

    function setSelectionValue(row: VisibleRow<Value>, selected: boolean, range = false) {
        const value = row.value;
        if (!value) {
            return;
        }
        setInvisibleSelectionValue(value, selected, range);
        row.cachedSelectionValue = selected;
    }

    async function finishExclusionCheck(check: ExclusionCheck) {
        if (pendingCheck !== check || check.controller.signal.aborted || !check.counts) {
            return;
        }
        const { remaining, excluded } = check.counts;
        // A new search cancels the table's total. The two original counts cover all matches
        // as long as the original page version still holds.
        if (remaining > 0 && check.total === null && !(check.queryChanged && check.isCurrent)) {
            return;
        }
        // If every original match was excluded, the remaining orders arrived during the check.
        if (remaining === 0 || (check.total !== null && excluded >= check.total)) {
            pendingCheck = undefined;
            isAllSelected.value = false;
            return;
        }
        // A replacement can leave the total unchanged while introducing a new, unmarked order.
        if (check.isCurrent) {
            let current = false;
            try {
                current = await check.isCurrent();
            } catch (error) {
                if (!check.controller.signal.aborted) {
                    reportCaughtException('browser.table.selection_count')(error);
                }
            }
            if (pendingCheck !== check || check.controller.signal.aborted) {
                return;
            }
            if (!current) {
                pendingCheck = undefined;
                return;
            }
        }
        pendingCheck = undefined;
        partialSelectionCount.value = check.queryChanged ? null : remaining;
    }

    // The column view may have recycled rows while a check blocked the selection.
    // A new choice ends that check too, so refresh the check marks for every outcome.
    watch(partialSelectionCount, (_, previous) => {
        if (previous === 'blocked') {
            for (const row of visibleRows.value) {
                row.cachedSelectionValue = getSelectionValue(row);
            }
        }
    });

    async function checkLastExclusion(total: number | null) {
        const check: ExclusionCheck = {
            controller: new AbortController(),
            loadSignal: props.tableObjectFetcher.loadSignal,
            isCurrent: props.tableObjectFetcher.firstPageVersionCheck,
            queryChanged: false,
            total,
        };
        pendingCheck = check;
        const { signal } = check.controller;
        // Pending and failed checks must never select rows revealed by widening the filter.
        partialSelectionCount.value = 'blocked';
        const exclusions = [...markedRows.value.values()];
        const remainingRequest = buildSelectionObject(exclusions, false).filter;
        const excludedRequest = buildSelectionObject(exclusions, true).filter;
        const fetcher = props.tableObjectFetcher.objectFetcher;
        try {
            // A deleted exclusion makes the previous total unreliable. Count the remaining matches directly.
            const remaining = await fetcher.fetchCount(remainingRequest, { signal });
            if (signal.aborted) {
                return;
            }
            const excluded = remaining === 0 ? 0 : await fetcher.fetchCount(excludedRequest, { signal });
            check.counts = { remaining, excluded };
            await finishExclusionCheck(check);
        } catch (error) {
            if (!signal.aborted) {
                reportCaughtException('browser.table.selection_count')(error);
            }
            if (pendingCheck === check) {
                pendingCheck = undefined;
            }
        }
    }

    function checkDeselection() {
        // Only a manual deselection can restore automatic select-all. A filter may just hide the selection.
        const total = props.tableObjectFetcher.totalFilteredCount;
        if ((grouped.value || selectedInGroup.value) && (total === null || markedRows.size >= total)) {
            if (matchingMarkedRows.value?.length === total) {
                isAllSelected.value = false;
                return;
            }
            if (!matchingMarkedRows.value && values.value.every(row => markedRows.value.has(row.id))) {
                void checkLastExclusion(total);
            }
        }
    }

    function setInvisibleSelectionValue(value: Value, selected: boolean, range = false) {
        if (partialSelectionCount.value === 'blocked' && (!pendingCheck || pendingCheck.queryChanged || !markedRows.value.has(value.id))) {
            // Start a fresh explicit selection instead of reviving an unconfirmed inverse selection.
            isAllSelected.value = false;
        }
        if (selected) {
            if (markedRowsAreSelected.value) {
                markedRows.set(value.id, value);
            } else {
                markedRows.delete(value.id);
            }
        } else {
            if (!markedRowsAreSelected.value) {
                markedRows.set(value.id, value);
                if (!range) {
                    checkDeselection();
                }
            } else {
                markedRows.delete(value.id);
            }
        }

        const hasChoices = !markedRowsAreSelected.value || markedRows.size > 0;
        selectedInGroup.value = hasChoices && (grouped.value || selectedInGroup.value || !!supportsGrouping?.value);
    }

    function getExpectedSelectionLength(): number {
        if (showSelection.value && groupedSelectionCount.value !== null) {
            return groupedSelectionCount.value;
        }
        if (!showSelection.value || !hasSelection.value) {
            return props.tableObjectFetcher.totalFilteredCount ?? values.value.length ?? 0;
        }

        return matchingSelection.value?.count ?? markedRows.size;
    }

    return {
        showSelection, selectsOnClick, canLeaveSelectionMode, setShowSelection, hasSelection, isAllSelected,
        buildSelectionObject, buildMenuSelection, getExpectedSelectionLength,
        visibleRows, getSelectionValue, isRowFocused, resetRange, toggleRow, onClickRow, onRightClickRow,
    };
}

// The SQL filter compiler accepts at most 1,000 values per $in.
function getSelectionIdFilter(rows: TableListable[]): StamhoofdFilter {
    const ids = rows.map(row => row.id);
    const limit = 1000;
    if (ids.length <= limit) {
        return { id: { $in: ids } };
    }
    const parts: StamhoofdFilter[] = [];
    for (let start = 0; start < ids.length; start += limit) {
        parts.push({ id: { $in: ids.slice(start, start + limit) } });
    }
    return { $or: parts };
}
