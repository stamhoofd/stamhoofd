import { reportBrowserException } from '#errors/reportCaughtException';
import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import type { SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { CountFilteredRequest, LimitedFilteredRequest, isEmptyFilter, isEqualFilter, mergeFilters } from '@stamhoofd/structures';
import { onBeforeUnmount, reactive } from 'vue';
import type { TableGrouping } from '#tables/hooks/useTableViewPreferences';
import type { ObjectFetcher } from './ObjectFetcher';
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

export class TableObjectFetcher<O extends { id: string }> {
    objectFetcher: ObjectFetcher<O>;

    /**
     * When the table reloads, try to reuse these references if possible
     */
    _objectReferenceCache: Map<string, O & AutoEncoder> = new Map();
    objects: O[] = [];
    private isFirstPageCurrent?: () => Promise<boolean>;
    private groupedIds: Set<string> | null = null;
    private recoveringGroupedPages = false;
    baseFilter: StamhoofdFilter | null = null;
    searchQuery = '';

    currentStartIndex = 0;
    currentEndIndex = -1;
    fetchMargin = 0;

    totalCount: number | null = null;
    totalFilteredCount: number | null = null;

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

    nextRequest: LimitedFilteredRequest | null = null;

    constructor({ objectFetcher, maxLimit }: { objectFetcher: ObjectFetcher<O>; maxLimit?: number }) {
        this.objectFetcher = objectFetcher;
        this.maxLimit = maxLimit ?? this.maxLimit;
    }

    get filter() {
        return mergeFilters([this.baseFilter, this.objectFetcher.requiredFilter ?? null]);
    }

    /** Count the whole group, even when its rows are hidden in the list. */
    async fetchGroupCount(groupFilter: StamhoofdFilter, signal: AbortSignal) {
        const validate = this.isFirstPageCurrent;
        const count = await this.objectFetcher.fetchCount(new CountFilteredRequest({
            filter: mergeFilters([this.filter, groupFilter]),
            search: this.searchQuery,
        }), { signal, allowCachedRead: this.objectFetcher.isOffline && !!this.searchQuery });
        // A newly visible heading can read a newer snapshot even after the last page.
        if (validate && !signal.aborted) {
            const current = await validate();
            if (!current && !signal.aborted && this.isFirstPageCurrent === validate && !this.objectFetcher.isGroupRefreshPending?.(this.loadSignal)) {
                this.reset(true, true);
            }
        }
        return count;
    }

    destroy() {
        this.cancelRetry();
        this.abortRunningFetches();
        Request.cancelAll(this.objectFetcher);
        if (this.objectFetcher.destroy) {
            this.objectFetcher.destroy();
        }
        this._objectReferenceCache.clear();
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

    reset(total = false, filteredCount = false, error: Error | null = null) {
        console.info('Reset');
        this.groupedIds?.clear();
        this.recoveringGroupedPages = false;

        this.abortRunningFetches();

        if (error) {
            this.selectionReset++;
            this._objectReferenceCache.clear();
        } else {
            for (const o of this.objects) {
                if (o instanceof AutoEncoder && !this._objectReferenceCache.has(o.id)) {
                    this._objectReferenceCache.set(o.id, o);
                }
            }
        }

        this.objects = [];

        this.resetCounts(total, filteredCount);
        this.fetchingData = false;
        this.errorState = error;
        this.resetRetryCount();
        this.cancelRetry();

        this.nextRequest = new LimitedFilteredRequest({
            filter: this.filter,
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
        }
        if (filteredCount) {
            this.totalFilteredCount = null;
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

    setSort(rowSort: SortList, grouping: TableGrouping<O> | null = null) {
        const sort = getTableSort(rowSort, grouping);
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

    private recoverGroupedPages() {
        // A multi-page sync can invalidate both rows and totals more than once.
        // Its final refresh already replaces this snapshot.
        if (this.objectFetcher.isGroupRefreshPending?.(this.loadSignal)) {
            return;
        }
        if (this.recoveringGroupedPages) {
            this.abortRunningFetches();
            this.fetchingCount = false;
            this.fetchingFilteredCount = false;
            this.fetchingData = false;
            this.scheduleRetry(new SimpleError({
                code: 'inconsistent_grouped_pages',
                message: 'Inconsistent grouped pages after refresh',
                human: $t('Niet alle rijen konden worden geladen. Probeer opnieuw.'),
            }));
            return;
        }
        this.reset(true, true);
        this.recoveringGroupedPages = true;
    }

    private finishGroupedRecovery() {
        if (!this.recoveringGroupedPages || this.fetchingCount || this.fetchingFilteredCount || this.totalFilteredCount === null) {
            return;
        }
        // A valid first page alone doesn't prove the failed window has been restored.
        // Only grouped pages probe the cursor at the count boundary.
        const end = Math.min(this.totalFilteredCount, this.currentEndIndex + 1 + this.fetchMargin);
        const needsProbe = this.groupedIds && this.objects.length >= this.totalFilteredCount;
        if (!this.nextRequest || (!needsProbe && this.objects.length >= end)) {
            this.recoveringGroupedPages = false;
        }
    }

    private reconcileGroupedCounts() {
        const count = this.totalFilteredCount;
        if (count === null || this.fetchingFilteredCount) {
            return;
        }
        // A sync between the count and the page read can add or remove rows.
        if (this.groupedIds && ((this.totalCount !== null && count > this.totalCount) || this.objects.length > count || (!this.nextRequest && this.objects.length < count))) {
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

        // A reconnect can change which orders match. Read both counts and the first page
        // after the same sync, even if the cached filtered count was zero.
        const offlineRetry = this.objectFetcher.isOffline && this.retryCount > 0 && !this.objects.length;
        if (offlineRetry) {
            this.abortRunningFetches();
            this.recoveringGroupedPages = false;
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
            const count = await this.objectFetcher.fetchCount(request, { signal, allowCachedRead });
            // The first page may already be visible when a slower count reads a newer snapshot.
            if (!signal.aborted && this.isFirstPageCurrent && !await this.isFirstPageCurrent()) {
                recoverCount();
                return null;
            }
            return count;
        };
        const onCountError = (e: unknown, count: 'total' | 'filtered') => {
            if (!signal.aborted) {
                if (count === 'total') {
                    this.fetchingCount = false;
                }
                if (count === 'filtered' || !hasFilter) {
                    this.fetchingFilteredCount = false;
                }
                reportBrowserException('browser.table.count', e);
                console.error(e);
                recoverCount();
            }
        };

        try {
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

            const fetchUntil = this.totalFilteredCount !== null ? Math.min(this.totalFilteredCount, this.currentEndIndex + 1 + this.fetchMargin) : (this.currentEndIndex + 1 + this.fetchMargin); // +1 is required to convert index to total items
            // A full page can end at a stale count while its cursor still has another matching order.
            const verifyEnd = !!this.groupedIds && this.objects.length > 0 && this.objects.length === this.totalFilteredCount;
            if (fetchUntil > this.objects.length || verifyEnd) {
                console.log('has ', this.objects.length, 'objects', 'fetch until', fetchUntil);

                // Fetch next page
                const limit = verifyEnd ? 1 : Math.max(this.minimumLimit, Math.min(this.limit, fetchUntil - this.objects.length));

                // Override limit
                this.nextRequest.limit = limit;

                // Override filter
                // Because the filter could have been changed by the object fetcher, and we don't want to reapply any custom filters
                // on the already custom filter that we got from the server
                this.nextRequest.filter = this.filter;

                // Same for sorting
                this.nextRequest.sort = this.objectFetcher.extendSort ? this.objectFetcher.extendSort([...this.sort]) : this.sort;

                pagePending = true;
                const data = await this.objectFetcher.fetch(this.nextRequest, { signal, allowCachedRead, isFirstPageCurrent: this.isFirstPageCurrent });
                // A swap before the cursor can leave both the count and the next page unchanged.
                // All pages must still match the version from the first candidate lookup.
                const validate = this.isFirstPageCurrent ?? data.isCurrent;
                const stillCurrent = !validate || (!signal.aborted && await validate());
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
                if (!this.objects.length) {
                    this.isFirstPageCurrent = data.isCurrent;
                }
                this.resetRetryCount();

                const groupedIds = this.groupedIds;
                if (groupedIds) {
                    // A sync can move an order across the cursor in either direction, leaving a duplicate or a gap.
                    const ids = new Set(data.results.map(o => o.id));
                    const overlaps = ids.size !== data.results.length || data.results.some(o => groupedIds.has(o.id));
                    const expected = this.totalFilteredCount;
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

                if (objects.length < limit && (this.totalFilteredCount === null || this.objects.length < this.totalFilteredCount)) {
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
                console.log('No fetch required.', this.objects.length, '/', this.totalFilteredCount);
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
