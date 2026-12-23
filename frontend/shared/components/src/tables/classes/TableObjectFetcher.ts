import { reportBrowserException } from '#errors/reportCaughtException';
import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import type { SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { CountFilteredRequest, LimitedFilteredRequest, isEmptyFilter, isEqualFilter, mergeFilters } from '@stamhoofd/structures';
import { onBeforeUnmount, reactive } from 'vue';
import type { TableGrouping } from '#tables/hooks/useTableViewPreferences';
import type { ObjectFetcher, SelectionVersionCheck } from './ObjectFetcher';
import { reportPageFetchFailure } from './ObjectFetcher';
import { AutoEncoder } from '@stamhoofd/common-encoding';
import { isUpdatableObject } from '@stamhoofd/structures/UpdatableObject.js';

export function useTableObjectFetcher<O extends { id: string }, OF extends ObjectFetcher<O> = ObjectFetcher<O>>(objectFetcher: OF): TableObjectFetcher<O> {
    const fetcher = reactive(new TableObjectFetcher<O>({
        objectFetcher,
        maxLimit: 100,
    })) as any;

    onBeforeUnmount(() => {
        fetcher.destroy();
    });

    return fetcher;
}

/**
 * Pass the active grouping from useTableViewPreferences. Keep both positions even for
 * the same column so extendSort can distinguish grouped queries and append a stable id.
 */
export function getTableSort<T>(rowSort: SortList, grouping: TableGrouping<T> | null = null): SortList {
    if (!grouping?.column.group || rowSort.length !== 1 || rowSort[0].key === 'id') {
        return rowSort;
    }
    return [{ key: grouping.column.group.sortKey ?? grouping.column.id, order: grouping.direction }, ...rowSort];
}

type GroupStart = { key: unknown; start: number };

export class TableObjectFetcher<O extends { id: string }> {
    objectFetcher: ObjectFetcher<O>;

    /**
     * When the table reloads, try to reuse these references if possible
     */
    _objectReferenceCache: Map<string, O & AutoEncoder> = new Map();
    objects: O[] = [];
    private groupedIds: Set<string> | null = null;
    private recoveringGroupedPages = false;
    private recoveringHeading?: { filter: StamhoofdFilter; wasVisible: boolean };
    private groupFilterForRow?: (row: O) => StamhoofdFilter;
    baseFilter: StamhoofdFilter | null = null;
    searchQuery = '';

    currentStartIndex = 0;
    currentEndIndex = -1;
    fetchMargin = 0;

    totalCount: number | null = null;
    totalFilteredCount: number | null = null;
    private collapsed: { filter: StamhoofdFilter; count: number | null; fetchingCount: boolean } | null = null;

    fetchingCount = false;
    fetchingFilteredCount = false;
    fetchingData = false;
    delayFetchUntil: Date | null = null;

    limit = STAMHOOFD.environment === 'development' ? 100 : 100; // To help catch bugs in pagination
    maxLimit = 100;
    minimumLimit = STAMHOOFD.environment === 'development' ? 10 : 10; // To help catch bugs in pagination
    sort: SortList = [];

    retryTimer: ReturnType<typeof setTimeout> | null = null;
    retryCount = 0;

    errorState: Error | null = null;
    // A normal reload preserves the selection. Discard it when cached rows must be forgotten.
    selectionReset = 0;

    // todo: add rate limits if scrolling too fast
    _clearIndex = 0;
    // Collapsing a group cancels row requests but leaves every group's membership unchanged.
    groupCountGeneration = 0;
    // A replacement page cannot confirm an inverse selection from a stale snapshot.
    staleSelectionGeneration = 0;

    /**
     * Aborted on every reset, so fetches whose results would be discarded stop early.
     */
    _abortController = new AbortController();

    get loadSignal() {
        return this._abortController.signal;
    }

    /** Capture this check before a later search replaces the first page. */
    get firstPageVersionCheck() {
        return this.isFirstPageCurrent;
    }

    get selectionVersionCheck() {
        return this.isFirstSelectionCurrent ?? this.firstPageVersionCheck;
    }

    private isFirstSelectionCurrent?: SelectionVersionCheck;
    private retainedSelection?: () => Promise<boolean>;

    nextRequest: LimitedFilteredRequest | null = null;
    // IndexedDB associates its cursor with the exact next request it returned.
    private readonly pageCursors = new Map<number, LimitedFilteredRequest>();
    private isFirstPageCurrent?: () => Promise<boolean>;
    private skipPrefix: StamhoofdFilter | null = null;
    pendingGroup: GroupStart | null = null;

    constructor({ objectFetcher, maxLimit }: { objectFetcher: ObjectFetcher<O>; maxLimit?: number }) {
        this.objectFetcher = objectFetcher;
        this.maxLimit = maxLimit ?? this.maxLimit;
    }

    get filter() {
        return mergeFilters([this.baseFilter, this.objectFetcher.requiredFilter ?? null]);
    }

    /** Count the whole group, even when its rows are hidden in the list. */
    async fetchGroupCount(groupFilter: StamhoofdFilter, signal: AbortSignal, onMatch?: (id: string) => void, recovery: 'refresh' | 'preserve-selection' = 'refresh') {
        const generation = this.groupCountGeneration;
        const count = await this.objectFetcher.fetchCount(new CountFilteredRequest({
            filter: mergeFilters([this.filter, groupFilter]),
            search: this.searchQuery,
        }), { signal, allowCachedRead: this.objectFetcher.isOffline && !!this.searchQuery, onMatch, groupFilter, versionSignal: this.loadSignal, uncollapsedQuery: this.uncollapsedQuery });
        // A toggle at row zero replaces the page but keeps this generation's headings.
        let validate = this.isFirstPageCurrent;
        while (recovery === 'refresh' && validate && !signal.aborted && generation === this.groupCountGeneration) {
            await this.checkPageVersion(validate, signal, groupFilter);
            if (validate === this.isFirstPageCurrent) {
                break;
            }
            validate = this.isFirstPageCurrent;
        }
        return count;
    }

    private get retainedMembership() {
        // A continuation or heading can invalidate the local first page even without a preceding toggle.
        return this.retainedSelection ?? (this.objectFetcher.preserveExplicitSelection === 'local' ? this.selectionVersionCheck : undefined);
    }

    private async validateRetainedPage(validate: () => Promise<boolean>, signal: AbortSignal) {
        const membership = this.retainedMembership;
        const current = await validate();
        if (current || signal.aborted || !membership) {
            return current;
        }
        // A ticket scan can invalidate displayed rows without changing the selection.
        const stale = membership === validate || !await membership();
        if (stale && !signal.aborted && membership === this.retainedMembership) {
            this.staleSelectionGeneration++;
        }
        return false;
    }

    /** Only the original query may schedule recovery for a stale heading or selection. */
    async checkPageVersion(validate: () => Promise<boolean>, signal: AbortSignal, heading?: StamhoofdFilter) {
        // A pending menu checks its own exclusions before asking for a page refresh.
        const current = heading ? await this.validateRetainedPage(validate, signal) : await validate();
        if (signal.aborted || (this.firstPageVersionCheck !== validate && this.selectionVersionCheck !== validate)) {
            return false;
        }
        if (!current && !this.errorState && !this.retryTimer) {
            this.recoverGroupedPages(heading);
        } else if (current && heading && this.recoveringHeading && isEqualFilter(heading, this.recoveringHeading.filter)) {
            this.recoveringHeading = undefined;
        }
        return current;
    }

    private get uncollapsedQuery() {
        return this.collapsed ? new CountFilteredRequest({ filter: this.filter, search: this.searchQuery }) : undefined;
    }

    private get rowFilter() {
        return this.collapsed ? mergeFilters([this.filter, this.collapsed.filter]) : this.filter;
    }

    get visibleCount(): number | null {
        return this.collapsed ? this.collapsed.count : this.totalFilteredCount;
    }

    destroy() {
        this.cancelRetry();
        this.groupCountGeneration++;
        this.abortRunningFetches();
        Request.cancelAll(this.objectFetcher);
        if (this.objectFetcher.destroy) {
            this.objectFetcher.destroy();
        }
        this._objectReferenceCache.clear();
        this.pageCursors.clear();
        this.isFirstPageCurrent = undefined;
        this.isFirstSelectionCurrent = undefined;
        this.objects = []; // Fast memory cleanup
    }

    resetRetryCount() {
        this.retryCount = 0;
    }

    cancelRetry() {
        if (this.retryTimer) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }
    }

    scheduleRetry(error: Error) {
        if (this.retryTimer) {
            return;
        }

        if (!Request.isNetworkError(error)) {
            // Do not retry but display the message and ask a manual retry
            this.errorState = error;
            return;
        }

        this.retryCount += 1;

        const waitTime = Math.min(this.retryCount * 5 * 1000, 20000);
        const shorterWaitTime = Math.min(this.retryCount * 200, 20000);

        // Require mininmum wait time, if a reset happens before the wait time
        this.delayFetchUntil = new Date(new Date().getTime() + shorterWaitTime);

        this.retryTimer = setTimeout(() => {
            console.info('Retrying fetching after ' + waitTime / 1000 + 's: now');
            this.fetchIfNeeded().catch(reportPageFetchFailure);
        }, waitTime);
    }

    cacheBeforeReset(objet: O) {
        if (objet instanceof AutoEncoder) {
            this._objectReferenceCache.set(objet.id, objet);
        }
    }

    abortRunningFetches() {
        this._clearIndex += 1;
        this._abortController.abort();
        this._abortController = new AbortController();
    }

    // With hidden rows a short page cannot correct a stale total after a refresh.
    reset(total = this.collapsed !== null, filteredCount = this.collapsed !== null, error: Error | null = null) {
        // Sorting a local selection keeps the query and its counts, just like toggling a group.
        this.retainedSelection = !total && !filteredCount && this.objectFetcher.preserveExplicitSelection === 'local'
            ? this.selectionVersionCheck
            : undefined;
        this.recoveringHeading = undefined;
        this.groupCountGeneration++;
        this.restart(total, filteredCount, null, error);
    }

    private restart(total: boolean, filteredCount: boolean, group: GroupStart | null, error: Error | null = null) {
        console.info('Reset');
        this.recoveringGroupedPages = false;

        const previous = this.loadSignal;
        this.abortRunningFetches();
        if (!total && !filteredCount && this.totalFilteredCount !== null && this.isFirstPageCurrent) {
            this.objectFetcher.retainSelectionIds?.(previous, this.loadSignal);
        }

        const keep = group?.start ?? 0;
        if (!keep) {
            this.groupedIds?.clear();
        }
        this.pendingGroup = group;
        let cursor = 0;
        for (const index of this.pageCursors.keys()) {
            if (index > keep) {
                this.pageCursors.delete(index);
            } else {
                cursor = index;
            }
        }
        // A group can start mid-page. Exclude the already loaded part of that
        // page only on the first request after resuming from the preceding cursor.
        this.skipPrefix = cursor < keep ? { $not: { id: { $in: this.objects.slice(cursor, keep).map(o => o.id) } } } : null;

        if (error) {
            this.selectionReset++;
            this._objectReferenceCache.clear();
        } else {
            for (let i = keep; i < this.objects.length; i++) {
                const o = this.objects[i];
                if (keep) {
                    this.groupedIds?.delete(o.id);
                }
                if (o instanceof AutoEncoder && !this._objectReferenceCache.has(o.id)) {
                    this._objectReferenceCache.set(o.id, o);
                }
            }
        }

        this.objects = this.objects.slice(0, keep);

        this.resetCounts(total, filteredCount);
        this.fetchingData = false;
        this.errorState = error;
        this.resetRetryCount();
        this.cancelRetry();

        this.nextRequest = this.pageCursors.get(cursor) ?? new LimitedFilteredRequest({
            filter: this.rowFilter,
            pageFilter: null,
            sort: this.sort,
            limit: this.minimumLimit,
            search: this.searchQuery,
        });
        this.fetchIfNeeded().catch(reportPageFetchFailure);
    }

    private resetCounts(total: boolean, filteredCount: boolean) {
        // A search drops the first page's version. Revalidate its total against
        // changes from other tabs before displaying the new filtered count.
        if (total || (filteredCount && (this.isFirstPageCurrent || this.groupedIds || this.objectFetcher.isOffline))) {
            this.totalCount = null;
        }
        if (total || filteredCount) {
            this.isFirstPageCurrent = undefined;
            this.isFirstSelectionCurrent = undefined;
        }
        if (filteredCount) {
            this.totalFilteredCount = null;
        }
        if (this.collapsed) {
            this.collapsed.count = null;
            this.collapsed.fetchingCount = false;
        }

        if (this.totalCount !== null && !this.filter && !this.searchQuery) {
            this.totalFilteredCount = this.totalCount;
        }

        this.fetchingCount = false;
        this.fetchingFilteredCount = false;
    }

    setSearchQuery(query: string) {
        // The backend searches on the exact text, so spaces typed around it would find fewer results
        query = query.trim();
        if (query === this.searchQuery) {
            return;
        }

        if (this.searchQuery || query) {
            // force debounce for search queries
            this.delayFetchUntil = new Date(new Date().getTime() + 500);
        } else {
            // Shorter debounce
            this.delayFetchUntil = new Date(new Date().getTime() + 100);
        }

        this.searchQuery = query;
        this.reset(false, true);
    }

    setFilter(filter: StamhoofdFilter | null) {
        if (isEqualFilter(filter, this.baseFilter)) {
            return;
        }

        // Debounce when editing filters
        this.delayFetchUntil = new Date(new Date().getTime() + 200);

        this.baseFilter = filter;
        this.reset(false, true);
    }

    /** Pass the complete exclusion, including $not. A single toggle leaves all rows before the group unchanged. */
    setCollapsedFilter(filter: StamhoofdFilter | null, group: GroupStart | null = null) {
        if (isEmptyFilter(filter)) {
            filter = null;
        }
        if (isEqualFilter(filter, this.collapsed?.filter ?? null)) {
            return;
        }

        this.collapsed = filter === null ? null : { filter, count: null, fetchingCount: false };
        // The visible count can reach zero while the first page is still loading.
        // Without its version we cannot reuse counts or exclusions across a toggle.
        // Restarting also cancels a pending sync refresh that would clear waiting headings.
        if ((this.fetchingData && !this.isFirstPageCurrent) || this.objectFetcher.isGroupRefreshPending?.(this.loadSignal)) {
            this.reset(true, true);
            return;
        }
        // A visible count or heading can finish after the replacement page.
        this.retainedSelection = this.selectionVersionCheck;
        this.restart(false, false, group);
    }

    setSort(rowSort: SortList, grouping: TableGrouping<O> | null = null) {
        const sort = getTableSort(rowSort, grouping);
        const group = grouping?.column.group;
        this.groupFilterForRow = group && sort !== rowSort ? row => group.getFilter(group.getKey(row)) : undefined;
        if (JSON.stringify(this.sort) == JSON.stringify(sort)) {
            return;
        }
        console.log('setSort', this.sort);

        // Debounce when editing sort
        this.delayFetchUntil = new Date(new Date().getTime() + 100);

        // A retained zero skips the first page. Unversioned pages cannot validate a retained count.
        const grouped = sort !== rowSort;
        const recount = (this.totalFilteredCount === 0 && this.objectFetcher.isOffline)
            || ((this.totalFilteredCount === 0 || !this.isFirstPageCurrent) && (grouped || this.groupedIds !== null));
        this.groupedIds = grouped ? new Set() : null;
        this.sort = sort;
        this.reset(recount, recount);
    }

    setVisible(startIndex: number, endIndex: number) {
        if (this.currentStartIndex === startIndex && this.currentEndIndex === endIndex) {
            return;
        }
        console.log('Set visible', startIndex, endIndex);

        // Load more if needed
        this.currentStartIndex = startIndex;
        this.currentEndIndex = endIndex;
        if (!this.retryTimer) {
            this.fetchIfNeeded().catch(reportPageFetchFailure);
        }
    }

    private recoverGroupedPages(heading?: StamhoofdFilter) {
        // A multi-page sync can invalidate both rows and totals more than once.
        // Its final refresh already replaces this snapshot.
        if (this.objectFetcher.isGroupRefreshPending?.(this.loadSignal)) {
            return;
        }
        // A valid empty page doesn't confirm the stale heading. Another heading can fail first.
        if (this.recoveringGroupedPages || (heading && this.recoveringHeading)) {
            this.abortRunningFetches();
            if (heading) {
                this.groupCountGeneration++;
            }
            this.fetchingCount = false;
            this.fetchingFilteredCount = false;
            if (this.collapsed) {
                this.collapsed.fetchingCount = false;
            }
            this.fetchingData = false;
            this.scheduleRetry(new SimpleError({
                code: 'inconsistent_grouped_pages',
                message: 'Inconsistent grouped pages after refresh',
                human: $t('Niet alle rijen konden worden geladen. Probeer opnieuw.'),
            }));
            return;
        }
        const filter = this.groupFilterForRow;
        const wasVisible = !!heading && !!filter && this.objects.some(row => isEqualFilter(filter(row), heading));
        this.reset(true, true);
        this.recoveringGroupedPages = true;
        this.recoveringHeading = heading ? { filter: heading, wasVisible } : undefined;
    }

    private finishGroupedRecovery() {
        const count = this.visibleCount;
        if (!this.recoveringGroupedPages || count === null || this.fetchingCount || this.fetchingFilteredCount || this.collapsed?.fetchingCount) {
            return;
        }
        // A valid first page alone doesn't prove the failed window has been restored.
        // Only grouped pages probe the cursor at the count boundary.
        const end = Math.min(count, this.currentEndIndex + 1 + this.fetchMargin);
        const needsProbe = this.groupedIds && this.objects.length >= count;
        if (!this.nextRequest || (!needsProbe && this.objects.length >= end)) {
            this.recoveringGroupedPages = false;
            const heading = this.recoveringHeading;
            const filter = this.groupFilterForRow;
            // Only a previously expanded group can be ruled out by a complete set of visible rows.
            if (heading && filter && this.objects.length === count && (heading.wasVisible || count === this.totalFilteredCount)
                && !this.objects.some(row => isEqualFilter(filter(row), heading.filter))) {
                this.recoveringHeading = undefined;
            }
        }
    }

    private hasInconsistentRowCount(count: number) {
        return this.objects.length > count || (!this.nextRequest && this.objects.length < count);
    }

    private reconcileGroupedCounts() {
        const count = this.totalFilteredCount;
        if (count === null || this.fetchingFilteredCount) {
            return;
        }
        // A sync between the count and the page read can add or remove rows.
        const inconsistentRows = !this.collapsed && this.hasInconsistentRowCount(count);
        if (this.groupedIds && ((this.totalCount !== null && count > this.totalCount) || inconsistentRows)) {
            this.recoverGroupedPages();
            return;
        }
        this.finishGroupedRecovery();
    }

    async fetchIfNeeded() {
        if (this.fetchingData) {
            console.warn('Already fetching data');
            return;
        }

        if (this.errorState) {
            console.info('Skipped fetching due to error state');
            return;
        }

        if (this.currentEndIndex < 0) {
            console.info('Skipped fetching: no visible index defined');
            return;
        }

        if (this.delayFetchUntil) {
            if (new Date() < this.delayFetchUntil) {
                console.info('Delayed fetching');
                if (!this.retryTimer) {
                    this.retryTimer = setTimeout(() => {
                        console.info('Run delayed fetching');
                        this.fetchIfNeeded().catch(reportPageFetchFailure);
                    }, this.delayFetchUntil.getTime() - Date.now() + 5);
                }
                return;
            }
        }

        if (!this.nextRequest) {
            console.warn('No next request');
            return;
        }

        console.info('Started fetching');
        this.cancelRetry();

        // A new search can show cached rows and counts while reconnecting.
        // A retry or an unversioned group without a search must wait for the same sync.
        const offlineRetry = this.objectFetcher.isOffline && !this.objects.length
            && (this.retryCount > 0 || (this.groupedIds && !this.searchQuery && !this.isFirstPageCurrent));
        if (offlineRetry) {
            this.abortRunningFetches();
            this.groupCountGeneration++;
            if (this.retryCount > 0) {
                this.recoveringGroupedPages = false;
            }
            this.resetCounts(true, true);
        }

        this.fetchingData = true;
        const currentClearIndex = this._clearIndex;
        const signal = this._abortController.signal;
        const hasFilter = !!this.baseFilter || !!this.searchQuery;
        let pagePending = false;
        let countFailed = false;
        const validateCount = !!this.groupedIds || offlineRetry;
        const allowCachedRead = this.objectFetcher.isOffline && !offlineRetry && this.totalCount !== 0
            && (!this.groupedIds || !!this.searchQuery);
        const recoverCount = () => {
            // A failed page has its own retry. Only restart for the count if the page succeeds.
            if (!signal.aborted && !this.errorState && !this.retryTimer) {
                if (pagePending) {
                    countFailed = true;
                } else if (validateCount || this.isFirstPageCurrent) {
                    this.recoverGroupedPages();
                }
            }
        };
        const fetchCount = async (request: CountFilteredRequest) => {
            const count = await this.objectFetcher.fetchCount(request, { signal, allowCachedRead, uncollapsedQuery: this.uncollapsedQuery });
            // The first page may already be visible when a slower count reads a newer snapshot.
            if (!signal.aborted && this.isFirstPageCurrent && !await this.validateRetainedPage(this.isFirstPageCurrent, signal)) {
                recoverCount();
                return null;
            }
            return count;
        };
        const onCountError = (e: unknown, count: 'total' | 'filtered' | 'visible') => {
            if (!signal.aborted) {
                if (count === 'total') {
                    this.fetchingCount = false;
                }
                if (count === 'filtered' || (count === 'total' && !hasFilter)) {
                    this.fetchingFilteredCount = false;
                }
                if (count === 'visible' && this.collapsed) {
                    this.collapsed.fetchingCount = false;
                }
                reportBrowserException('browser.table.count', e);
                console.error(e);
                recoverCount();
            }
        };

        try {
            const isCurrent = this.isFirstPageCurrent;
            if (isCurrent && (this.pendingGroup || !this.objects.length)) {
                const current = await this.validateRetainedPage(isCurrent, signal);
                if (signal.aborted) {
                    return;
                }
                if (!current) {
                    this.reset(true, true);
                    return;
                }
            }

            if ((!this.fetchingCount && this.totalCount === null) || (!hasFilter && !this.fetchingFilteredCount && this.totalFilteredCount === null)) {
                this.fetchingCount = true;

                if (!hasFilter) {
                    this.fetchingFilteredCount = true;
                }

                // Fetch count in parallel
                fetchCount(new CountFilteredRequest({
                    filter: this.objectFetcher.requiredFilter,
                })).then((c) => {
                    if (signal.aborted || c === null) {
                        return;
                    }
                    this.totalCount = c;
                    this.fetchingCount = false;

                    if (!hasFilter) {
                        this.totalFilteredCount = c;
                        this.fetchingFilteredCount = false;
                    }
                    this.reconcileGroupedCounts();
                    if (!this.retryTimer) {
                        this.fetchIfNeeded().catch(reportPageFetchFailure);
                    }
                }).catch(e => onCountError(e, 'total'));
            }

            if (!this.fetchingFilteredCount && this.totalFilteredCount === null && hasFilter) {
                this.fetchingFilteredCount = true;

                // Fetch count in parallel
                fetchCount(new CountFilteredRequest({ filter: this.filter, search: this.searchQuery })).then((c) => {
                    if (signal.aborted || c === null) {
                        return;
                    }
                    this.totalFilteredCount = c;
                    this.fetchingFilteredCount = false;
                    this.reconcileGroupedCounts();
                    if (this.groupedIds && !this.retryTimer) {
                        this.fetchIfNeeded().catch(reportPageFetchFailure);
                    }
                }).catch(e => onCountError(e, 'filtered'));
            }

            const collapsed = this.collapsed;
            if (collapsed && !collapsed.fetchingCount && collapsed.count === null) {
                collapsed.fetchingCount = true;
                fetchCount(new CountFilteredRequest({ filter: this.rowFilter, search: this.searchQuery })).then((c) => {
                    if (signal.aborted || c === null) {
                        return;
                    }
                    collapsed.fetchingCount = false;
                    if (!this.groupedIds) {
                        collapsed.count ??= c;
                        return;
                    }
                    collapsed.count = c;
                    if (this.hasInconsistentRowCount(c)) {
                        this.recoverGroupedPages();
                    } else {
                        this.finishGroupedRecovery();
                        if (!this.retryTimer) {
                            this.fetchIfNeeded().catch(reportPageFetchFailure);
                        }
                    }
                }).catch(e => onCountError(e, 'visible'));
            }

            const fetchUntil = Math.min(this.visibleCount ?? Infinity, this.currentEndIndex + 1 + this.fetchMargin);
            // A full page can end at a stale count while its cursor still has another matching order.
            const verifyEnd = !!this.groupedIds && this.objects.length > 0 && this.objects.length === this.visibleCount;
            if (fetchUntil > this.objects.length || verifyEnd) {
                console.log('has ', this.objects.length, 'objects', 'fetch until', fetchUntil);

                // Fetch next page
                const limit = verifyEnd ? 1 : Math.max(this.minimumLimit, Math.min(this.limit, fetchUntil - this.objects.length));

                // Override limit
                this.nextRequest.limit = limit;

                // Override filter
                // Because the filter could have been changed by the object fetcher, and we don't want to reapply any custom filters
                // on the already custom filter that we got from the server
                this.nextRequest.filter = this.skipPrefix ? mergeFilters([this.rowFilter, this.skipPrefix]) : this.rowFilter;
                if (collapsed) {
                    this.nextRequest.search = this.searchQuery;
                }

                // Same for sorting
                this.nextRequest.sort = this.objectFetcher.extendSort ? this.objectFetcher.extendSort([...this.sort]) : this.sort;

                pagePending = true;
                const data = await this.objectFetcher.fetch(this.nextRequest, {
                    signal,
                    isFirstPageCurrent: this.isFirstPageCurrent,
                    allowCachedRead,
                    uncollapsedQuery: this.uncollapsedQuery,
                });
                // A swap before the cursor can leave both the count and the next page unchanged.
                // All pages must still match the version from the first candidate lookup.
                const validate = isCurrent ?? data.isCurrent;
                const stillCurrent = !validate || (!signal.aborted && await this.validateRetainedPage(validate, signal));
                if (currentClearIndex !== this._clearIndex) {
                    // Discard old requests
                    console.warn('Discarded fetch result');
                    return;
                }
                pagePending = false;
                if (!stillCurrent || (countFailed && (validateCount || validate))) {
                    this.recoverGroupedPages();
                    return;
                }
                if (data.isPageCurrent && !data.isPageCurrent()) {
                    // The cursor still points at this page. Keep the previously published rows.
                    this.fetchingData = false;
                    this.fetchIfNeeded().catch(reportPageFetchFailure);
                    return;
                }

                this.resetRetryCount();
                if (!this.objects.length) {
                    this.isFirstPageCurrent = data.isCurrent;
                    this.isFirstSelectionCurrent = data.isSelectionCurrent;
                }

                const groupedIds = this.groupedIds;
                if (groupedIds) {
                    // A sync can move an order across the cursor in either direction, leaving a duplicate or a gap.
                    const ids = new Set(data.results.map(o => o.id));
                    const overlaps = ids.size !== data.results.length || data.results.some(o => groupedIds.has(o.id));
                    const expected = this.visibleCount;
                    const loaded = this.objects.length + data.results.length;
                    const endsEarly = !data.next && expected !== null && loaded < expected;
                    if (overlaps || endsEarly || (expected !== null && loaded > expected)) {
                        this.recoverGroupedPages();
                        return;
                    }
                    for (const id of ids) {
                        groupedIds.add(id);
                    }
                }

                const objects = data.results.map((o) => {
                    const cachedReference = this._objectReferenceCache.get(o.id);
                    if (cachedReference && isUpdatableObject(cachedReference) && Object.getPrototypeOf(cachedReference) === Object.getPrototypeOf(o)) {
                        cachedReference.updateFrom(o as typeof cachedReference);
                        return cachedReference;
                    } else if (cachedReference && cachedReference instanceof AutoEncoder && o instanceof AutoEncoder) {
                        cachedReference.deepSet(o);
                        return cachedReference;
                    }
                    return o;
                });
                this.nextRequest = verifyEnd ? null : data.next ?? null;
                this.skipPrefix = null;
                this.pendingGroup = null;
                if (this.nextRequest && objects.length > 0 && this.sort.length > 1) {
                    this.pageCursors.set(this.objects.length + objects.length, this.nextRequest);
                }

                if (!this.groupedIds && STAMHOOFD.environment === 'development') {
                    for (const o of this.objects) {
                        for (const oo of objects) {
                            if (oo.id === o.id) {
                                console.warn('Duplicate objects found. Fetched ' + oo.id);
                                break;
                            }
                        }
                    }
                }
                this.objects.push(...objects);
                this.finishGroupedRecovery();

                if (collapsed) {
                    if (!this.nextRequest || objects.length === 0) {
                        collapsed.count = this.objects.length;
                    }
                } else if (objects.length < limit && (this.totalFilteredCount === null || this.objects.length < this.totalFilteredCount)) {
                    console.warn('Unexpected end of data');
                    this.totalFilteredCount = this.objects.length;
                    console.info('Stopped fetching');
                    this.fetchingData = false;

                    if (!hasFilter) {
                        this.totalCount = this.objects.length;
                    }
                    return;
                }

                console.info('Stopped fetching');
                this.fetchingData = false;
                this.fetchIfNeeded().catch(reportPageFetchFailure);
            } else {
                console.info('Stopped fetching');
                this.fetchingData = false;
                console.log('No fetch required.', this.objects.length, '/', this.visibleCount);
            }
        } catch (e) {
            // A late count can outlive the timeout and the successful page retry.
            pagePending = false;
            if (signal.aborted) {
                return;
            }
            if (currentClearIndex === this._clearIndex) {
                console.error('Stopped fetching due to error');
                console.error(e);
                this.fetchingData = false;
                this.scheduleRetry(e as Error);
            }
            throw e;
        }
    }
}
