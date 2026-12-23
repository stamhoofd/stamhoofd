import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { SimpleError } from '@stamhoofd/common-errors';
import type { LimitedFilteredRequest, SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { CountFilteredRequest } from '@stamhoofd/structures';

/**
 * Handle a detached page fetch. The fetcher has already applied its error state
 * or retry policy; ordinary request failures remain local.
 */
export const reportPageFetchFailure = reportCaughtException('browser.table.page_fetch');

/** An inverse action can collect a temporary match even if the original filter matches again at validation time. */
export type SelectionVersionCheck = (collected?: { ids: readonly string[]; excluded: ReadonlyMap<string, unknown> }) => Promise<boolean>;

export interface ObjectFetcher<O> {
    /** Check access again when a menu or action can reuse previously loaded rows. */
    assertActionAccess?(): Promise<void>;
    extendSort?(list: SortList): SortList;
    /** Override the default bulk order when a selection must follow the displayed sort. */
    getBulkSort?(sort: SortList): SortList | undefined;
    /** Comparable value of a sort key before and after refreshing a row. */
    getSortValue?(row: O, key: string): unknown;
    requiredFilter?: StamhoofdFilter | null | undefined;
    /** Keep explicit IDs separate from select-all. Verify them against the local store or the server before acting. */
    preserveExplicitSelection?: 'local' | 'server';
    /** Carry the ID snapshot along when sorting or toggling groups reuses the filtered count. */
    retainSelectionIds?(previous: AbortSignal, next: AbortSignal): void;
    /** Complete membership already collected for this page's filter, including collapsed groups. */
    getCachedSelectionIds?(signal: AbortSignal): ReadonlySet<string> | undefined;
    /**
     * signal is aborted when the result is no longer needed (e.g. the search query changed).
     * Implementations may ignore it, but long running local work should stop on it.
     * uncollapsedQuery is present only for rows with collapsed groups. It includes the
     * original filters and search, without exclusions for hidden or retained rows.
     */
    fetch(data: LimitedFilteredRequest, options?: {
        shouldRetry?: boolean;
        signal?: AbortSignal;
        bulk?: boolean;
        /** Probe the remaining selection without losing the page version checks. */
        selectionProbe?: boolean;
        /** The table can read cached results while a background refresh is in progress. */
        allowCachedRead?: boolean;
        uncollapsedQuery?: CountFilteredRequest;
        /** Validate retained counts before reporting an empty offline first page as a network error. */
        isFirstPageCurrent?: () => Promise<boolean>;
    }): Promise<{
        results: O[];
        next?: LimitedFilteredRequest;
        /** Check whether the data source still matches this page before reusing its rows. */
        isCurrent?: () => Promise<boolean>;
        /** Membership can remain current even when displayed row data changes. */
        isSelectionCurrent?: SelectionVersionCheck;
        /** Check for row updates during this page read, without invalidating preceding pages. */
        isPageCurrent?: () => boolean;
    }>;

    /** Local fetchers can report matching IDs while counting, without loading hidden rows. */
    fetchCount(data: CountFilteredRequest, options?: {
        signal?: AbortSignal;
        allowCachedRead?: boolean;
        /** Share the table's snapshot while keeping cancellation local to this count. */
        versionSignal?: AbortSignal;
        /** The common query for total, visible and heading counts when groups are collapsed. */
        uncollapsedQuery?: CountFilteredRequest;
        /** The heading condition added to the uncollapsed query. */
        groupFilter?: StamhoofdFilter;
        onMatch?: (id: string) => void;
    }): Promise<number>;

    destroy?(): void;

    /**
     * Returns true if operating in offline mode. Can be used for UI hints
     */
    isOffline?: boolean;
    /** Allow an explicit offline retry to bypass the delay between automatic syncs. */
    prepareOnlineRetry?(): void;
    /** A multi-page download will refresh this table when the final page settles. */
    isGroupRefreshPending?(loadSignal: AbortSignal): boolean;
}

export interface FetchLimitSettings {
    // if the total count is higher than this limit an error will be thrown
    limit: number;
    createErrorMessage: (count: number, limit: number) => string;
}

export type FetchAllOptions<T> = {
    onProgress?: (count: number, total: number) => Promise<void> | void;
    onResultsReceived?: (results: T[]) => Promise<void> | void;
    fetchLimitSettings?: FetchLimitSettings;
    /**
     * Replaces the upfront count for onProgress: called once the first page indicates more results follow,
     * so single page fetches skip the count. It does not delay fetching the next pages.
     * onProgress is only called once this returns a number, and not if it fails.
     */
    countAfterFirstPage?: () => Promise<number | null>;
};

export async function fetchAll<T>(initialRequest: LimitedFilteredRequest, objectFetcher: ObjectFetcher<T>, options?: FetchAllOptions<T>) {
    // todo: check if we have all or nearly all already.
    let next: LimitedFilteredRequest | null = initialRequest;

    let totalFilteredCount: number | null = null;
    if ((options?.onProgress && !options.countAfterFirstPage) || options?.fetchLimitSettings !== undefined) {
        totalFilteredCount = await objectFetcher.fetchCount(initialRequest);

        if (options.fetchLimitSettings !== undefined && totalFilteredCount > options.fetchLimitSettings.limit) {
            throw new SimpleError({
                code: 'fetch_limit_exceeded',
                message: options.fetchLimitSettings.createErrorMessage(totalFilteredCount, options.fetchLimitSettings.limit),
            });
        }
    }

    const results: T[] = [];
    let hasStartedCount = false;
    let isDone = false;

    const reportProgress = async () => {
        if (!options?.onProgress) {
            return;
        }
        if (!options.countAfterFirstPage) {
            await options.onProgress(results.length, totalFilteredCount ?? results.length);
        } else if (totalFilteredCount !== null) {
            // Results updated while fetching can push the count past the total
            await options.onProgress(results.length, Math.max(results.length, totalFilteredCount));
        }
    };

    // The first page aliases initialRequest. Capture its sort before replacing page fields.
    const bulkSort = objectFetcher.getBulkSort?.(initialRequest.sort);
    while (next) {
        // Override filter
        // Because the filter could have been changed by the object fetcher, and we don't want to reapply any custom filters
        // on the already custom filter that we got from the server
        next.filter = initialRequest.filter;

        next.sort = bulkSort ?? objectFetcher.extendSort?.([]) ?? [];

        const data: Awaited<ReturnType<typeof objectFetcher.fetch>> = bulkSort ? await objectFetcher.fetch(next, { bulk: true }) : await objectFetcher.fetch(next);
        next = data.next ?? null;
        results.push(...data.results);

        if (data.results.length === 0) {
            next = null;
        }

        if (options?.countAfterFirstPage && !hasStartedCount && next) {
            hasStartedCount = true;

            // Runs alongside the next pages and reports progress once known
            void options.countAfterFirstPage().then(async (count) => {
                totalFilteredCount = count;
                if (!isDone) {
                    await reportProgress();
                }
            }).catch((e: unknown) => {
                // Progress is optional, so a failing count should not stop fetching
                reportBrowserException('browser.table.count_progress', e);
                console.error(e);
            });
        }

        await reportProgress();

        if (options?.onResultsReceived) {
            await options.onResultsReceived(data.results);
        }
    }

    isDone = true;
    return results;
}

export async function countAll<T>(objectFetcher: ObjectFetcher<T>, data?: CountFilteredRequest): Promise<number> {
    if (!data) {
        data = new CountFilteredRequest({
            filter: objectFetcher.requiredFilter ?? null,
        });
    }

    return await objectFetcher.fetchCount(data);
}
