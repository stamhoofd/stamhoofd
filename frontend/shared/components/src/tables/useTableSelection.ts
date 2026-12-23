import { reportCaughtException } from '#errors/reportCaughtException';
import { useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import type { TableAction, TableActionSelection } from '#tables/classes/TableAction.ts';
import { AsyncTableAction, checkCollectedSelection, getSelectionIdFilter } from '#tables/classes/TableAction.ts';
import type { TableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import { ComponentWithProperties, useFocused, usePresent } from '@stamhoofd/browser-navigation';
import { CountFilteredRequest, isEqualFilter, LimitedFilteredRequest, mergeFilters } from '@stamhoofd/structures';
import { sleep } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onScopeDispose, ref, shallowRef, watch, watchEffect } from 'vue';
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

    // Choices made before grouping must still respect the filter after returning to columns.
    watch(grouped, (active) => {
        if (active && markedRows.size) {
            selectedInGroup.value = true;
        }
    });

    // Collapsing only changes the loaded rows. A marked row outside the current query
    // cannot be toggled until the query changes again.
    const marksOutsideFilter = ref<number | null>(0);
    const excludedExplicitIds = shallowRef<Set<string> | null>(null);
    const countController = shallowRef<AbortController | null>(null);
    const waitingForPage = shallowRef<AbortSignal | null>(null);
    const lastExclusion = shallowRef<{
        total: number | null | 'pending';
        generation: number;
        validate?: () => Promise<boolean>;
        verifying?: boolean;
        queryChanged: boolean;
        request: LimitedFilteredRequest;
    } | null>(null);
    // A page reload must not approve a replacement order in an inverse selection.
    const staleExclusions = ref(false);
    // A bulk read may reset the page before it can report a stale selection.
    // Only a new choice or query should detach that check from the current selection.
    let selectionRevision = 0;
    let resolvedIds: { ids: ReadonlySet<string>; verified: boolean } | undefined;
    let awaitingSelectionPage = false;
    // A sync can replace the entire page while the filter and exclusions stay the same.
    let exclusionPage: (() => Promise<boolean>) | undefined;
    watch(() => props.tableObjectFetcher.staleSelectionGeneration, () => {
        if (!markedRowsAreSelected.value && (grouped.value || selectedInGroup.value)) {
            staleExclusions.value = true;
        }
    }, { flush: 'sync' });
    const verifiedRemaining = shallowRef<{ count: number; single?: Value } | null>(null);
    onScopeDispose(() => countController.value?.abort());

    function resetMarkedCount() {
        lastExclusion.value = null;
        verifiedRemaining.value = null;
        countController.value?.abort();
        countController.value = null;
        marksOutsideFilter.value = 0;
        excludedExplicitIds.value = null;
    }

    // Both sorting and refreshing replace the first page synchronously.
    // Capture only confirmed IDs before reset discards the original version check.
    let beforeRefresh: {
        validate: () => Promise<boolean>;
        ids: Set<string>;
    } | undefined;
    let retainedSortPage: (() => Promise<boolean>) | undefined;
    watch(() => props.tableObjectFetcher.sort, () => {
        retainedSortPage = props.tableObjectFetcher.selectionVersionCheck;
    }, { flush: 'sync' });
    watch(() => props.tableObjectFetcher.groupCountGeneration, () => {
        if (awaitingSelectionPage && !resolvedIds && !exclusionPage) {
            // Recovery interrupted the only page that could confirm this count.
            staleExclusions.value = true;
        }
        awaitingSelectionPage = false;
        beforeRefresh = undefined;
        const validate = props.tableObjectFetcher.selectionVersionCheck;
        if (validate && markedRowsAreSelected.value && markedRows.size) {
            const ids = new Set([...markedRows.value.keys()].filter(id => !excludedExplicitIds.value?.has(id)));
            beforeRefresh = { validate, ids };
        }
    }, { flush: 'sync' });

    // A Shift range can be applied before the new query's exclusion count starts.
    watch([() => props.tableObjectFetcher.filter, () => props.tableObjectFetcher.searchQuery], () => {
        selectionRevision++;
        exclusionPage = undefined;
        resolvedIds = undefined;
        awaitingSelectionPage = false;
        if (!markedRowsAreSelected.value && markedRows.size && !lastExclusion.value) {
            marksOutsideFilter.value = null;
        }
    }, { flush: 'sync' });

    watch([
        () => props.tableObjectFetcher.groupCountGeneration,
        () => props.tableObjectFetcher.filter,
        () => props.tableObjectFetcher.searchQuery,
    ], ([, filter, search], [, oldFilter, oldSearch]) => {
        if (search !== oldSearch || !isEqualFilter(filter, oldFilter)) {
            beforeRefresh = undefined;
        }
        // A wider search must not revive an inverse selection while its last exclusion is unconfirmed.
        if (lastExclusion.value) {
            lastExclusion.value.queryChanged = true;
            return;
        }
        refreshMarkedCount();
    });

    function refreshMarkedCount() {
        const previous = beforeRefresh;
        beforeRefresh = undefined;
        const retained = retainedSortPage;
        retainedSortPage = undefined;
        resetMarkedCount();
        const snapshot = resolvedIds;
        const table = props.tableObjectFetcher;
        const localSelectAll = !markedRowsAreSelected.value && table.objectFetcher.preserveExplicitSelection === 'local';
        if ((!grouped.value && !selectedInGroup.value) || (!markedRows.size && !snapshot && !exclusionPage)) {
            return;
        }

        const ids = [...markedRows.value.keys()];
        const checkExclusions = exclusionPage;
        if (!snapshot && !checkExclusions && table.totalFilteredCount === values.value.length) {
            const loaded = new Set(values.value.map(row => row.id));
            const outside = new Set(ids.filter(id => !loaded.has(id)));
            excludedExplicitIds.value = outside;
            marksOutsideFilter.value = outside.size;
            return;
        }

        // A pending or failed count cannot confirm a single remaining order.
        marksOutsideFilter.value = null;
        void runCount(async (signal) => {
            const outside = markedRowsAreSelected.value ? new Set(ids) : null;
            // Until the query confirms membership, the menu must not offer actions for old selections.
            if (outside) {
                excludedExplicitIds.value = new Set(ids);
            }
            const delay = (table.delayFetchUntil?.getTime() ?? 0) - Date.now();
            if (delay > 0) {
                await sleep(delay);
                if (signal.aborted) {
                    return;
                }
            }
            const originalPage = table.selectionVersionCheck;
            let count: number | undefined;
            try {
                // Reloading after a stale exclusion count could select a replacement order.
                // Validate inverse selections against the original page below.
                if (snapshot) {
                    // Closing a dialog without saving must be as safe as completing it.
                    const query = new CountFilteredRequest({ filter: table.filter, search: table.searchQuery });
                    const remaining = new Set<string>();
                    const exclusions = new Set(ids);
                    let matchedExclusions = 0;
                    const total = await table.objectFetcher.fetchCount(query, {
                        signal, versionSignal: table.loadSignal, uncollapsedQuery: query,
                        onMatch: (id) => {
                            const excluded = exclusions.has(id);
                            if (excluded) {
                                matchedExclusions++;
                            }
                            if (excluded || snapshot.ids.has(id)) {
                                remaining.add(id);
                            }
                        },
                    });
                    if (signal.aborted || snapshot !== resolvedIds) {
                        return;
                    }
                    if (total !== remaining.size) {
                        staleExclusions.value = true;
                        return;
                    }
                    count = matchedExclusions;
                    resolvedIds = { ids: remaining, verified: true };
                } else if (!ids.length) {
                    // Even without exclusions, a sync can replace a hidden match without changing the total.
                    count = 0;
                } else {
                    count = outside
                        ? await table.fetchGroupCount({ id: { $in: ids } }, signal, id => outside.delete(id))
                        : await table.fetchGroupCount({ id: { $in: ids } }, signal, undefined, 'preserve-selection');
                }
            } catch (error) {
                if (snapshot && !signal.aborted && snapshot === resolvedIds) {
                    staleExclusions.value = true;
                }
                if (outside && previous && !signal.aborted && await previous.validate() && !signal.aborted) {
                    const unknown = excludedExplicitIds.value;
                    if (unknown) {
                        excludedExplicitIds.value = new Set([...unknown].filter(id => !previous.ids.has(id)));
                    }
                }
                if (outside || snapshot || signal.aborted) {
                    throw error;
                }
                // The fallback may probe the new page only after checking the original selection.
                reportCaughtException('browser.table.group_count')(error);
            }
            if (signal.aborted) {
                return;
            }
            // The first page may arrive during the exclusion count. A scan can replace
            // one of its matches without changing the total.
            if (!outside) {
                if (!snapshot && checkExclusions && checkExclusions !== table.selectionVersionCheck) {
                    const current = await checkExclusions().catch((error: unknown) => {
                        if (!signal.aborted) {
                            reportCaughtException('browser.table.hidden_selection')(error);
                        }
                        return false;
                    });
                    if (signal.aborted || checkExclusions !== exclusionPage) {
                        return;
                    }
                    if (!current) {
                        staleExclusions.value = true;
                        return;
                    }
                }
                let validate = lastExclusion.value?.validate ?? originalPage ?? table.selectionVersionCheck;
                // A debounced search also uses retryTimer before it starts loading.
                const loading = () => table.fetchingData || (!!table.retryTimer && table.retryCount === 0 && !!table.nextRequest);
                if (!validate && loading()) {
                    // Hold the count, but don't keep a menu open while its page is unavailable.
                    waitingForPage.value = signal;
                    await waitWhile(() => loading() && !table.selectionVersionCheck, signal);
                    if (waitingForPage.value === signal) {
                        waitingForPage.value = null;
                    }
                    validate = table.selectionVersionCheck;
                }
                if (signal.aborted || (!validate && (table.errorState || table.retryTimer))) {
                    return;
                }
                if (validate && (!await validate() || signal.aborted)) {
                    // A sort keeps the previous page only to validate reused totals until the new page arrives.
                    if (!signal.aborted && (lastExclusion.value || (validate !== retained && table.selectionVersionCheck === validate))) {
                        staleExclusions.value = true;
                    }
                    return;
                }
                // A filter change clears the old page. Keep the newly validated membership across later syncs.
                if (!signal.aborted && (snapshot || (validate && localSelectAll))) {
                    exclusionPage = validate;
                    // A sync can immediately reload the same search after the exclusion count.
                    if (!snapshot && !checkExclusions && validate && validate === table.selectionVersionCheck
                        && values.value.length === table.totalFilteredCount) {
                        resolvedIds = { ids: new Set(values.value.map(row => row.id)), verified: true };
                    }
                }
            }
            if (count === undefined) {
                if (lastExclusion.value?.validate) {
                    await verifyLastExclusion(signal);
                }
                return;
            }
            marksOutsideFilter.value = ids.length - count;
            if (outside && count === ids.length) {
                excludedExplicitIds.value = null;
            } else if (outside?.size === marksOutsideFilter.value) {
                excludedExplicitIds.value = outside;
            }
            if (lastExclusion.value) {
                await verifyLastExclusion(signal);
            }
        });
    }

    async function runCount(count: (signal: AbortSignal) => Promise<void>) {
        countController.value?.abort();
        const controller = new AbortController();
        countController.value = controller;
        try {
            await count(controller.signal);
        } catch (error) {
            if (!controller.signal.aborted) {
                reportCaughtException('browser.table.group_count')(error);
            }
        } finally {
            if (countController.value === controller) {
                countController.value = null;
            }
        }
    }

    function fetchRemainingRows(filter: LimitedFilteredRequest, options: { signal: AbortSignal; bulk: boolean }) {
        const request = new LimitedFilteredRequest({ ...filter, limit: 2 });
        return props.tableObjectFetcher.objectFetcher.fetch(request, { ...options, selectionProbe: true }).then(page => ({
            ...page,
            isCurrent: page.isSelectionCurrent ?? page.isCurrent,
        }));
    }

    const waitingForTotal = computed(() => {
        const table = props.tableObjectFetcher;
        // A collapse validates the retained page before restarting the count in the same generation.
        return table.totalFilteredCount === null && !!(table.fetchingFilteredCount || table.fetchingData || table.retryTimer);
    });

    // Keep the first total for this query even if the search changes before the exclusions arrive.
    watch(() => props.tableObjectFetcher.totalFilteredCount, (total) => {
        const check = lastExclusion.value;
        const table = props.tableObjectFetcher;
        if (total !== null && check?.total === 'pending' && !check.queryChanged
            && check.generation === table.groupCountGeneration && check.request.search === table.searchQuery) {
            check.total = total;
        }
    }, { flush: 'sync' });

    function waitWhile(pending: () => boolean, signal: AbortSignal) {
        return new Promise<void>((resolve) => {
            const finish = () => {
                stopWaiting();
                signal.removeEventListener('abort', finish);
                resolve();
            };
            const stopWaiting = watch(pending, finish);
            signal.addEventListener('abort', finish, { once: true });
        });
    }

    async function verifyLastExclusion(signal: AbortSignal) {
        const check = lastExclusion.value;
        if (!check) {
            return;
        }
        check.verifying = true;
        const pending = () => waitingForTotal.value && lastExclusion.value === check
            && check.generation === props.tableObjectFetcher.groupCountGeneration;
        if (check.total === 'pending' && pending()) {
            await waitWhile(pending, signal);
        }
        if (signal.aborted || lastExclusion.value !== check) {
            return;
        }
        // Sorting and searching abort the original total. Only a verified original page can replace it.
        const interrupted = check.total === 'pending';
        if (check.total === 'pending') {
            if (!check.validate || (!check.queryChanged && JSON.stringify(check.request.sort) === JSON.stringify(getActionSort()))) {
                return;
            }
            check.total = null;
        }
        if (check.total === null && marksOutsideFilter.value !== null && !interrupted) {
            const remaining = await props.tableObjectFetcher.objectFetcher.fetchCount(check.request, { signal });
            const original = !check.validate || (!signal.aborted && await check.validate());
            if (!signal.aborted && lastExclusion.value === check) {
                if (original) {
                    confirmLastExclusion(remaining);
                } else {
                    staleExclusions.value = true;
                }
            }
            return;
        }

        // If every original order was excluded, don't pick up new orders added during the count.
        const estimate = check.total === null || marksOutsideFilter.value === null
            ? null
            : check.total - (markedRows.size - marksOutsideFilter.value);
        if (estimate !== null && estimate <= 0) {
            setAllSelected(false);
            return;
        }

        const validate = check.validate;
        // A second deselection can start a new probe with its own signal. Its result
        // still needs to match the original page, even if the total is unchanged.
        for (let attempt = 0; attempt < 2; attempt++) {
            const { results, next, isCurrent, isPageCurrent } = await fetchRemainingRows(check.request, { signal, bulk: false });
            const current = !isCurrent || (!signal.aborted && await isCurrent());
            const original = !validate || (!signal.aborted && await validate());
            if (signal.aborted || lastExclusion.value !== check) {
                return;
            }
            if (!original || !current) {
                staleExclusions.value = true;
                return;
            }
            if (isPageCurrent?.() !== false) {
                // A failed exclusion count must never restore the default export of all rows.
                if (marksOutsideFilter.value === null && !results.length) {
                    return;
                }
                const remaining = next && estimate !== null ? estimate : results.length;
                confirmLastExclusion(remaining, !next && results.length === 1 ? results[0] : undefined);
                return;
            }
        }
    }

    function confirmLastExclusion(remaining: number, single?: Value) {
        if (remaining === 0) {
            setAllSelected(false);
        } else if (remaining > 0) {
            if (lastExclusion.value?.queryChanged) {
                refreshMarkedCount();
            } else {
                verifiedRemaining.value = { count: remaining, single };
                lastExclusion.value = null;
            }
        }
    }

    // Columns can recycle rows while verification is pending, even if a new choice cancels it.
    watch([lastExclusion, staleExclusions], () => {
        for (const row of visibleRows.value) {
            row.cachedSelectionValue = getSelectionValue(row);
        }
    });

    // A row that matched this query stays confirmed when its group is collapsed,
    // even if the separate selection count failed.
    watchEffect(() => {
        const outside = excludedExplicitIds.value;
        if (!outside?.size || !markedRowsAreSelected.value) {
            return;
        }
        const remaining = new Set(outside);
        for (const row of values.value) {
            remaining.delete(row.id);
        }
        if (remaining.size !== outside.size) {
            excludedExplicitIds.value = remaining.size ? remaining : null;
        }
    });

    // A partial page cannot tell us whether a marked row is hidden by the filter or still to be loaded.
    const matchingMarkedRows = computed(() => {
        if (!markedRows.size || (!grouped.value && !selectedInGroup.value)) {
            return null;
        }
        const partial = props.tableObjectFetcher.totalFilteredCount !== values.value.length;
        const outside = partial && markedRowsAreSelected.value ? excludedExplicitIds.value : null;
        if (partial && !outside) {
            return null;
        }
        const ids = new Set(values.value.map(row => row.id));
        if (!partial && ids.size !== values.value.length) {
            return null;
        }
        // A loaded row is a confirmed match even when counting the hidden selection failed.
        return [...markedRows.value.values()].filter(row => ids.has(row.id) || (outside && !outside.has(row.id)));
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
    const matchingMarkCount = computed(() => matchingMarkedRows.value?.length ?? Math.max(0, markedRows.size - (marksOutsideFilter.value ?? 0)));
    const countConfirmed = computed(() => props.tableObjectFetcher.totalFilteredCount !== null
        && (marksOutsideFilter.value !== null || matchingMarkedRows.value !== null));

    let pendingMenu: AbortController | undefined;
    function rememberAllMatches() {
        const table = props.tableObjectFetcher;
        if (table.objectFetcher.preserveExplicitSelection !== 'local') {
            return;
        }
        // The count can supply the original ticket matches before the first page is validated.
        exclusionPage ??= table.selectionVersionCheck;
        awaitingSelectionPage = false;
        if (resolvedIds || table.totalFilteredCount === null) {
            return;
        }
        if (table.totalFilteredCount === 0) {
            resolvedIds = { ids: new Set(), verified: false };
            return;
        }
        const cached = table.objectFetcher.getCachedSelectionIds?.(table.loadSignal);
        if (exclusionPage && values.value.length === table.totalFilteredCount) {
            resolvedIds = { ids: new Set(values.value.map(row => row.id)), verified: true };
        } else if (cached && cached.size === table.totalFilteredCount) {
            resolvedIds = { ids: cached, verified: false };
        } else if (!exclusionPage) {
            awaitingSelectionPage = true;
        }
    }

    watch([() => props.tableObjectFetcher.selectionVersionCheck, () => props.tableObjectFetcher.totalFilteredCount], () => {
        // A new query keeps select-all but needs its own baseline before the next sync.
        if (!markedRowsAreSelected.value && !markedRows.size && !staleExclusions.value && !countController.value && !exclusionPage) {
            rememberAllMatches();
        }
    });

    function setAllSelected(selected: boolean) {
        if (supportsGrouping?.value || grouped.value) {
            resetRange();
        }
        exclusionPage = undefined;
        awaitingSelectionPage = false;
        selectionRevision++;
        resolvedIds = undefined;
        if (selected) {
            rememberAllMatches();
        }
        staleExclusions.value = false;
        resetMarkedCount();
        markedRowsAreSelected.value = !selected;
        selectedInGroup.value = selected && (grouped.value || !!supportsGrouping?.value);
        markedRows.clear();

        for (const visibleRow of visibleRows.value) {
            visibleRow.cachedSelectionValue = selected;
        }
    }

    const isAllSelected = computed({
        get: () => {
            if (staleExclusions.value) {
                return false;
            }
            if (matchingSelection.value) {
                return matchingSelection.value.all;
            }
            if (markedRowsAreSelected.value) {
                const count = matchingMarkCount.value;
                return count > 0 && count === (props.tableObjectFetcher.totalFilteredCount ?? values.value.length);
            } else {
                return !lastExclusion.value && matchingMarkCount.value === 0;
            }
        },
        set: (selected: boolean) => {
            pendingMenu?.abort();
            setAllSelected(selected);
        },
    });
    const groupedSelectionCount = computed(() => {
        if (!grouped.value && !selectedInGroup.value) {
            return null;
        }
        if (markedRowsAreSelected.value) {
            return markedRows.size ? matchingMarkCount.value : null;
        }
        if (staleExclusions.value || lastExclusion.value !== null) {
            return 0;
        }
        const total = props.tableObjectFetcher.totalFilteredCount;
        if (!countConfirmed.value && verifiedRemaining.value !== null) {
            return verifiedRemaining.value.count;
        }
        const remaining = (total ?? values.value.length) - matchingMarkCount.value;
        if (!countConfirmed.value && remaining <= 0) {
            // Exclusions can belong to a previous search. Visible matches are a lower bound.
            return values.value.filter(row => !markedRows.value.has(row.id)).length;
        }
        return Math.max(0, remaining);
    });

    const hasSelection = computed(() => {
        if (matchingSelection.value) {
            return matchingSelection.value.count > 0;
        }
        if (markedRowsAreSelected.value) {
            return matchingMarkCount.value > 0;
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
        const table = props.tableObjectFetcher;
        const awaitingPage = table.fetchingData || table.errorState || table.retryTimer || (table.nextRequest && !table.objects.length);
        const explicitGroupSelection = selectedInGroup.value;
        const revision = selectionRevision;
        const versioned = grouped.value || explicitGroupSelection || fetcher.preserveExplicitSelection === 'local';
        const isPageCurrent = versioned ? table.selectionVersionCheck ?? (awaitingPage ? null : undefined) : undefined;
        const hasLoadedAllRows = () => {
            return !table.nextRequest && !table.fetchingData && (table.visibleCount === null || table.objects.length === table.visibleCount);
        };
        const canUseCache = !grouped.value && !selectedInGroup.value && getFilteredCount() === props.tableObjectFetcher.objects.length;
        const getLoadedRows = grouped.value || explicitGroupSelection ? () => props.tableObjectFetcher.objects : undefined;
        function invalidateQuery(membershipChanged: boolean) {
            if (versioned) {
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

            const idFilter = getSelectionIdFilter(customMarkedRows.map(row => row.id), true);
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
                isPageCurrent,
                isRowCollapsed,
                invalidateQuery,
                rememberSelection: (ids) => {
                    if (!markedRowsAreSelected.value && revision === selectionRevision && !staleExclusions.value) {
                        // Keep known exclusions too. Rechecking a box can restore one of them
                        // without extending the selection to orders added by a later sync.
                        resolvedIds = { ids: new Set([...ids, ...customMarkedRows.map(row => row.id)]), verified: true };
                    }
                },
                onStaleSelection: () => {
                    if (!markedRowsAreSelected.value && revision === selectionRevision
                        && markedRows.size === customMarkedRows.length && customMarkedRows.every(row => markedRows.value.has(row.id))) {
                        staleExclusions.value = true;
                    }
                },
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
            hasLoadedAllRows,
            // Automatic exports reuse the displayed rows, so unchanged IDs alone are insufficient.
            isPageCurrent: versioned ? table.firstPageVersionCheck ?? isPageCurrent : undefined,
            isRowCollapsed,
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

            // Only undo changes made by the previous range, keeping earlier individual choices.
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
            const preserveChoices = supportsGrouping?.value || grouped.value;
            for (let i = startIndex; i <= endIndex; i++) {
                const r = visibleRows.value.find(r => r.currentIndex === i);
                const value = r ? r.value : values.value[i];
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
            pendingMenu?.abort();
            await openRow(row.value);
        }
    }

    type MenuSelection = { actions?: TableAction<Value>[]; selection: TableActionSelection<Value>; singleSelection?: TableActionSelection<Value> };
    onScopeDispose(() => pendingMenu?.abort());
    const checkingSelection = computed(() => {
        if (waitingForPage.value && waitingForPage.value === countController.value?.signal) {
            return false;
        }
        // The exclusion count can finish before the debounced search even starts fetching its total.
        if (!markedRowsAreSelected.value && (grouped.value || selectedInGroup.value) && waitingForTotal.value) {
            return true;
        }
        return !!countController.value && (
            !!excludedExplicitIds.value?.size || lastExclusion.value !== null
            // All replacement rows can be visible before the original membership is checked.
            || (!markedRowsAreSelected.value && (!countConfirmed.value || !!exclusionPage || !!resolvedIds))
        );
    });

    async function resolveHiddenSelection(selection: TableActionSelection<Value>, includeSingle = true, cached?: Value): Promise<MenuSelection | undefined> {
        const controller = new AbortController();
        pendingMenu = controller;
        const { signal } = controller;
        const stop = watch([
            focused,
            showSelection,
            () => props.tableObjectFetcher._clearIndex,
            () => props.tableObjectFetcher.filter,
            () => props.tableObjectFetcher.searchQuery,
        ], () => controller.abort(), { flush: 'sync' });
        try {
            if (checkingSelection.value) {
                // Rebuild the menu once the search has checked the hidden IDs or all choices have loaded.
                await waitWhile(() => checkingSelection.value, signal);
                if (signal.aborted) {
                    return;
                }
                // The verification we just awaited can already have found the only hidden row.
                cached = verifiedRemaining.value?.single;
                if (!cached || countConfirmed.value || lastExclusion.value) {
                    pendingMenu = undefined;
                    return buildMenuSelection(includeSingle);
                }
                selection = buildSelectionObject();
            }

            // The action filter includes exclusions but still covers collapsed groups.
            const failedCount = !countConfirmed.value && marksOutsideFilter.value === null;
            const table = props.tableObjectFetcher;
            const validate = table.selectionVersionCheck;
            if (!validate && (table.fetchingData || table.errorState || table.retryTimer)) {
                return;
            }
            const preserveExclusions = !selection.markedRowsAreSelected && selection.markedRows.size > 0;
            const checkOriginal = async (single?: Value) => {
                if (!validate) {
                    return true;
                }
                const canRefresh = !failedCount && !preserveExclusions;
                if (single && table.objectFetcher.preserveExplicitSelection === 'local') {
                    if (await checkCollectedSelection(selection, [single.id])) {
                        return true;
                    }
                    // A temporary replacement can leave the original page valid again.
                    if (canRefresh && !signal.aborted && !await table.checkPageVersion(validate, signal)) {
                        return false;
                    }
                } else if (canRefresh) {
                    return table.checkPageVersion(validate, signal);
                } else if (await validate()) {
                    return true;
                }
                if (!signal.aborted && table.selectionVersionCheck === validate) {
                    staleExclusions.value = true;
                }
                return false;
            };
            const recoveryMenu = () => {
                if (!signal.aborted && staleExclusions.value) {
                    pendingMenu = undefined;
                    return buildMenuSelection(includeSingle);
                }
            };
            const singleMenu = (row: Value) => {
                // Opening the detail can synchronise the same order and replace the page.
                if (table.objectFetcher.preserveExplicitSelection === 'local') {
                    selection.rememberSelection?.([row.id]);
                }
                return { selection, singleSelection: includeSingle ? buildSelectionObject([row], true) : undefined };
            };
            if (cached) {
                if (!await checkOriginal(cached) || signal.aborted) {
                    return recoveryMenu();
                }
                return singleMenu(cached);
            }
            const page = await fetchRemainingRows(selection.filter, { signal, bulk: !failedCount }).catch(async (error) => {
                // An empty offline lookup can fail before the stale page is detected.
                if (!signal.aborted && !await checkOriginal()) {
                    return;
                }
                throw error;
            });
            if (signal.aborted || !page) {
                return recoveryMenu();
            }
            const { results, next, isCurrent, isPageCurrent } = page;
            const single = !next && results.length === 1 ? results[0] : undefined;
            if (!await checkOriginal(single)) {
                return recoveryMenu();
            }
            if (failedCount) {
                // A fresh probe cannot supply a missing snapshot for a versioned query.
                // Reloading an unconfirmed exclusion could select a new match on the next page.
                const original = !!validate || !isCurrent;
                const current = !isCurrent || (!signal.aborted && await isCurrent());
                if (signal.aborted || !original || !current || isPageCurrent?.() === false) {
                    return;
                }
                // A short probe confirms at least these matches, even when the exact total is unknown.
                verifiedRemaining.value = { count: results.length, single };
            }
            if (signal.aborted) {
                return;
            }
            if (single) {
                return singleMenu(single);
            }
            if (!next && !results.length) {
                return { selection: buildSelectionObject([], true) };
            }
        } catch (error) {
            if (signal.aborted) {
                return;
            }
            reportCaughtException('browser.table.hidden_selection')(error);
            return;
        } finally {
            stop();
            if (pendingMenu === controller) {
                pendingMenu = undefined;
            }
        }
        return { selection };
    }

    function buildMenuSelection(includeSingle = true): MenuSelection | Promise<MenuSelection | undefined> {
        pendingMenu?.abort();
        const selection = buildSelectionObject();
        if (staleExclusions.value) {
            // Rebuilding an inverse selection automatically could include a replacement order.
            return {
                selection: buildSelectionObject([], true),
                actions: [new AsyncTableAction<Value>({
                    name: $t('Selectie wissen en vernieuwen'),
                    needsSelection: false,
                    handler: () => {
                        if (staleExclusions.value) {
                            setAllSelected(false);
                            props.tableObjectFetcher.reset(true, true);
                        }
                    },
                })],
            };
        }
        // A confirmed empty query has no hidden rows to verify, even if its offline page is retrying.
        if (selectedInGroup.value && !markedRowsAreSelected.value && props.tableObjectFetcher.totalFilteredCount === 0) {
            return { selection: buildSelectionObject([], true) };
        }
        if (checkingSelection.value) {
            return resolveHiddenSelection(selection, includeSingle);
        }
        if (showSelection.value && !markedRowsAreSelected.value && !lastExclusion.value
            && marksOutsideFilter.value === null && !countConfirmed.value && verifiedRemaining.value?.count !== 0) {
            // An empty viewport after a failed count does not prove that the hidden selection is empty.
            return resolveHiddenSelection(buildSelectionObject([...markedRows.value.values()], false), includeSingle);
        }
        // Pin single-row actions to the remaining order while bulk actions keep the inverse filter.
        if ((grouped.value || selectedInGroup.value) && selection.markedRowsAreSelected === false && countConfirmed.value && groupedSelectionCount.value === 1) {
            const remaining = values.value.filter(row => !selection.markedRows.has(row.id));
            if (includeSingle && remaining.length === 1) {
                return { selection, singleSelection: buildSelectionObject(remaining, true) };
            }
            if (!remaining.length) {
                // The last exclusion may already have resolved the hidden order before the menu opened.
                return resolveHiddenSelection(selection, includeSingle, verifiedRemaining.value?.single);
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
        pendingMenu?.abort();
        const result = useSelection ? buildMenuSelection() : { selection: buildSelectionObject([row.value], true) };
        const menuSelection = result instanceof Promise ? await result : result;
        if (!menuSelection) {
            isRightClicking.value = false;
            return;
        }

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
        if (staleExclusions.value) {
            return false;
        }
        const found = markedRows.value.has(value.id);

        if (markedRowsAreSelected.value) {
            return found;
        } else {
            return !lastExclusion.value && !found;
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

    function checkDeselection() {
        // Only a manual deselection can restore automatic select-all. A filter may just hide the selection.
        const total = props.tableObjectFetcher.totalFilteredCount;
        if ((grouped.value || selectedInGroup.value) && (total === null || markedRows.size >= total)) {
            if (countConfirmed.value && matchingMarkCount.value === total) {
                setAllSelected(false);
                return;
            }
            if (!matchingMarkedRows.value && values.value.every(row => markedRows.value.has(row.id))) {
                const request = buildSelectionObject([...markedRows.value.values()], false).filter;
                lastExclusion.value = {
                    total: waitingForTotal.value ? 'pending' : total,
                    generation: props.tableObjectFetcher.groupCountGeneration,
                    validate: props.tableObjectFetcher.selectionVersionCheck,
                    queryChanged: false,
                    request,
                };
                // A pending count verifies the last choice when it finishes. Retry a failed one against the page version.
                if (marksOutsideFilter.value !== null || !countController.value) {
                    void runCount(verifyLastExclusion);
                }
            }
        }
    }

    function setInvisibleSelectionValue(value: Value, selected: boolean, range = false) {
        selectionRevision++;
        // Exclusions change which of the verified matches are selected, not the matches themselves.
        if (!countController.value && !selected && !resolvedIds?.verified) {
            resolvedIds = undefined;
        }
        pendingMenu?.abort();
        if (staleExclusions.value || (lastExclusion.value && (lastExclusion.value.queryChanged || !countController.value || !markedRows.value.has(value.id)))) {
            // A new choice must not carry an unconfirmed inverse selection into another query.
            setAllSelected(false);
        }
        // A running count can verify a later choice, but a probe is tied to one exclusion.
        if (lastExclusion.value?.verifying) {
            countController.value?.abort();
            countController.value = null;
        }
        lastExclusion.value = null;
        verifiedRemaining.value = null;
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
        if (markedRowsAreSelected.value) {
            exclusionPage = undefined;
        } else if (props.tableObjectFetcher.objectFetcher.preserveExplicitSelection === 'local') {
            exclusionPage ??= props.tableObjectFetcher.selectionVersionCheck;
        }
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
