import { reportBrowserException } from '#errors/reportCaughtException';
import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import type { SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { CountFilteredRequest, LimitedFilteredRequest, SortItemDirection, isEmptyFilter, isEqualFilter, mergeFilters } from '@stamhoofd/structures';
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

/** Longer than a normal page takes, so fast toggles never show loading rows. */
const slowToggleDelay = 500;

type RowGroups<O> = {
    getKey: (row: O) => unknown;
    getFilter: (key: unknown) => StamhoofdFilter;
    /** In the direction of the list. */
    compare: (a: unknown, b: unknown) => number;
};

type OpeningGroup = {
    readonly key: unknown;
    readonly filter: StamhoofdFilter;
    readonly request: LimitedFilteredRequest;
};

type ShownRows<O> = {
    readonly objects: O[];
    readonly totalCount: number | null;
    readonly totalFilteredCount: number | null;
    readonly visibleCount: number | null;
    readonly opening: readonly { readonly key: unknown }[];
    readonly slowGroups: readonly { readonly key: unknown }[];
    readonly lastLoadedGroup: { readonly key: unknown } | null;
};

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
    private groups?: RowGroups<O>;
    baseFilter: StamhoofdFilter | null = null;
    searchQuery = '';

    currentStartIndex = 0;
    currentEndIndex = -1;
    fetchMargin = 0;

    totalCount: number | null = null;
    totalFilteredCount: number | null = null;
    private collapsedFilter: StamhoofdFilter | null = null;
    /** The number of rows without the groups that have no rows in the list. */
    private collapsed: { count: number | null; needsCount: boolean; fetchingCount: boolean } | null = null;
    /** Opened groups. The list does not change until their first rows are loaded. */
    opening: readonly OpeningGroup[] = [];
    /** Collapsed groups with rows that stay in the list until the rows that take their place are loaded. */
    private closing: readonly unknown[] = [];
    /** Opened groups that show loading rows, because their rows take a while. */
    slowGroups: readonly OpeningGroup[] = [];
    /** Opened groups with all their rows in the list, that nextRequest did not reach yet. */
    private loadedAhead: readonly OpeningGroup[] = [];
    private slowToggleTimer: ReturnType<typeof setTimeout> | null = null;
    /** The group of the last row before nextRequest, also when that row is hidden again. */
    lastLoadedGroup: { readonly key: unknown } | null = null;
    /** The rows and counts from before a reload of the same list, until the new ones can take their place. */
    private retained: ShownRows<O> & { readonly closing: readonly unknown[] } | null = null;
    private loadedRequiredFilter: StamhoofdFilter | null = null;
    /** Rows without a count can also take the place of the previous ones. */
    private hasFailedCount = false;
    /** How many rows fit in the viewport of the list. */
    viewportRows = 0;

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
    /** The rows that the last deletion removed from the list. */
    deletedRows: readonly O[] = [];

    // todo: add rate limits if scrolling too fast
    _clearIndex = 0;
    // Collapsing a group cancels row requests but leaves every group's membership unchanged.
    groupCountGeneration = 0;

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
    private hasLoadedFirstPage = false;
    private isFirstPageCurrent?: () => Promise<boolean>;
    /** A toggle keeps the loaded rows, so check first whether they are still current. */
    private needsVersionCheck = false;

    constructor({ objectFetcher, maxLimit }: { objectFetcher: ObjectFetcher<O>; maxLimit?: number }) {
        this.objectFetcher = objectFetcher;
        this.maxLimit = maxLimit ?? this.maxLimit;
    }

    get filter() {
        return mergeFilters([this.baseFilter, this.objectFetcher.requiredFilter ?? null]);
    }

    /** Count the whole group, even when its rows are hidden in the list. */
    async fetchGroupCount(groupFilter: StamhoofdFilter, signal: AbortSignal) {
        const generation = this.groupCountGeneration;
        const count = await this.objectFetcher.fetchCount(new CountFilteredRequest({
            filter: mergeFilters([this.filter, groupFilter]),
            search: this.searchQuery,
        }), { signal, allowCachedRead: this.objectFetcher.isOffline && !!this.searchQuery, groupFilter, versionSignal: this.loadSignal, uncollapsedQuery: this.uncollapsedQuery });
        // A toggle at row zero replaces the page but keeps this generation's headings.
        let validate = this.isFirstPageCurrent;
        while (validate && !signal.aborted && generation === this.groupCountGeneration) {
            await this.checkPageVersion(validate, signal, groupFilter);
            if (validate === this.isFirstPageCurrent) {
                break;
            }
            validate = this.isFirstPageCurrent;
        }
        return count;
    }

    /** A heading only schedules a recovery while the page it was counted for is still displayed. */
    private async checkPageVersion(validate: () => Promise<boolean>, signal: AbortSignal, heading: StamhoofdFilter) {
        const current = await validate();
        if (signal.aborted || this.isFirstPageCurrent !== validate) {
            return;
        }
        if (!current && !this.errorState && !this.retryTimer) {
            this.recoverGroupedPages(heading);
        } else if (current && this.recoveringHeading && isEqualFilter(heading, this.recoveringHeading.filter)) {
            this.recoveringHeading = undefined;
        }
    }

    private get uncollapsedQuery() {
        return this.hiddenFilter ? new CountFilteredRequest({ filter: this.filter, search: this.searchQuery }) : undefined;
    }

    /** Excludes the groups without rows in the list: the collapsed groups and the opened groups that still load. */
    private get hiddenFilter() {
        if (!this.opening.length) {
            return this.collapsedFilter;
        }
        return mergeFilters([this.collapsedFilter, ...this.opening.map(({ filter }) => ({ $not: filter }))]);
    }

    private get rowFilter() {
        return this.hiddenFilter ? mergeFilters([this.filter, this.hiddenFilter]) : this.filter;
    }

    /** Whether rows of a toggled group are still loading. */
    get isToggling() {
        return this.opening.length > 0 || this.closing.length > 0;
    }

    get visibleCount(): number | null {
        return this.collapsed ? this.collapsed.count : this.totalFilteredCount;
    }

    /**
     * What the user sees. During a reload of the same list these are still the previous rows and counts, while the
     * other properties of this class already describe the new ones that are loading.
     */
    get shown(): ShownRows<O> {
        return this.retained ?? this;
    }

    /** Whether the previous rows are shown while the same list loads again. */
    get isReloading() {
        return this.retained !== null;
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
        this.stopToggling();
        this.isFirstPageCurrent = undefined;
        this.retained = null;
        this.deletedRows = [];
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
            // Do not retry but display the message and ask a manual retry.
            // The previous rows can be outdated or no longer allowed, so nobody should act on them.
            this.replaceRetainedRows();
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

    /**
     * Load the same list again. The current rows stay visible until the new ones are loaded, also while the network
     * is unavailable. Any other error hides them.
     * With hidden rows a short page cannot correct a stale total after a refresh.
     */
    reset(total = this.collapsedFilter !== null, filteredCount = this.collapsedFilter !== null, error: Error | null = null) {
        this.recoveringHeading = undefined;
        this.restart(total, filteredCount, { error, keepRows: true });
        this.groupCountGeneration++;
    }

    /** Load the same list again after a deletion. The deleted rows don't wait for the new ones to disappear. */
    reloadAfterDelete(deleted: readonly { id: string }[], getId: (row: O) => string = row => row.id) {
        this.reset(true, true);
        this.hideDeletedRows(deleted, getId);
    }

    /** For a deletion that already started a reload: the rows that are loading don't contain the deleted ones. */
    hideDeletedRows(deleted: readonly { id: string }[], getId: (row: O) => string = row => row.id) {
        const { retained } = this;
        if (!retained) {
            return;
        }
        const ids = new Set(deleted.map(({ id }) => id));
        const deletedRows = retained.objects.filter(row => ids.has(getId(row)));
        if (!deletedRows.length) {
            return;
        }
        // Deleted rows that are not loaded are only subtracted by the reload: they might not match the filter
        const subtract = (count: number | null) => count === null ? null : Math.max(0, count - deletedRows.length);
        this.retained = {
            ...retained,
            objects: retained.objects.filter(row => !ids.has(getId(row))),
            totalCount: subtract(retained.totalCount),
            totalFilteredCount: subtract(retained.totalFilteredCount),
            visibleCount: subtract(retained.visibleCount),
        };
        this.deletedRows = deletedRows;
    }

    /** Load a list with a different filter, search or sort. The current rows don't match it, so they disappear. */
    private resetQuery(total: boolean, filteredCount: boolean) {
        this.recoveringHeading = undefined;
        this.restart(total, filteredCount);
        this.groupCountGeneration++;
    }

    private restart(total: boolean, filteredCount: boolean, { error = null, keepRows = false }: { error?: Error | null; keepRows?: boolean } = {}) {
        console.info('Reset');
        const requiredFilter = this.objectFetcher.requiredFilter ?? null;
        if (error || this.errorState || !keepRows || !isEqualFilter(requiredFilter, this.loadedRequiredFilter)) {
            this.retained = null;
        } else {
            this.retainRows();
        }
        this.loadedRequiredFilter = requiredFilter;
        const isWaitingForToggle = this.slowToggleTimer !== null && this.retained !== null;
        this.recoveringGroupedPages = false;

        this.abortRunningFetches();

        this.groupedIds?.clear();
        this.stopToggling();
        this.collapsed = this.collapsedFilter ? { count: null, needsCount: true, fetchingCount: false } : null;
        this.hasLoadedFirstPage = false;
        this.needsVersionCheck = false;
        this.lastLoadedGroup = null;
        this.loadedAhead = [];

        if (error) {
            this.selectionReset++;
            this._objectReferenceCache.clear();
        } else {
            this.cacheReferences(this.objects);
        }

        this.objects = [];

        this.resetCounts(total, filteredCount);
        this.fetchingData = false;
        this.errorState = error;
        this.resetRetryCount();
        this.cancelRetry();

        this.nextRequest = this.createFirstRequest(this.rowFilter);
        if (isWaitingForToggle) {
            this.startSlowToggle();
        }
        this.fetchIfNeeded().catch(reportPageFetchFailure);
    }

    private retainRows() {
        if (this.retained || (!this.hasLoadedFirstPage && this.visibleCount !== 0)) {
            return;
        }
        const { objects, totalCount, totalFilteredCount, visibleCount, opening, closing, slowGroups, lastLoadedGroup } = this;
        this.retained = { objects, totalCount, totalFilteredCount, visibleCount, opening, closing, slowGroups, lastLoadedGroup };
    }

    private replaceRetainedRows() {
        if (this.retained) {
            this.objects = this.reuseReferences(this.objects);
            this.retained = null;
        }
    }

    /** Replace the previous rows at once, when the new rows cover everything that is visible. */
    private showReloadedRows() {
        if (!this.retained || this.isToggling) {
            return;
        }
        const { visibleCount } = this;
        if (visibleCount === null || this.totalCount === null || this.totalFilteredCount === null) {
            const isCounting = this.fetchingCount || this.fetchingFilteredCount || !!this.collapsed?.fetchingCount;
            const willCount = !!this.nextRequest || !!this.collapsed?.needsCount;
            if (isCounting || (willCount && !this.hasFailedCount)) {
                return;
            }
        }
        const needed = Math.min(visibleCount ?? Infinity, this.currentEndIndex + 1 + this.fetchMargin);
        if (this.nextRequest && this.objects.length < needed) {
            return;
        }
        this.replaceRetainedRows();
        this.finishToggle();
    }

    private createFirstRequest(filter: StamhoofdFilter) {
        return new LimitedFilteredRequest({
            filter,
            pageFilter: null,
            sort: this.sort,
            limit: this.minimumLimit,
            search: this.searchQuery,
        });
    }

    private cacheReferences(objects: O[]) {
        for (const o of objects) {
            if (o instanceof AutoEncoder && !this._objectReferenceCache.has(o.id)) {
                this._objectReferenceCache.set(o.id, o);
            }
        }
    }

    private reuseReferences(objects: O[]) {
        return objects.map((o) => {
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
        if (this.collapsed) {
            this.collapsed.count = null;
            this.collapsed.needsCount = true;
            this.collapsed.fetchingCount = false;
        }

        if (this.totalCount !== null && !this.filter && !this.searchQuery) {
            this.totalFilteredCount = this.totalCount;
        }

        this.fetchingCount = false;
        this.fetchingFilteredCount = false;
        this.hasFailedCount = false;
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
        this.resetQuery(false, true);
    }

    setFilter(filter: StamhoofdFilter | null) {
        if (isEqualFilter(filter, this.baseFilter)) {
            return;
        }

        // Debounce when editing filters
        this.delayFetchUntil = new Date(new Date().getTime() + 200);

        this.baseFilter = filter;
        this.resetQuery(false, true);
    }

    /**
     * Pass the complete exclusion, including $not. Also pass the group if this toggles a single group:
     * then only the rows of that group change and all other loaded rows stay in the list.
     */
    setCollapsedFilter(filter: StamhoofdFilter | null, toggle: { key: unknown; closed: boolean } | null = null) {
        if (isEmptyFilter(filter)) {
            filter = null;
        }
        if (isEqualFilter(filter, this.collapsedFilter)) {
            return;
        }

        this.collapsedFilter = filter;
        // The counts can already be known while the first page is still loading.
        // Without its version we cannot reuse them across a toggle.
        // Restarting also cancels a pending sync refresh that would clear waiting headings.
        if ((this.fetchingData && !this.hasLoadedFirstPage) || this.objectFetcher.isGroupRefreshPending?.(this.loadSignal)) {
            this.reloadAfterToggle(toggle, true);
            return;
        }
        if (!toggle || !this.toggleGroup(toggle.key, toggle.closed)) {
            this.reloadAfterToggle(toggle, false);
        }
    }

    private reloadAfterToggle(toggle: { key: unknown; closed: boolean } | null, recount: boolean) {
        if (!toggle) {
            this.retained = null;
        }
        if (recount) {
            this.recoveringHeading = undefined;
        }
        this.restart(recount, recount, { keepRows: !!toggle });
        if (recount) {
            this.groupCountGeneration++;
        }
        if (toggle) {
            this.toggleRetainedGroup(toggle.key, toggle.closed);
        }
        if (this.retained) {
            this.startSlowToggle();
        }
    }

    /** The retained rows don't change yet, like those of any other toggle. */
    private toggleRetainedGroup(key: unknown, closed: boolean) {
        const { retained, groups } = this;
        if (!retained || !groups) {
            return;
        }
        const opening = retained.opening.filter(group => groups.compare(group.key, key) !== 0);
        const closing = retained.closing.filter(other => groups.compare(other, key) !== 0);
        this.retained = {
            ...retained,
            opening: closed ? opening : [...opening, Object.freeze({ key })],
            closing: closed ? [...closing, key] : closing,
        };
    }

    /** The reload takes a while: hide the rows of collapsed groups, and show loading rows in the opened ones. */
    private showSlowToggleInRetainedRows() {
        const { retained, groups } = this;
        if (!retained || !groups) {
            return;
        }
        const { objects, opening, closing, visibleCount } = retained;
        const rows = objects.filter(row => !closing.some(key => groups.compare(groups.getKey(row), key) === 0));
        const hasRows = (key: unknown) => objects.some(row => groups.compare(groups.getKey(row), key) === 0);
        this.retained = {
            ...retained,
            objects: rows,
            visibleCount: visibleCount === null ? null : visibleCount - (objects.length - rows.length),
            closing: [],
            slowGroups: opening.filter(({ key }) => !hasRows(key)),
        };
    }

    /** Returns false if the loaded rows can't be reused. */
    private toggleGroup(key: unknown, closed: boolean) {
        const { groups } = this;
        if (!groups || !this.hasLoadedFirstPage || this.errorState) {
            return false;
        }

        this.abortRunningFetches();
        this.fetchingData = false;
        this.fetchingCount = false;
        this.fetchingFilteredCount = false;
        if (this.collapsed) {
            this.collapsed.fetchingCount = false;
        }
        this.recoveringGroupedPages = false;
        this.resetRetryCount();
        this.cancelRetry();
        this.needsVersionCheck = true;

        // With all rows loaded, the next page only checks whether that is still the case
        const isInLoadedPart = !this.nextRequest || !this.lastLoadedGroup || this.objects.length === this.visibleCount
            || groups.compare(key, this.lastLoadedGroup.key) <= 0;
        const isSameGroup = (other: unknown) => groups.compare(other, key) === 0;
        if (closed) {
            this.opening = this.opening.filter(group => !isSameGroup(group.key));
            if (this.objects.some(row => isSameGroup(groups.getKey(row)))) {
                this.closing = [...this.closing, key];
            } else if (!isInLoadedPart) {
                this.setVisibleCount(null);
            }
            this.removeClosingRowsIfPossible();
        } else if (this.closing.some(isSameGroup)) {
            // Its rows are still in the list
            this.closing = this.closing.filter(other => !isSameGroup(other));
        } else if (isInLoadedPart) {
            const filter = groups.getFilter(key);
            this.opening = [...this.opening, Object.freeze({
                key,
                filter,
                request: this.createFirstRequest(mergeFilters([this.filter, filter])),
            })];
        } else {
            // The next pages include the group
            this.setVisibleCount(null);
        }

        this.toggleRetainedGroup(key, closed);
        if (this.isToggling || this.retained) {
            this.startSlowToggle();
        } else {
            this.cancelSlowToggle();
        }
        this.fetchIfNeeded().catch(reportPageFetchFailure);
        return true;
    }

    private startSlowToggle() {
        this.cancelSlowToggle();
        this.slowToggleTimer = setTimeout(() => {
            this.slowToggleTimer = null;
            this.removeClosingRows();
            this.slowGroups = this.opening;
            this.showSlowToggleInRetainedRows();
        }, slowToggleDelay);
    }

    private cancelSlowToggle() {
        if (this.slowToggleTimer) {
            clearTimeout(this.slowToggleTimer);
            this.slowToggleTimer = null;
        }
    }

    private finishToggle() {
        if (!this.isToggling && !this.retained) {
            this.stopToggling();
        }
    }

    private stopToggling() {
        this.opening = [];
        this.closing = [];
        this.slowGroups = [];
        this.cancelSlowToggle();
    }

    private getRowsAfterClosing() {
        const { groups, closing, objects } = this;
        return groups && closing.length
            ? objects.filter(row => !closing.some(key => groups.compare(groups.getKey(row), key) === 0))
            : objects;
    }

    /** Wait for the next page if there are not enough other rows to take the place of the collapsed rows. */
    private removeClosingRowsIfPossible() {
        if (!this.nextRequest || this.getRowsAfterClosing().length >= this.currentEndIndex + 1) {
            this.removeClosingRows();
        }
    }

    private removeClosingRows() {
        if (!this.closing.length) {
            return;
        }
        const rows = this.getRowsAfterClosing();
        const count = this.closing.every(key => this.hasAllRows(key)) && this.visibleCount !== null
            ? this.visibleCount - (this.objects.length - rows.length)
            : null;
        this.closing = [];
        this.setRows(rows);
        this.setVisibleCount(count);
    }

    /** Whether nextRequest has no more rows of a loaded group. */
    private hasAllRows(key: unknown) {
        const { groups, lastLoadedGroup } = this;
        return !this.nextRequest || !groups || !lastLoadedGroup || groups.compare(key, lastLoadedGroup.key) < 0
            || this.loadedAhead.some(group => groups.compare(key, group.key) === 0);
    }

    /** Keep the references of the rows that leave the list, for when they come back. */
    private setRows(rows: O[]) {
        const kept = new Set(rows.map(row => row.id));
        const removed = this.objects.filter(row => !kept.has(row.id));
        this.cacheReferences(removed);
        for (const { id } of removed) {
            this.groupedIds?.delete(id);
        }
        this.objects = rows;
    }

    /** Derived from the loaded rows, or null if unknown. Count again in the background, as other changes are not included. */
    private setVisibleCount(count: number | null) {
        this.collapsed = this.hiddenFilter ? { count, needsCount: true, fetchingCount: false } : null;
    }

    /** Add the first page of an opened group between the loaded rows. */
    private insertGroup(group: OpeningGroup, rows: O[], next: LimitedFilteredRequest | null) {
        const groups = this.groups!;
        const count = this.visibleCount;
        const index = this.objects.findIndex(row => groups.compare(groups.getKey(row), group.key) >= 0);
        const start = index < 0 ? this.objects.length : index;
        this.opening = this.opening.filter(other => other !== group);
        if (next) {
            // More rows of this group follow. Continue there, and load the rows after the group again later.
            this.setRows([...this.objects.slice(0, start), ...rows]);
            this.nextRequest = next;
            this.lastLoadedGroup = Object.freeze({ key: group.key });
            this.loadedAhead = [];
            this.opening = this.opening.filter(other => groups.compare(other.key, group.key) < 0);
        } else {
            if (!this.hasAllRows(group.key)) {
                this.loadedAhead = [...this.loadedAhead, group];
            }
            this.setRows([...this.objects.slice(0, start), ...rows, ...this.objects.slice(start)]);
        }
        this.setVisibleCount(next || count === null ? null : count + rows.length);
        this.removeClosingRowsIfPossible();
        this.reconcileGroupedCounts();
    }

    setSort(rowSort: SortList, grouping: TableGrouping<O> | null = null) {
        const sort = getTableSort(rowSort, grouping);
        const group = grouping?.column.group;
        const compare = grouping?.column.compare;
        const direction = grouping?.direction === SortItemDirection.DESC ? -1 : 1;
        this.groups = group && compare && sort !== rowSort
            ? {
                    getKey: row => group.getKey(row),
                    getFilter: key => group.getFilter(key),
                    compare: (a, b) => direction * compare(a, b),
                }
            : undefined;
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
        this.resetQuery(recount, recount);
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
                human: $t('%aIn'),
            }));
            return;
        }
        const { groups } = this;
        const wasVisible = !!heading && !!groups && this.objects.some(row => isEqualFilter(groups.getFilter(groups.getKey(row)), heading));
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
            const { groups } = this;
            // Only a previously expanded group can be ruled out by a complete set of visible rows.
            if (heading && groups && this.objects.length === count && (heading.wasVisible || count === this.totalFilteredCount)
                && !this.objects.some(row => isEqualFilter(groups.getFilter(groups.getKey(row)), heading.filter))) {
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

        if (!this.nextRequest && !this.opening.length && !this.needsVersionCheck && !this.collapsed?.needsCount) {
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
            if (!signal.aborted && this.isFirstPageCurrent && !await this.isFirstPageCurrent()) {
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
                this.hasFailedCount = true;
                recoverCount();
                this.showReloadedRows();
            }
        };

        try {
            const isCurrent = this.isFirstPageCurrent;
            if (isCurrent && (this.needsVersionCheck || !this.objects.length)) {
                const current = await isCurrent();
                if (signal.aborted) {
                    return;
                }
                if (!current) {
                    this.reset(true, true);
                    return;
                }
            }
            this.needsVersionCheck = false;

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
                    this.showReloadedRows();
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
                    this.showReloadedRows();
                    if (this.groupedIds && !this.retryTimer) {
                        this.fetchIfNeeded().catch(reportPageFetchFailure);
                    }
                }).catch(e => onCountError(e, 'filtered'));
            }

            const collapsed = this.collapsed;
            // The rows of a toggled group change this count
            if (collapsed && !this.isToggling && !collapsed.fetchingCount && collapsed.needsCount) {
                collapsed.fetchingCount = true;
                fetchCount(new CountFilteredRequest({ filter: this.rowFilter, search: this.searchQuery })).then((c) => {
                    if (signal.aborted || c === null) {
                        return;
                    }
                    collapsed.fetchingCount = false;
                    collapsed.needsCount = false;
                    if (!this.groupedIds) {
                        collapsed.count ??= c;
                        this.showReloadedRows();
                        return;
                    }
                    collapsed.count = c;
                    if (this.hasInconsistentRowCount(c)) {
                        this.recoverGroupedPages();
                    } else {
                        this.finishGroupedRecovery();
                        this.showReloadedRows();
                        if (!this.retryTimer) {
                            this.fetchIfNeeded().catch(reportPageFetchFailure);
                        }
                    }
                }).catch(e => onCountError(e, 'visible'));
            }

            const opening = this.opening.at(0);
            const isClosing = this.closing.length > 0;
            const loaded = this.getRowsAfterClosing().length;
            const fetchUntil = Math.min((isClosing ? null : this.visibleCount) ?? Infinity, this.currentEndIndex + 1 + this.fetchMargin);
            // A full page can end at a stale count while its cursor still has another matching order.
            const verifyEnd = !isClosing && !!this.groupedIds && loaded > 0 && loaded === this.visibleCount;
            const request = opening?.request ?? (isClosing || fetchUntil > loaded || verifyEnd ? this.nextRequest : null);
            if (request) {
                console.log('has ', loaded, 'objects', 'fetch until', fetchUntil);

                // Fetch next page
                const missing = opening ? this.viewportRows : fetchUntil - loaded;
                const limit = verifyEnd && !opening ? 1 : Math.max(this.minimumLimit, Math.min(this.limit, missing));

                // Override limit
                request.limit = limit;

                // Override filter
                // Because the filter could have been changed by the object fetcher, and we don't want to reapply any custom filters
                // on the already custom filter that we got from the server
                request.filter = opening
                    ? mergeFilters([this.filter, opening.filter])
                    : mergeFilters([this.rowFilter, ...this.loadedAhead.map(({ filter }) => ({ $not: filter }))]);
                if (this.hiddenFilter) {
                    request.search = this.searchQuery;
                }

                // Same for sorting
                request.sort = this.objectFetcher.extendSort ? this.objectFetcher.extendSort([...this.sort]) : this.sort;

                pagePending = true;
                const data = await this.objectFetcher.fetch(request, {
                    signal,
                    isFirstPageCurrent: this.isFirstPageCurrent,
                    allowCachedRead,
                    uncollapsedQuery: this.uncollapsedQuery,
                });
                // A swap before the cursor can leave both the count and the next page unchanged.
                // All pages must still match the version from the first candidate lookup.
                const validate = isCurrent ?? data.isCurrent;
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

                this.resetRetryCount();
                if (opening) {
                    this.isFirstPageCurrent ??= data.isCurrent;
                } else if (!this.objects.length) {
                    this.isFirstPageCurrent = data.isCurrent;
                }
                this.hasLoadedFirstPage = true;

                const groupedIds = this.groupedIds;
                if (groupedIds) {
                    // A sync can move an order across the cursor in either direction, leaving a duplicate or a gap.
                    const ids = new Set(data.results.map(o => o.id));
                    const overlaps = ids.size !== data.results.length || data.results.some(o => groupedIds.has(o.id));
                    const expected = opening || this.closing.length ? null : this.visibleCount;
                    const total = this.objects.length + data.results.length;
                    const endsEarly = !data.next && expected !== null && total < expected;
                    if (overlaps || endsEarly || (expected !== null && total > expected)) {
                        this.recoverGroupedPages();
                        return;
                    }
                    for (const id of ids) {
                        groupedIds.add(id);
                    }
                }

                // The retained rows can share these references, so only update them together
                const objects = this.retained ? data.results : this.reuseReferences(data.results);
                if (opening) {
                    this.insertGroup(opening, objects, data.next ?? null);
                    this.finishToggle();
                    this.showReloadedRows();
                    if (signal.aborted) {
                        return;
                    }
                    this.fetchingData = false;
                    this.fetchIfNeeded().catch(reportPageFetchFailure);
                    return;
                }

                this.removeClosingRows();
                this.nextRequest = verifyEnd ? null : data.next ?? null;
                const last = objects.at(-1);
                if (last && this.groups) {
                    this.lastLoadedGroup = Object.freeze({ key: this.groups.getKey(last) });
                    this.loadedAhead = [];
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
                this.finishToggle();
                this.finishGroupedRecovery();

                if (this.collapsed) {
                    if (!this.nextRequest || objects.length === 0) {
                        this.collapsed.count = this.objects.length;
                        this.collapsed.needsCount = false;
                    }
                } else if (objects.length < limit && (this.totalFilteredCount === null || this.objects.length < this.totalFilteredCount)) {
                    console.warn('Unexpected end of data');
                    this.totalFilteredCount = this.objects.length;
                    console.info('Stopped fetching');
                    this.fetchingData = false;

                    if (!hasFilter) {
                        this.totalCount = this.objects.length;
                    }
                    this.showReloadedRows();
                    return;
                }
                this.showReloadedRows();

                console.info('Stopped fetching');
                this.fetchingData = false;
                this.fetchIfNeeded().catch(reportPageFetchFailure);
            } else {
                console.info('Stopped fetching');
                this.fetchingData = false;
                console.log('No fetch required.', this.objects.length, '/', this.visibleCount);
                this.showReloadedRows();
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
