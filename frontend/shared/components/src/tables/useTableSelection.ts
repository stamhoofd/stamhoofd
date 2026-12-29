import { reportCaughtException } from '#errors/reportCaughtException';
import { useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import type { TableAction, TableActionSelection } from '#tables/classes/TableAction.ts';
import { AsyncTableAction, getSelectionIdFilter } from '#tables/classes/TableAction.ts';
import type { TableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import { ComponentWithProperties, useFocused, usePresent } from '@stamhoofd/browser-navigation';
import { CountFilteredRequest, LimitedFilteredRequest, mergeFilters } from '@stamhoofd/structures';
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
    isRowCollapsed?: (row: Value) => boolean,
) {
    const present = usePresent();
    const focused = useFocused();
    const isIOS = useIsIOS();
    const showSelection = ref(!wrapColumns.value);
    const selectsOnClick = computed(() => !hasClickListener.value || (wrapColumns.value && showSelection.value));
    const canLeaveSelectionMode = computed(() => wrapColumns.value || !hasClickListener.value);
    // Checks and actions only use the rows that are certain to be current.
    const values = computed(() => props.tableObjectFetcher.objects);
    // During a reload the user still sees and selects the previous rows.
    const shownRows = computed(() => props.tableObjectFetcher.shown.objects);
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
    // Without `preserveExplicitSelection`, actions use the marked rows in memory instead of requesting all their IDs again.
    const checksSelectionInGroups = computed(() => !!supportsGrouping?.value && !!props.tableObjectFetcher.objectFetcher.preserveExplicitSelection);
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
    const pendingCheck = shallowRef<ExclusionCheck>();
    watch([() => markedRows.size, markedRowsAreSelected], ([size, explicit], [previousSize]) => {
        hiddenMatches.value = null;
        pendingCheck.value?.controller.abort();
        pendingCheck.value = undefined;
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
        if (pendingCheck.value) {
            if (!pendingCheck.value.queryChanged) {
                pendingCheck.value.queryChanged = true;
                if (pendingCheck.value.total === null) {
                    void finishExclusionCheck(pendingCheck.value);
                }
            }
        } else if (partialSelectionCount.value !== 'blocked') {
            partialSelectionCount.value = null;
        }
    }, { flush: 'sync' });
    onScopeDispose(() => pendingCheck.value?.controller.abort());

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
        const partial = props.tableObjectFetcher.shown.totalFilteredCount !== shownRows.value.length;
        const matches = partial && markedRowsAreSelected.value ? hiddenMatches.value : null;
        if (partial && !matches) {
            return null;
        }
        const ids = new Set(shownRows.value.map(row => row.id));
        if (ids.size !== shownRows.value.length) {
            return null;
        }
        return [...markedRows.value.values()].filter(row => ids.has(row.id) || matches?.has(row.id));
    });

    // Sorting discards the loaded pages, but keeps the same query and selection.
    watch(() => props.tableObjectFetcher.sort, () => {
        if (!markedRowsAreSelected.value && matchingMarkedRows.value && partialSelectionCount.value !== 'blocked') {
            const remaining = shownRows.value.length - matchingMarkedRows.value.length;
            partialSelectionCount.value = remaining > 0 ? remaining : null;
        }
    }, { flush: 'sync' });
    watch(() => props.tableObjectFetcher.totalFilteredCount, (total) => {
        if (partialSelectionCount.value !== 'blocked') {
            partialSelectionCount.value = null;
        } else if (pendingCheck.value && !pendingCheck.value.queryChanged && pendingCheck.value.total === null && total !== null
            && (!pendingCheck.value.loadSignal.aborted || pendingCheck.value.isCurrent)) {
            // A sort replaces the request. finishExclusionCheck still validates the original page version.
            pendingCheck.value.total = total;
            void finishExclusionCheck(pendingCheck.value);
        }
    }, { flush: 'sync' });

    // Appending pages keeps the same load signal. A version change resets it even when the total stays the same.
    const partialLoad = computed(() => {
        const { totalFilteredCount: total, visibleCount, objects, loadSignal, isReloading } = props.tableObjectFetcher;
        return !isReloading && total !== null && objects.length < total && (objects.length > 0 || visibleCount === 0) ? loadSignal : null;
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
                const ids = await readMatchingIds(buildSelectionObject(hidden, true), controller.signal);
                if (controller.signal.aborted || loadSignal.aborted) {
                    return;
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
        const total = props.tableObjectFetcher.shown.totalFilteredCount ?? shownRows.value.length;
        if (matchingMarkedRows.value) {
            return total - matchingMarkedRows.value.length;
        }
        if (partialSelectionCount.value !== null) {
            return partialSelectionCount.value;
        }
        // An open menu keeps its filter. Don't give it an inverse selection if every match might be excluded.
        if (markedRows.size >= total && shownRows.value.every(row => markedRows.value.has(row.id))) {
            return 0;
        }
        const excluded = new Set<string>();
        for (const row of shownRows.value) {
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
        const total = props.tableObjectFetcher.shown.totalFilteredCount;
        const loaded = shownRows.value;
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
                return count > 0 && count === (props.tableObjectFetcher.shown.totalFilteredCount ?? shownRows.value.length);
            }
            if (!matchingMarkedRows.value && typeof partialSelectionCount.value === 'number') {
                return partialSelectionCount.value === props.tableObjectFetcher.shown.totalFilteredCount;
            }
            return partialSelectionCount.value !== 'blocked' && (matchingMarkedRows.value?.length ?? markedRows.size) === 0;
        },
        set: (selected: boolean) => {
            markedRowsAreSelected.value = !selected;
            selectedInGroup.value = selected && (grouped.value || checksSelectionInGroups.value);
            markedRows.clear();
            resetRange();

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

        const total = props.tableObjectFetcher.shown.totalFilteredCount ?? shownRows.value.length;
        return (groupedSelectionCount.value ?? (total - markedRows.size)) > 0;
    });

    /** Also true when no ticked row matches the search, so the action can explain that. */
    const hasActionSelection = computed(() => hasSelection.value || (markedRowsAreSelected.value && markedRows.size > 0));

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

    /** Compares the ticked rows with the rows that an action gets, to warn about the rows that are left out. */
    function getLeftOutRows(rows: Value[]) {
        const ids = new Set(rows.map(row => row.id));
        const loaded = new Set(values.value.map(row => row.id));
        return {
            leftOutIds: [...markedRows.value.keys()].filter(id => !ids.has(id)),
            uncheckedIds: [...ids].filter(id => !loaded.has(id) && !hiddenMatches.value?.has(id)),
        };
    }

    function buildSelectionObject(customMarkedRows?: Value[], customMarkedRowsSelected?: boolean): TableActionSelection<Value> {
        const fetcher = props.tableObjectFetcher.objectFetcher;
        const sort = getActionSort();
        // Grouped pages can overlap after a sync even when the row count looks complete.
        const getFilteredCount = () => props.tableObjectFetcher.totalFilteredCount;
        const localSelection = fetcher.preserveExplicitSelection === 'local';
        const hasLoadedAllRows = () => {
            const { nextRequest, fetchingData, visibleCount, objects } = props.tableObjectFetcher;
            return !nextRequest && !fetchingData && (visibleCount === null || objects.length === visibleCount);
        };
        const canUseCache = !props.tableObjectFetcher.isReloading && !grouped.value && !selectedInGroup.value && getFilteredCount() === props.tableObjectFetcher.objects.length;
        const explicitGroupSelection = selectedInGroup.value && (customMarkedRowsSelected ?? markedRowsAreSelected.value);
        const isPageCurrent = grouped.value || localSelection || explicitGroupSelection ? props.tableObjectFetcher.firstPageVersionCheck : undefined;
        const getLoadedRows = grouped.value || explicitGroupSelection ? () => props.tableObjectFetcher.objects : undefined;
        function invalidateQuery(membershipChanged: boolean) {
            if (grouped.value || explicitGroupSelection || localSelection) {
                props.tableObjectFetcher.reset(membershipChanged, true);
            }
        }

        const usesTickedRows = customMarkedRows === undefined && showSelection.value && markedRowsAreSelected.value && markedRows.size > 0;
        let forceFilter = true;
        if (customMarkedRows === undefined && showSelection.value) {
            if (groupedSelectionCount.value === 0) {
                // An empty inverse selection must not pick up new orders when the action fetches them.
                customMarkedRows = [];
                customMarkedRowsSelected = true;
            } else if (hasSelection.value) {
                // Keep all exclusions in the query in case a hidden order reappears during a sync.
                customMarkedRows = markedRowsAreSelected.value && matchingMarkedRows.value && !props.tableObjectFetcher.isReloading ? matchingMarkedRows.value : [...markedRows.value.values()];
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
                    // The first sort key of a grouped list can require the filter of the table, e.g. prices need a single group.
                    forceFilter = props.tableObjectFetcher.objectFetcher.preserveExplicitSelection === 'server' || props.tableObjectFetcher.sort.length > 1;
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

            const idFilter = getSelectionIdFilter(customMarkedRows.map(row => row.id));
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
                hasLoadedAllRows,
                isRowCollapsed,
                isPageCurrent,
                invalidateQuery,
                markedRows: new Map(customMarkedRows.map(i => [i.id, i])),
                markedRowsAreSelected: customMarkedRowsSelected ?? true,
                filterWithoutSelection: props.tableObjectFetcher.filter,
                ...(usesTickedRows ? getLeftOutRows(customMarkedRows) : {}),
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
            hasLoadedAllRows,
            isRowCollapsed,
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

            // Only undo changes made by the previous range, keeping earlier individual choices.
            for (const index of shiftStack) {
                const r = visibleRows.value.find(r => r.currentIndex === index);
                if (r) {
                    setSelectionValue(r, !shiftMode, true);
                } else {
                    const v = shownRows.value[index] ?? null;
                    if (v) {
                        setInvisibleSelectionValue(v, !shiftMode, true);
                    }
                }
            }

            shiftStack = [];
            const preserveChoices = supportsGrouping?.value || grouped.value;
            for (let i = startIndex; i <= endIndex; i++) {
                const r = visibleRows.value.find(r => r.currentIndex === i);
                const value = r ? r.value : shownRows.value[i];
                if (!value || (preserveChoices && isValueSelected(value) === shiftMode)) {
                    continue;
                }
                if (r) {
                    setSelectionValue(r, shiftMode, true);
                } else {
                    setInvisibleSelectionValue(value, shiftMode, true);
                }
                shiftStack.push(i);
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
            cancelOpeningMenu();
            await openRow(row.value);
        }
    }

    /** Read which rows match the selection, without loading the rows of collapsed groups or later pages. */
    async function readMatchingIds({ filter: { filter, search }, fetcher }: TableActionSelection<Value>, signal: AbortSignal, reuseLoadedVersion = false) {
        const table = props.tableObjectFetcher;
        const ids = new Set<string>();
        const count = await fetcher.fetchCount(new CountFilteredRequest({ filter, search }), {
            signal, allowCachedRead: true, onMatch: id => ids.add(id),
            ...(reuseLoadedVersion ? { versionSignal: table.loadSignal, uncollapsedQuery: new CountFilteredRequest({ filter: table.filter, search: table.searchQuery }) } : {}),
        });
        return ids.size === count ? ids : null;
    }

    let openingMenu: AbortController | undefined;
    const cancelOpeningMenu = () => openingMenu?.abort();
    onScopeDispose(cancelOpeningMenu);
    watch([
        focused, showSelection, markedRows.map, markedRowsAreSelected,
        () => props.tableObjectFetcher.filter,
        () => props.tableObjectFetcher.searchQuery,
    ], cancelOpeningMenu, { flush: 'sync' });

    type MenuSelection = { selection: TableActionSelection<Value>; singleSelection?: TableActionSelection<Value> };

    /**
     * The selection of a menu or action, with the rows in collapsed groups and on pages that are not loaded.
     * Returns directly when no rows have to be read, so the menu opens at once. The promise resolves to undefined when the user changed the selection or opened something else in the meantime.
     */
    function buildMenuSelection(): MenuSelection | Promise<MenuSelection | undefined> {
        cancelOpeningMenu();
        const { totalFilteredCount, objectFetcher, errorState, isReloading } = props.tableObjectFetcher;
        if (pendingCheck.value && !errorState) {
            return readMenuSelection();
        }
        const isVersioned = grouped.value || selectedInGroup.value || objectFetcher.preserveExplicitSelection === 'local';
        if (!showSelection.value || !isVersioned || partialSelectionCount.value === 'blocked' || partialSelectionCount.value === 0) {
            return { selection: buildSelectionObject() };
        }
        const loaded = new Set(values.value.map(row => row.id));
        const isEverythingLoaded = loaded.size === totalFilteredCount;
        if (markedRowsAreSelected.value) {
            const isKnown = isEverythingLoaded || (!isReloading && !!matchingMarkedRows.value) || [...markedRows.value.keys()].every(id => loaded.has(id));
            return isKnown ? { selection: buildSelectionObject() } : readMenuSelection();
        }
        if (!isEverythingLoaded) {
            return readMenuSelection();
        }
        const remaining = values.value.filter(row => !markedRows.value.has(row.id));
        return selectAllMenu(remaining.map(row => row.id), remaining[0]);
    }

    /** Pin single-row actions to the last remaining row, while bulk actions keep the inverse filter. */
    function selectAllMenu(ids: string[], single?: Value): MenuSelection {
        if (!ids.length) {
            return { selection: buildSelectionObject([], true) };
        }
        const selection = buildSelectionObject([...markedRows.value.values()], false);
        selection.shownInverseSelection = { loadedIds: ids, count: ids.length };
        return { selection, singleSelection: ids.length === 1 && single ? buildSelectionObject([single], true) : undefined };
    }

    async function readMenuSelection(): Promise<MenuSelection | undefined> {
        const controller = new AbortController();
        openingMenu = controller;
        const { signal } = controller;
        const check = pendingCheck.value;
        if (check) {
            await new Promise<void>((resolve) => {
                // The check can need the total of the table, which never arrives after an error.
                watch([pendingCheck, () => props.tableObjectFetcher.errorState], () => {
                    if (!check.controller.signal.aborted && openingMenu === controller) {
                        // The check itself can clear the marks. Only a new choice of the user closes the menu.
                        openingMenu = undefined;
                    }
                    resolve();
                }, { once: true, flush: 'sync' });
                signal.addEventListener('abort', () => resolve(), { once: true });
            });
            return signal.aborted ? undefined : buildMenuSelection();
        }
        const explicit = markedRowsAreSelected.value;
        const marked = [...markedRows.value.values()];
        const selection = buildSelectionObject(marked, explicit);
        try {
            // Reuse what the table already read, but check afterwards that nothing changed since then.
            let ids = await readMatchingIds(selection, signal, !!selection.isPageCurrent);
            if (!signal.aborted && selection.isPageCurrent && !await selection.isPageCurrent()) {
                selection.invalidateQuery?.(true);
                ids = await readMatchingIds(selection, signal);
            }
            if (signal.aborted) {
                return;
            }
            if (ids && explicit) {
                hiddenMatches.value = ids;
                const matching = marked.filter(row => ids.has(row.id));
                return { selection: { ...buildSelectionObject(matching, true), ...getLeftOutRows(matching) } };
            }
            if (ids) {
                // Show the same number as the rows that the menu acts on.
                partialSelectionCount.value = ids.size;
                let single = ids.size === 1 ? values.value.find(row => ids.has(row.id)) : undefined;
                if (ids.size === 1 && !single) {
                    const filter = mergeFilters([selection.filter.filter, { id: { $in: [...ids] } }]);
                    const page = await selection.fetcher.fetch(new LimitedFilteredRequest({ ...selection.filter, filter, limit: 1 }), { bulk: true, signal });
                    if (signal.aborted) {
                        return;
                    }
                    single = page.results[0];
                }
                return selectAllMenu([...ids], single);
            }
        } catch (error) {
            if (signal.aborted) {
                return;
            }
            reportCaughtException('browser.table.menu_selection')(error);
        }
        if (explicit) {
            return { selection: { ...selection, ...getLeftOutRows(marked) } };
        }
        // Without the hidden rows an action only continues when nothing changed since the page was loaded.
        selection.shownInverseSelection = { loadedIds: values.value.filter(row => !markedRows.value.has(row.id)).map(row => row.id), count: null };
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

        const filteredActions = props.actions.filter(a => a.needsSelection);
        const useSelection = row.cachedSelectionValue && showSelection.value;
        cancelOpeningMenu();
        const result = useSelection ? buildMenuSelection() : { selection: buildSelectionObject([row.value], true) };
        const menuSelection = result instanceof Promise ? await result : result;
        if (!menuSelection) {
            return;
        }
        isRightClicking.value = true;

        if (useSelection) {
            filteredActions.push(new AsyncTableAction({
                name: $t('%12A'),
                needsSelection: false,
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
                needsSelection: false,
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
        if (pendingCheck.value !== check || check.controller.signal.aborted || !check.counts) {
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
            pendingCheck.value = undefined;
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
            if (pendingCheck.value !== check || check.controller.signal.aborted) {
                return;
            }
            if (!current) {
                pendingCheck.value = undefined;
                return;
            }
        }
        pendingCheck.value = undefined;
        partialSelectionCount.value = check.queryChanged ? null : remaining;
    }

    // The column view may have recycled rows while a check blocked the selection.
    watch(pendingCheck, () => {
        for (const row of visibleRows.value) {
            row.cachedSelectionValue = getSelectionValue(row);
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
        pendingCheck.value = check;
        const { signal } = check.controller;
        // Pending and failed checks must never select rows revealed by widening the filter.
        partialSelectionCount.value = 'blocked';
        const exclusions = [...markedRows.value.values()];
        const remainingRequest = buildSelectionObject(exclusions, false).filter;
        const excludedRequest = buildSelectionObject(exclusions, true).filter;
        const fetcher = props.tableObjectFetcher.objectFetcher;
        try {
            // A deleted exclusion makes the previous total unreliable. Count the remaining matches directly.
            const remaining = await fetcher.fetchCount(remainingRequest, { signal, allowCachedRead: true });
            if (signal.aborted) {
                return;
            }
            const excluded = remaining === 0 ? 0 : await fetcher.fetchCount(excludedRequest, { signal, allowCachedRead: true });
            check.counts = { remaining, excluded };
            await finishExclusionCheck(check);
        } catch (error) {
            if (!signal.aborted) {
                reportCaughtException('browser.table.selection_count')(error);
            }
            if (pendingCheck.value === check) {
                pendingCheck.value = undefined;
            }
        }
    }

    function checkDeselection() {
        // Only a manual deselection can restore automatic select-all. A filter may just hide the selection.
        const total = props.tableObjectFetcher.shown.totalFilteredCount;
        if ((grouped.value || selectedInGroup.value) && (total === null || markedRows.size >= total)) {
            if (matchingMarkedRows.value?.length === total) {
                isAllSelected.value = false;
                return;
            }
            if (!matchingMarkedRows.value && shownRows.value.every(row => markedRows.value.has(row.id))) {
                void checkLastExclusion(total);
            }
        }
    }

    function setInvisibleSelectionValue(value: Value, selected: boolean, range = false) {
        if (partialSelectionCount.value === 'blocked' && (!pendingCheck.value || pendingCheck.value.queryChanged || !markedRows.value.has(value.id))) {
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
        selectedInGroup.value = hasChoices && (grouped.value || selectedInGroup.value || checksSelectionInGroups.value);
    }

    function getExpectedSelectionLength(): number {
        if (showSelection.value && groupedSelectionCount.value !== null) {
            return groupedSelectionCount.value;
        }
        if (!showSelection.value || !hasSelection.value) {
            return props.tableObjectFetcher.shown.totalFilteredCount ?? shownRows.value.length ?? 0;
        }

        return matchingSelection.value?.count ?? markedRows.size;
    }

    return {
        showSelection, selectsOnClick, canLeaveSelectionMode, setShowSelection, hasSelection, hasActionSelection, isAllSelected,
        buildSelectionObject, buildMenuSelection, cancelOpeningMenu, getExpectedSelectionLength,
        visibleRows, getSelectionValue, isRowFocused, resetRange, toggleRow, onClickRow, onRightClickRow,
    };
}
