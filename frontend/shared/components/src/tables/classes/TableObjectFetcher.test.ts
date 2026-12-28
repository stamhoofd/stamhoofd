import { SimpleError } from '@stamhoofd/common-errors';
import type { SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { assertSort, compileToInMemoryFilter, createInMemoryFilterCompiler, LimitedFilteredRequest, PrivateOrder, privateOrderWithTicketsFilterCompilers, SortItemDirection } from '@stamhoofd/structures';
import { flushPromises } from '@vue/test-utils';
import { createApp, effectScope, reactive, ref } from 'vue';
import { Column } from '#tables/classes/Column';
import { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import { useTableSelection } from '#tables/useTableSelection';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import type { ObjectFetcher } from './ObjectFetcher';
import { getTableSort, TableObjectFetcher } from './TableObjectFetcher';

type Item = { id: string };

/**
 * Fetches only finish when released, and reject as soon as their signal is aborted.
 */
function controllableFetcher() {
    const fetchSignals: AbortSignal[] = [];
    const countSignals: AbortSignal[] = [];
    const pendingFetches: ((results: Item[]) => void)[] = [];

    const untilAborted = (signal: AbortSignal) => new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason as Error));
    });

    const objectFetcher: ObjectFetcher<Item> = {
        fetch: async (_data, options) => {
            const signal = options!.signal!;
            fetchSignals.push(signal);
            return Promise.race([
                untilAborted(signal),
                new Promise<{ results: Item[] }>((resolve) => {
                    pendingFetches.push(results => resolve({ results }));
                }),
            ]);
        },
        fetchCount: async (_data, options) => {
            countSignals.push(options!.signal!);
            return untilAborted(options!.signal!);
        },
    };

    return { objectFetcher, fetchSignals, countSignals, pendingFetches };
}

async function flush() {
    await new Promise(resolve => setTimeout(resolve, 0));
}

describe('TableObjectFetcher', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('a reset aborts the running fetch and counts, without errors or retries', async () => {
        const errorSpy = vi.spyOn(console, 'error');
        const { objectFetcher, fetchSignals, countSignals, pendingFetches } = controllableFetcher();
        const fetcher = new TableObjectFetcher<Item>({ objectFetcher });

        fetcher.setVisible(0, 9);
        fetcher.reset(true, true);

        expect(fetchSignals).toHaveLength(1);
        expect(countSignals).toHaveLength(1);
        const firstSignals = [...fetchSignals, ...countSignals];
        expect(firstSignals.some(s => s.aborted)).toBe(false);

        fetcher.setSearchQuery('abc');
        fetcher.delayFetchUntil = null;
        const fetching = fetcher.fetchIfNeeded();
        await flush();

        expect(firstSignals.every(s => s.aborted)).toBe(true);
        expect(fetchSignals).toHaveLength(2);
        expect(fetchSignals[1].aborted).toBe(false);
        expect(fetcher.fetchingCount).toBe(true);
        expect(fetcher.fetchingFilteredCount).toBe(true);
        expect(fetcher.errorState).toBeNull();
        expect(errorSpy).not.toHaveBeenCalled();

        pendingFetches[1]([{ id: 'a' }]);
        await fetching;

        expect(fetcher.objects.map(o => o.id)).toEqual(['a']);
        fetcher.destroy();
    });

    test('destroy aborts the running fetch', async () => {
        const errorSpy = vi.spyOn(console, 'error');
        const { objectFetcher, fetchSignals } = controllableFetcher();
        const fetcher = new TableObjectFetcher<Item>({ objectFetcher });

        fetcher.setVisible(0, 9);
        fetcher.reset(true, true);
        fetcher.destroy();
        await flush();

        expect(fetchSignals).toHaveLength(1);
        expect(fetchSignals[0].aborted).toBe(true);
        expect(errorSpy).not.toHaveBeenCalled();
    });

    test('destroy cancels a scheduled network retry before it can request counts or rows', async () => {
        vi.useFakeTimers();
        try {
            const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
                .mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }))
                .mockResolvedValue({ results: [{ id: '1' }] });
            const fetchCount = vi.fn(async () => 1);
            const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount } });
            table.reset();
            table.currentEndIndex = 0;
            await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
            expect(table.retryTimer).not.toBeNull();

            table.destroy();
            await vi.advanceTimersByTimeAsync(5000);
            expect(fetch).toHaveBeenCalledOnce();
            expect(fetchCount).toHaveBeenCalledOnce();
            expect(table.retryTimer).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    test('the search query is trimmed', () => {
        const { objectFetcher } = controllableFetcher();
        const fetcher = new TableObjectFetcher<Item>({ objectFetcher });

        fetcher.setSearchQuery('  abc ');
        expect(fetcher.searchQuery).toBe('abc');
        fetcher.destroy();
    });
});

describe('collapsed table groups', () => {
    const collapsed = { $not: { $or: [{ status: 'old' }, { status: 'closed' }] } };

    test('only row requests and their count exclude the 10,000 collapsed results', async () => {
        const requiredFilter = { organization: 'a' };
        const baseFilter = { active: true };
        const filter = { $and: [baseFilter, requiredFilter] };
        const rowFilter = { $and: [filter, collapsed] };
        const pageFilter = { id: { $gt: '1' } };
        const fetchCount = vi.fn<ObjectFetcher<Item>['fetchCount']>()
            .mockResolvedValueOnce(12000)
            .mockResolvedValueOnce(10002)
            .mockResolvedValueOnce(2);
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockResolvedValueOnce({
                results: [{ id: '1' }],
                next: new LimitedFilteredRequest({ limit: 1, filter: { custom: true }, pageFilter }),
            })
            .mockResolvedValueOnce({ results: [{ id: '2' }], next: new LimitedFilteredRequest({ limit: 1 }) });
        const table = new TableObjectFetcher<Item>({ objectFetcher: { requiredFilter, fetch, fetchCount } });
        table.minimumLimit = 1;
        table.limit = 2;
        table.setFilter(baseFilter);
        table.setSearchQuery(' Sam ');
        table.setCollapsedFilter(collapsed);
        table.delayFetchUntil = null;
        table.setVisible(0, 20);
        await flushPromises();

        expect(fetchCount.mock.calls.map(([request]) => request)).toEqual([
            { filter: requiredFilter, search: null },
            { filter, search: 'Sam' },
            { filter: rowFilter, search: 'Sam' },
        ]);
        expect(fetch.mock.calls.map(([request]) => request)).toMatchObject([
            { filter: rowFilter, search: 'Sam', pageFilter: null },
            { filter: rowFilter, search: 'Sam', pageFilter },
        ]);
        expect(fetch.mock.calls.map(([, options]) => options?.uncollapsedQuery)).toEqual([
            { filter, search: 'Sam' },
            { filter, search: 'Sam' },
        ]);
        expect(table.objects).toEqual([{ id: '1' }, { id: '2' }]);
        expect(table.visibleCount).toBe(2);
        expect(table.totalFilteredCount).toBe(10002);
        expect(table.totalCount).toBe(12000);
        expect(table.filter).toEqual(filter);

        const selection = createApp({}).runWithContext(() => useTableSelection(
            { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
        ));
        selection.isAllSelected.value = true;
        expect(selection.getExpectedSelectionLength()).toBe(10002);
        expect(selection.buildSelectionObject().filter).toMatchObject({ filter, search: 'Sam' });
        table.destroy();
    });

    test('an empty last page only corrects the visible count, and reopening restores the complete query', async () => {
        const fetchCount = vi.fn<ObjectFetcher<Item>['fetchCount']>()
            .mockResolvedValueOnce(2)
            .mockResolvedValueOnce(1);
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockResolvedValueOnce({ results: [] })
            .mockResolvedValueOnce({ results: [{ id: '1' }, { id: '2' }] });
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount } });
        table.setCollapsedFilter(collapsed);
        table.setVisible(0, 9);
        await flushPromises();

        expect(table.visibleCount).toBe(0);
        expect(table.totalFilteredCount).toBe(2);
        expect(table.totalCount).toBe(2);
        table.setCollapsedFilter({ ...collapsed });
        expect(fetch).toHaveBeenCalledTimes(1);
        table.setCollapsedFilter(null);
        expect(table.visibleCount).toBe(2);
        await flushPromises();
        expect(fetch.mock.calls[0][1]?.uncollapsedQuery).toEqual({ filter: null, search: '' });
        expect(fetch.mock.calls[1][1]?.uncollapsedQuery).toBeUndefined();
        expect(fetch.mock.calls[1][0].filter).toBeNull();
        expect(fetchCount).toHaveBeenCalledTimes(2);
        expect(table.objects).toHaveLength(2);
        table.destroy();
    });

    test('removing an order without collapsed groups corrects the short page without a new count query', async () => {
        const orders = [{ id: 'one' }, { id: 'two' }];
        const fetchCount = vi.fn(async () => orders.length);
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { fetch: async () => ({ results: [...orders] }), fetchCount },
        });
        table.setVisible(0, 9);
        table.reset(true, true);
        await flushPromises();
        expect(table.totalCount).toBe(2);
        orders.pop();
        table.reset();
        await flushPromises();
        expect(fetchCount).toHaveBeenCalledOnce();
        expect(table.totalCount).toBe(1);
        expect(table.totalFilteredCount).toBe(1);
        expect(table.visibleCount).toBe(1);
        table.destroy();
    });

    test('refreshing after deleting the last hidden order updates totals and select all', async () => {
        const orders = [{ id: 'hidden' }];
        const table = reactive<object>(new TableObjectFetcher<Item>({
            objectFetcher: {
                fetch: async () => ({ results: [] }),
                fetchCount: async request => request.filter ? 0 : orders.length,
            },
        })) as TableObjectFetcher<Item>;
        table.setSearchQuery('hidden');
        table.delayFetchUntil = null;
        table.setCollapsedFilter(collapsed);
        table.setVisible(0, 9);
        await flushPromises();
        const selection = createApp({}).runWithContext(() => useTableSelection(
            { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
        ));
        selection.isAllSelected.value = true;
        expect(selection.getExpectedSelectionLength()).toBe(1);
        expect(table.visibleCount).toBe(0);

        orders.pop();
        table.reset();
        expect(table.totalCount).toBeNull();
        expect(table.totalFilteredCount).toBeNull();
        expect(table.visibleCount).toBeNull();
        await flushPromises();
        expect(table.totalCount).toBe(0);
        expect(table.totalFilteredCount).toBe(0);
        expect(table.visibleCount).toBe(0);
        expect(selection.getExpectedSelectionLength()).toBe(0);
        table.destroy();
    });

    test('refresh and filter changes discard obsolete pages and counts even when abort is ignored', async () => {
        let release!: () => void;
        const stale = new Promise<void>((resolve) => {
            release = resolve;
        });
        const fetchCount = vi.fn<ObjectFetcher<Item>['fetchCount']>()
            .mockResolvedValueOnce(10)
            .mockResolvedValueOnce(0)
            .mockReturnValueOnce(stale.then(() => 20))
            .mockReturnValueOnce(stale.then(() => 8))
            .mockResolvedValueOnce(12)
            .mockResolvedValueOnce(5)
            .mockResolvedValueOnce(1);
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockResolvedValueOnce({ results: [] })
            .mockReturnValueOnce(stale.then(() => ({ results: [{ id: 'old' }] })))
            .mockResolvedValueOnce({ results: [{ id: 'new' }] });
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount } });
        table.setCollapsedFilter(collapsed);
        table.setVisible(0, 9);
        await flushPromises();
        expect(table.visibleCount).toBe(0);

        table.reset(true, true);
        expect(table.visibleCount).toBeNull();
        table.setFilter({ active: true });
        table.delayFetchUntil = null;
        await table.fetchIfNeeded();
        release();
        await flushPromises();
        expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(true);
        expect(fetchCount.mock.calls[3][1]?.signal?.aborted).toBe(true);
        expect(fetch.mock.calls[2][0].filter).toEqual({ $and: [{ active: true }, collapsed] });
        expect(table.objects).toEqual([{ id: 'new' }]);
        expect(table.totalCount).toBe(12);
        expect(table.totalFilteredCount).toBe(5);
        expect(table.visibleCount).toBe(1);
        table.destroy();
    });
});

describe('grouped table sort', () => {
    const { ASC, DESC } = SortItemDirection;
    const column = new Column<Item, string>({
        id: 'status',
        name: 'Status',
        getValue: item => item.id,
        compare: (a, b) => a.localeCompare(b),
        group: {
            getName: key => key,
            getFilter: key => ({ status: key }),
        },
    });

    test.each(['scheduled', 'running'])('destroy stops a %s offline retry on an empty grouped table', async (state) => {
        const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>().mockRejectedValue(offline);
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { fetch, fetchCount: async () => 0, isOffline: true },
        });
        vi.useFakeTimers();
        try {
            table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
            table.delayFetchUntil = null;
            table.currentEndIndex = 9;
            await expect(table.fetchIfNeeded()).rejects.toBe(offline);
            expect(table.totalFilteredCount).toBe(0);
            expect(table.retryTimer).not.toBeNull();

            if (state === 'running') {
                let fail!: (error: Error) => void;
                fetch.mockImplementationOnce(() => new Promise((_, reject) => {
                    fail = reject;
                }));
                await vi.advanceTimersByTimeAsync(5_000);
                expect(fetch).toHaveBeenCalledTimes(2);
                table.destroy();
                expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(true);
                fail(offline);
            } else {
                table.destroy();
            }

            await vi.advanceTimersByTimeAsync(60_000);
            expect(fetch).toHaveBeenCalledTimes(state === 'running' ? 2 : 1);
            expect(table.retryTimer).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    test.each(['late total', 'resize'])('keeps the offline retry delay after ungrouping (%s)', async (event) => {
        const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>().mockRejectedValue(offline);
        let resolve!: (count: number) => void;
        const late = new Promise<number>((done) => {
            resolve = done;
        });
        const fetchCount = vi.fn<() => Promise<number>>().mockResolvedValueOnce(0).mockReturnValueOnce(late).mockResolvedValue(0);
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { fetch, fetchCount, isOffline: true },
        });
        vi.useFakeTimers();
        try {
            table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
            table.setSort([{ key: 'number', order: DESC }]);
            table.delayFetchUntil = null;
            table.currentEndIndex = 9;
            await expect(table.fetchIfNeeded()).rejects.toBe(offline);
            await vi.advanceTimersByTimeAsync(5_500);
            expect(table.retryCount).toBe(2);
            if (event === 'resize') {
                table.setVisible(0, 15);
            }
            resolve(0);
            await vi.advanceTimersByTimeAsync(9_499);
            expect(fetch).toHaveBeenCalledTimes(2);
            await vi.advanceTimersByTimeAsync(1);
            expect(fetch).toHaveBeenCalledTimes(3);
        } finally {
            table.destroy();
            vi.useRealTimers();
        }
    });

    test('rechecks an empty grouped result after a sort change', async () => {
        const orders: Item[] = [];
        const table = new TableObjectFetcher<Item>({
            objectFetcher: {
                fetch: async () => ({ results: [...orders] }),
                fetchCount: async () => orders.length,
            },
        });
        const sort = [{ key: 'number', order: DESC }];
        table.searchQuery = 'Anne';
        table.setSort(sort, { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 9);
        await flushPromises();
        expect(table.totalFilteredCount).toBe(0);
        orders.push({ id: 'new' });
        table.setSort(sort, { column, direction: DESC });
        table.delayFetchUntil = null;
        await table.fetchIfNeeded();
        await flushPromises();
        expect(table.objects).toEqual(orders);
        expect(table.totalFilteredCount).toBe(1);
        expect(table.totalCount).toBe(1);
        table.destroy();
    });

    test.each(['cached', 'total first', 'filtered first', 'rejected before rows', 'rejected after rows'])('recounts when a grouped search finds more orders than the total (%s)', async (sequence) => {
        const orders = [{ id: 'a' }];
        const table = new TableObjectFetcher<Item>({
            objectFetcher: {
                fetch: async () => ({ results: [...orders] }),
                fetchCount: async () => orders.length,
            },
        });
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 9);
        await flushPromises();
        expect(table.totalCount).toBe(1);

        orders.push({ id: 'b' });
        let release!: () => void;
        const delayed = new Promise<void>((resolve) => {
            release = resolve;
        });
        if (sequence.startsWith('rejected')) {
            table.objectFetcher.fetchCount = vi.fn(async () => orders.length).mockImplementationOnce(async () => {
                if (sequence === 'rejected after rows') {
                    await delayed;
                }
                throw new Error('Filtered count unavailable');
            });
        } else if (sequence !== 'cached') {
            table.totalCount = null;
            const total = vi.fn(async () => orders.length).mockImplementationOnce(async () => {
                if (sequence === 'filtered first') {
                    await delayed;
                }
                return 1;
            });
            table.objectFetcher.fetchCount = async (request) => {
                if (!request.search) {
                    return total();
                }
                if (sequence === 'total first') {
                    await delayed;
                }
                return orders.length;
            };
        }
        table.setSearchQuery('Anne');
        table.delayFetchUntil = null;
        await table.fetchIfNeeded();
        await flushPromises();
        release();
        await flushPromises();
        expect(table.objects).toEqual(orders);
        expect(table.totalFilteredCount).toBe(2);
        expect(table.totalCount).toBe(2);
        expect(table.fetchingFilteredCount).toBe(false);
        expect(table.fetchingCount).toBe(false);
        expect(table.errorState).toBeNull();
        table.destroy();
    });

    test('allows manual retry after a grouped count fails twice', async () => {
        const fetchCount = vi.fn(async () => 1)
            .mockRejectedValueOnce(new Error('Count unavailable'))
            .mockRejectedValueOnce(new Error('Still unavailable'));
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { fetch: async () => ({ results: [{ id: 'a' }] }), fetchCount },
        });
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 9);
        await flushPromises();
        expect(fetchCount).toHaveBeenCalledTimes(2);
        expect(table.fetchingCount).toBe(false);
        expect(table.fetchingFilteredCount).toBe(false);
        expect(table.errorState).toBeInstanceOf(Error);

        table.reset(true, true);
        await flushPromises();
        expect(table.errorState).toBeNull();
        expect(table.totalCount).toBe(1);
        expect(table.totalFilteredCount).toBe(1);
        expect(table.objects).toEqual([{ id: 'a' }]);
        table.destroy();
    });

    test('preserves the page error when a grouped count fails before the rows', async () => {
        const error = new Error('Rows unavailable');
        let rejectRows!: (reason: Error) => void;
        const rows = new Promise<{ results: Item[] }>((_, reject) => {
            rejectRows = reject;
        });
        const fetch = vi.fn(() => rows);
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { fetch, fetchCount: vi.fn().mockRejectedValue(new Error('Count unavailable')) },
        });
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.currentEndIndex = 9;
        const pending = table.fetchIfNeeded();
        await flushPromises();
        rejectRows(error);
        await expect(pending).rejects.toBe(error);
        expect(table.errorState).toBe(error);
        expect(fetch).toHaveBeenCalledTimes(1);
        table.destroy();
    });

    test.each([
        { filtered: false, countFirst: true, late: false },
        { filtered: false, countFirst: false, late: false },
        { filtered: true, countFirst: true, late: false },
        { filtered: true, countFirst: false, late: false },
        { filtered: true, countFirst: false, late: true },
        { filtered: false, countFirst: false, late: true },
    ])('retries only the failed count with a timed-out page (filtered: $filtered, count first: $countFirst, late: $late)', async ({ filtered, countFirst, late }) => {
        const timeout = new SimpleError({ code: 'network_timeout', message: 'Rows timed out' });
        let rejectCount!: (error: Error) => void;
        let rejectPage!: (error: Error) => void;
        let resolveTotal!: (count: number) => void;
        const total = new Promise<number>((resolve) => {
            resolveTotal = resolve;
        });
        const count = vi.fn(async () => 3).mockImplementationOnce(() => new Promise<number>((_, reject) => {
            rejectCount = reject;
        }));
        const fetchCount = vi.fn<ObjectFetcher<Item>['fetchCount']>(request => filtered && !request.search ? total : count());
        const results = [{ id: 'a' }, { id: 'b' }];
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockImplementationOnce(() => new Promise((_, reject) => {
                rejectPage = reject;
            }))
            .mockResolvedValue({ results, next: new LimitedFilteredRequest({ limit: 2 }) });
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount } });
        vi.useFakeTimers();
        try {
            table.minimumLimit = 2;
            table.searchQuery = filtered ? 'Lotte' : '';
            table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
            table.delayFetchUntil = null;
            table.currentEndIndex = 1;
            const pending = table.fetchIfNeeded();
            if (countFirst) {
                rejectCount(new Error('Count unavailable'));
                await vi.advanceTimersByTimeAsync(0);
            }
            rejectPage(timeout);
            await expect(pending).rejects.toBe(timeout);
            if (!countFirst && !late) {
                rejectCount(new Error('Count unavailable'));
                await vi.advanceTimersByTimeAsync(0);
            }

            expect(fetch).toHaveBeenCalledTimes(1);
            expect(table.retryCount).toBe(1);
            await vi.advanceTimersByTimeAsync(5000);
            resolveTotal(5);
            await vi.advanceTimersByTimeAsync(0);
            if (late) {
                expect(table.objects).toEqual(results);
                rejectCount(new Error('Late count failure'));
                await vi.advanceTimersByTimeAsync(0);
            }
            expect(fetch).toHaveBeenCalledTimes(late ? 3 : 2);
            expect(fetchCount).toHaveBeenCalledTimes(filtered ? (late ? 4 : 3) : 2);
            expect(table.objects).toEqual(results);
            expect(table.totalCount).toBe(filtered ? 5 : 3);
            expect(table.totalFilteredCount).toBe(3);
            expect(table.fetchingCount).toBe(false);
            expect(table.fetchingFilteredCount).toBe(false);
            expect(table.retryTimer).toBeNull();
            expect(table.errorState).toBeNull();
        } finally {
            table.destroy();
            vi.useRealTimers();
        }
    });

    test('checks the first page version after counting a group and ignores a cancelled count', async () => {
        let version = 0;
        const fetch = vi.fn(async () => {
            const snapshot = version;
            return { results: [{ id: String(snapshot) }], isCurrent: async () => snapshot === version };
        });
        const fetchCount = vi.fn(async () => 1);
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount } });
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 9);
        await flushPromises();
        expect(table.nextRequest).toBeNull();

        const cancelled = new AbortController();
        fetchCount.mockImplementationOnce(async () => {
            version++;
            cancelled.abort();
            return 0;
        });
        await table.fetchGroupCount({ status: '0' }, cancelled.signal);
        expect(fetch).toHaveBeenCalledOnce();

        version = 0;
        fetchCount.mockImplementationOnce(async () => {
            version++;
            return 0;
        });
        await table.fetchGroupCount({ status: '0' }, new AbortController().signal);
        await flushPromises();
        expect(table.objects).toEqual([{ id: '1' }]);
        expect(fetch).toHaveBeenCalledTimes(2);
        table.destroy();
    });

    describe('changing a loaded list', () => {
        type Row = { id: string; group: string };
        const groupColumn = new Column<Row, string>({
            id: 'group',
            name: 'Group',
            getValue: row => row.group,
            compare: (a, b) => a.localeCompare(b),
            group: { getName: key => key, getFilter: key => ({ group: key }) },
        });
        const exclude = (...groups: string[]) => groups.length ? { $and: groups.map(group => ({ $not: { group } })) } : null;

        /** Ids like a1: the first character is the group. */
        async function useGroups(ids: string[], { versioned = false, visible = ids.length } = {}) {
            let version = 0;
            const rows = ids.map(id => ({ id, group: id[0] }));
            const compilers = new Map(privateOrderWithTicketsFilterCompilers);
            compilers.set('group', createInMemoryFilterCompiler('group'));
            const matching = (filter: StamhoofdFilter) => rows.filter(compileToInMemoryFilter(filter, compilers)).sort((a, b) => a.id.localeCompare(b.id));
            const fetch = vi.fn<ObjectFetcher<Row>['fetch']>(async ({ filter, pageFilter, limit }) => {
                const snapshot = version;
                const after = (pageFilter as { after: string } | null)?.after ?? '';
                const matches = matching(filter).filter(row => row.id > after);
                const results = matches.slice(0, limit);
                return {
                    results,
                    next: matches.length > limit ? new LimitedFilteredRequest({ limit, pageFilter: { after: results.at(-1)!.id } }) : undefined,
                    isCurrent: versioned ? async () => snapshot === version : undefined,
                };
            });
            const table = new TableObjectFetcher<Row>({ objectFetcher: { fetch, fetchCount: async ({ filter }) => matching(filter).length } });
            onTestFinished(() => table.destroy());
            table.minimumLimit = 1;
            table.limit = 2;
            table.viewportRows = 2;
            table.setSort([{ key: 'number', order: ASC }], { column: groupColumn, direction: ASC });
            table.delayFetchUntil = null;
            table.setVisible(0, visible - 1);
            const loadedIds = () => table.objects.map(row => row.id);
            const settle = () => expect.poll(() => table.fetchingData || table.isToggling).toBe(false);
            await expect.poll(() => table.objects.length).toBeGreaterThanOrEqual(visible);
            await settle();
            fetch.mockClear();
            /** Like a slow request that does not stop when it is aborted. */
            const delayNextPage = () => {
                let release!: () => void;
                const ready = new Promise<void>(resolve => release = resolve);
                const load = fetch.getMockImplementation()!;
                fetch.mockImplementationOnce(async (...args) => {
                    await ready;
                    return load(...args);
                });
                return release;
            };
            return {
                table, fetch, loadedIds, settle, delayNextPage,
                change: (changed: string[]) => {
                    version++;
                    rows.splice(0, rows.length, ...changed.map(id => ({ id, group: id[0] })));
                },
            };
        }

        test('continues after an opened group of more than one page', async () => {
            const ids = ['a1', 'b1', 'b2', 'b3', 'c1', 'c2'];
            const { table, loadedIds, settle } = await useGroups(ids);
            table.setCollapsedFilter(exclude('b'), { key: 'b', closed: true });
            expect(loadedIds()).toEqual(['a1', 'c1', 'c2']);
            expect(table.visibleCount).toBe(3);
            await settle();
            table.setVisible(0, 1);
            table.setCollapsedFilter(null, { key: 'b', closed: false });
            await settle();
            expect(loadedIds()).toEqual(['a1', 'b1', 'b2']);
            table.setVisible(0, 5);
            await expect.poll(loadedIds).toEqual(ids);
        });

        test('loads nothing when a group is reopened or closed again before its page arrives', async () => {
            const ids = ['a1', 'a2', 'a3', 'b1', 'b2', 'b3'];
            const { table, loadedIds, settle } = await useGroups(ids, { visible: 2 });
            table.setCollapsedFilter(exclude('a'), { key: 'a', closed: true });
            expect(loadedIds()).toEqual(['a1', 'a2']);
            table.setCollapsedFilter(null, { key: 'a', closed: false });
            await settle();
            expect(loadedIds()).toEqual(['a1', 'a2']);
            table.setVisible(0, 5);
            await expect.poll(loadedIds).toEqual(ids);

            table.setCollapsedFilter(exclude('a'), { key: 'a', closed: true });
            table.setCollapsedFilter(null, { key: 'a', closed: false });
            table.setCollapsedFilter(exclude('a'), { key: 'a', closed: true });
            await settle();
            expect(loadedIds()).toEqual(['b1', 'b2', 'b3']);
            await expect.poll(() => table.visibleCount).toBe(3);
        });

        test('reopens a group that disappeared halfway its rows', async () => {
            const { table, loadedIds, settle, delayNextPage } = await useGroups(['a1', 'b1', 'b2', 'c1', 'd1'], { visible: 2 });
            const release = delayNextPage();
            const reset = vi.spyOn(table, 'reset');
            table.setCollapsedFilter(exclude('b'), { key: 'b', closed: true });
            await expect.poll(loadedIds).toEqual(['a1']);
            table.setVisible(0, 5);
            table.setCollapsedFilter(null, { key: 'b', closed: false });
            release();
            expect(loadedIds()).toEqual(['a1']);
            await expect.poll(loadedIds).toEqual(['a1', 'b1', 'b2', 'c1', 'd1']);
            await settle();
            expect(reset).not.toHaveBeenCalled();
        });

        test('loads a slow group once without reloading the other rows', async () => {
            const { table, fetch, loadedIds, settle, delayNextPage } = await useGroups(['a1', 'b1', 'c1']);
            const reset = vi.spyOn(table, 'reset');
            table.setCollapsedFilter(exclude('b'), { key: 'b', closed: true });
            await settle();
            const release = delayNextPage();
            table.setCollapsedFilter(null, { key: 'b', closed: false });
            await expect.poll(() => table.slowGroups.map(group => group.key)).toEqual(['b']);
            release();
            await settle();
            await flush();
            expect(loadedIds()).toEqual(['a1', 'b1', 'c1']);
            expect(table.slowGroups).toEqual([]);
            expect(fetch).toHaveBeenCalledOnce();
            expect(reset).not.toHaveBeenCalled();
        });

        test('restarts the delay before loading rows appear with every toggle', async () => {
            const { table, loadedIds, delayNextPage } = await useGroups(['a1', 'a2', 'a3', 'b1'], { visible: 2 });
            vi.useFakeTimers();
            onTestFinished(() => {
                vi.useRealTimers();
            });
            delayNextPage();
            table.setCollapsedFilter(exclude('a'), { key: 'a', closed: true });
            await vi.advanceTimersByTimeAsync(200);
            table.setCollapsedFilter(null, { key: 'a', closed: false });
            await vi.advanceTimersByTimeAsync(200);
            delayNextPage();
            table.setCollapsedFilter(exclude('a'), { key: 'a', closed: true });
            await vi.advanceTimersByTimeAsync(400);
            expect(loadedIds()).toEqual(['a1', 'a2']);
            await vi.advanceTimersByTimeAsync(100);
            expect(loadedIds()).toEqual([]);
        });

        test('keeps the rows of a collapsed group when another group is opened before the next page arrives', async () => {
            const { table, loadedIds, settle } = await useGroups(['a1', 'b1', 'b2', 'b3', 'c1', 'c2', 'c3'], { visible: 3 });
            table.setCollapsedFilter(exclude('a'), { key: 'a', closed: true });
            await settle();
            expect(loadedIds()).toEqual(['b1', 'b2', 'b3']);
            const seen: string[][] = [];
            const update = vi.spyOn(table as any, 'setRows');
            table.setCollapsedFilter(exclude('a', 'b'), { key: 'b', closed: true });
            table.setCollapsedFilter(exclude('b'), { key: 'a', closed: false });
            await settle();
            for (const [rows] of update.mock.calls) {
                seen.push((rows as Row[]).map(row => row.id));
            }
            expect(seen[0]).toEqual(['a1', 'b1', 'b2', 'b3']);
            expect(loadedIds().slice(0, 3)).toEqual(['a1', 'c1', 'c2']);
        });

        test('collapses the right rows after a row moved to another group in place', async () => {
            const { table, loadedIds } = await useGroups(['a1', 'a2', 'b1', 'b2', 'c1', 'c2'], { visible: 4 });
            table.currentEndIndex = 0;
            table.objects[0].group = 'd';
            table.setCollapsedFilter(exclude('a'), { key: 'a', closed: true });
            expect(loadedIds()).toEqual(['a1', 'b1', 'b2']);
        });

        test('opens the last group while the end of the list is still checked', async () => {
            const { table, fetch, loadedIds, settle, delayNextPage } = await useGroups(['a1', 'a2', 'b1', 'b2']);
            table.setCollapsedFilter(exclude('b'), { key: 'b', closed: true });
            await settle();
            await expect.poll(() => table.visibleCount).toBe(2);
            // Like the server: a full page always has a next page
            table.nextRequest = new LimitedFilteredRequest({ limit: 1, pageFilter: { after: 'a2' } });
            table.lastLoadedGroup = { key: 'a' };
            const reset = vi.spyOn(table, 'reset');
            fetch.mockClear();
            const release = delayNextPage();
            table.setCollapsedFilter(null, { key: 'b', closed: false });
            expect(table.visibleCount).toBe(2);
            expect(table.opening.map(group => group.key)).toEqual(['b']);
            release();
            await settle();
            await expect.poll(() => table.nextRequest).toBeNull();
            expect(loadedIds()).toEqual(['a1', 'a2', 'b1', 'b2']);
            expect(reset).not.toHaveBeenCalled();
        });

        test.each([ASC, DESC])('compares keys that are objects or empty by value (%s)', async (direction) => {
            type Price = { id: string } | null;
            const source = [null, null, 'a', 'a', 'b'].map((price, i) => ({ id: String(i), price }));
            const rows = direction === ASC ? source : [...source].reverse();
            const priceColumn = new Column<Row & { price: Price }, Price>({
                id: 'price',
                name: 'Price',
                getValue: row => row.price,
                compare: (a, b) => (a?.id ?? '').localeCompare(b?.id ?? ''),
                group: { getName: price => price?.id ?? '', getFilter: price => ({ price: price?.id ?? null }) },
            });
            const compilers = new Map(privateOrderWithTicketsFilterCompilers);
            compilers.set('price', createInMemoryFilterCompiler('price'));
            const matching = (filter: StamhoofdFilter) => rows.filter(compileToInMemoryFilter(filter, compilers));
            const table = reactive(new TableObjectFetcher<Row & { price: Price }>({ objectFetcher: {
                // Every row has its own instance of the price
                fetch: async ({ filter }) => ({ results: matching(filter).map(({ id, price }) => ({ id, group: '', price: price ? { id: price } : null })) }),
                fetchCount: async ({ filter }) => matching(filter).length,
            } })) as unknown as TableObjectFetcher<Row & { price: Price }>;
            onTestFinished(() => table.destroy());
            table.viewportRows = 5;
            table.setSort([{ key: 'number', order: ASC }], { column: priceColumn, direction });
            table.delayFetchUntil = null;
            table.setVisible(0, 4);
            const loadedIds = () => table.objects.map(row => row.id);
            const all = rows.map(row => row.id);
            await expect.poll(loadedIds).toEqual(all);
            const reset = vi.spyOn(table, 'reset');
            for (const price of [null, { id: 'a' }]) {
                const remaining = rows.filter(row => row.price !== (price?.id ?? null)).map(row => row.id);
                table.setCollapsedFilter({ $not: { price: price?.id ?? null } }, { key: price, closed: true });
                expect(loadedIds()).toEqual(remaining);
                table.setCollapsedFilter(null, { key: price, closed: false });
                await expect.poll(loadedIds).toEqual(all);
            }
            expect(reset).not.toHaveBeenCalled();
        });

        test('keeps the loaded rows when opening a group fails, and loads it with the retry', async () => {
            const { table, fetch, loadedIds, settle } = await useGroups(['a1', 'b1', 'c1']);
            table.setCollapsedFilter(exclude('b'), { key: 'b', closed: true });
            await settle();
            fetch.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
            table.setCollapsedFilter(null, { key: 'b', closed: false });
            await expect.poll(() => table.retryTimer).not.toBeNull();
            expect(loadedIds()).toEqual(['a1', 'c1']);
            await expect.poll(() => table.slowGroups.map(group => group.key)).toEqual(['b']);
            table.delayFetchUntil = null;
            await table.fetchIfNeeded();
            await settle();
            expect(loadedIds()).toEqual(['a1', 'b1', 'c1']);
        });

        test.each([true, false])('loads all rows again if they changed before a toggle (closed: %s)', async (closed) => {
            const { table, change, loadedIds, settle } = await useGroups(['a1', 'b1', 'c1'], { versioned: true });
            if (!closed) {
                table.setCollapsedFilter(exclude('b'), { key: 'b', closed: true });
                await settle();
            }
            change(['a2', 'b1', 'c1']);
            table.setCollapsedFilter(closed ? exclude('b') : null, { key: 'b', closed });
            await expect.poll(loadedIds).toEqual(closed ? ['a2', 'c1'] : ['a2', 'b1', 'c1']);
        });

        test('loads all rows again if an opened group contains a row that is already loaded', async () => {
            const { table, fetch, loadedIds, settle } = await useGroups(['a1', 'b1', 'c1']);
            table.setCollapsedFilter(exclude('b'), { key: 'b', closed: true });
            await settle();
            fetch.mockResolvedValueOnce({ results: [{ id: 'a1', group: 'b' }] });
            table.setCollapsedFilter(null, { key: 'b', closed: false });
            await expect.poll(loadedIds).toEqual(['a1', 'b1', 'c1']);
            expect(table.errorState).toBeNull();
        });

        const shownIds = (table: TableObjectFetcher<Row>) => table.shown.objects.map(row => row.id);

        test.each(['page', 'count'])('shows the previous rows and counts until a reload is complete (last: %s)', async (last) => {
            const { table, change, delayNextPage, settle } = await useGroups(['a1', 'b1', 'c1']);
            change(['a2', 'b1']);
            const releasePage = delayNextPage();
            let releaseCount!: () => void;
            const ready = new Promise<void>(resolve => releaseCount = resolve);
            const count = table.objectFetcher.fetchCount;
            table.objectFetcher.fetchCount = async (...args) => {
                await ready;
                return count(...args);
            };
            const expectPrevious = () => {
                expect(table.isReloading).toBe(true);
                expect(shownIds(table)).toEqual(['a1', 'b1', 'c1']);
                expect(table.shown).toMatchObject({ totalCount: 3, totalFilteredCount: 3, visibleCount: 3 });
            };
            table.reset(true, true);
            expectPrevious();
            (last === 'page' ? releaseCount : releasePage)();
            await flush();
            await flush();
            expectPrevious();
            // Another change during the reload keeps the same rows
            table.reset(true, true);
            expectPrevious();
            releaseCount();
            releasePage();
            await expect.poll(() => table.isReloading).toBe(false);
            expect(shownIds(table)).toEqual(['a2', 'b1']);
            expect(table.shown).toMatchObject({ totalCount: 2, totalFilteredCount: 2, visibleCount: 2 });
            await settle();
        });

        test('hides deleted rows at once, also when another change restarts the reload', async () => {
            const { table, change, delayNextPage } = await useGroups(['a1', 'a2', 'b1', 'c1']);
            change(['a1', 'c1']);
            delayNextPage();
            table.reloadAfterDelete([{ id: 'a2' }, { id: 'not loaded' }]);
            expect(table.isReloading).toBe(true);
            expect(shownIds(table)).toEqual(['a1', 'b1', 'c1']);
            expect(table.shown).toMatchObject({ totalCount: 3, totalFilteredCount: 3, visibleCount: 3 });

            const release = delayNextPage();
            table.reloadAfterDelete([{ id: 'a2' }, { id: 'b' }], row => row.group === 'b' ? 'b' : row.id);
            table.reset(true, true);
            expect(shownIds(table)).toEqual(['a1', 'c1']);
            expect(table.shown).toMatchObject({ totalCount: 2, totalFilteredCount: 2, visibleCount: 2 });
            release();
            await expect.poll(() => table.isReloading).toBe(false);
            expect(shownIds(table)).toEqual(['a1', 'c1']);
        });

        test('keeps deleted rows hidden while the network is unavailable', async () => {
            const { table, fetch } = await useGroups(['a1']);
            fetch.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
            table.reloadAfterDelete([{ id: 'a1' }]);
            expect(table.shown).toMatchObject({ objects: [], totalFilteredCount: 0, visibleCount: 0 });
            await expect.poll(() => table.retryTimer).not.toBeNull();
            expect(shownIds(table)).toEqual([]);
        });

        test('replaces the rows of a scrolled list only when all visible pages are loaded', async () => {
            const ids = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
            const { table, fetch, change, settle } = await useGroups(ids);
            change(['a0', ...ids]);
            const seen = new Set<string>();
            const load = fetch.getMockImplementation()!;
            fetch.mockImplementation(async (...args) => {
                seen.add(shownIds(table).join());
                return load(...args);
            });
            table.reset(true, true);
            await expect.poll(() => table.isReloading).toBe(false);
            expect(fetch.mock.calls.length).toBeGreaterThan(2);
            expect([...seen].slice(0, 1)).toEqual([ids.join()]);
            expect(seen.size).toBe(1);
            expect(shownIds(table).slice(0, 6)).toEqual(['a0', ...ids].slice(0, 6));
            await settle();
        });

        test('shows an empty list after the last row disappeared, and its first row again', async () => {
            const { table, change } = await useGroups(['a1']);
            change([]);
            table.reset(true, true);
            expect(shownIds(table)).toEqual(['a1']);
            await expect.poll(() => table.isReloading).toBe(false);
            expect(table.shown).toMatchObject({ objects: [], totalFilteredCount: 0 });
            change(['a2']);
            table.reset(true, true);
            expect(table.shown).toMatchObject({ objects: [], totalFilteredCount: 0 });
            await expect.poll(() => shownIds(table)).toEqual(['a2']);
        });

        test.each(['filter', 'search', 'sort', 'required filter', 'access error'])('hides the previous rows at once with another %s', async (change) => {
            const { table } = await useGroups(['a1', 'b1']);
            // Also while the previous rows are shown during a reload
            table.reset(true, true);
            expect(table.isReloading).toBe(true);
            if (change === 'filter') {
                table.setFilter({ group: 'b' });
            } else if (change === 'search') {
                table.setSearchQuery('b');
            } else if (change === 'sort') {
                table.setSort([{ key: 'number', order: DESC }], { column: groupColumn, direction: ASC });
            } else if (change === 'required filter') {
                table.objectFetcher.requiredFilter = { group: 'b' };
                table.reset(true, true);
            } else {
                table.reset(true, true, new Error('Denied'));
            }
            expect(table.isReloading).toBe(false);
            expect(shownIds(table)).toEqual([]);
        });

        test('keeps the previous rows while the network is unavailable, and hides them after another error', async () => {
            const { table, fetch } = await useGroups(['a1', 'b1']);
            fetch.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
            table.reset(true, true);
            await expect.poll(() => table.retryTimer).not.toBeNull();
            expect(shownIds(table)).toEqual(['a1', 'b1']);
            table.delayFetchUntil = null;
            fetch.mockRejectedValueOnce(new Error('Failed'));
            await expect(table.fetchIfNeeded()).rejects.toThrow('Failed');
            expect(table.errorState).toMatchObject({ message: 'Failed' });
            expect(shownIds(table)).toEqual([]);
        });

        test('shows the reloaded rows without a grouping when a count fails', async () => {
            let version = 1;
            const fetchCount = vi.fn(async () => 2);
            const table = new TableObjectFetcher<Item>({ objectFetcher: {
                fetch: async () => ({ results: [{ id: 'a' + version }, { id: 'b' + version }] }),
                fetchCount,
            } });
            onTestFinished(() => table.destroy());
            table.setFilter({ id: 'a' });
            table.delayFetchUntil = null;
            table.setVisible(0, 9);
            await expect.poll(() => [table.objects.length, table.totalCount, table.totalFilteredCount]).toEqual([2, 2, 2]);
            version = 2;
            fetchCount.mockRejectedValue(new Error('Count failed'));
            table.reset(true, true);
            expect(table.shown.objects.map(row => row.id)).toEqual(['a1', 'b1']);
            await expect.poll(() => table.shown.objects.map(row => row.id)).toEqual(['a2', 'b2']);
            expect(table.isReloading).toBe(false);
        });

        test.each([true, false])('toggles a group during a reload (closed: %s)', async (closed) => {
            const { table, change, delayNextPage } = await useGroups(['a1', 'b1', 'c1']);
            if (!closed) {
                table.setCollapsedFilter(exclude('b'), { key: 'b', closed: true });
                await expect.poll(() => table.fetchingData).toBe(false);
            }
            const before = shownIds(table);
            change(['a2', 'b1', 'c1']);
            delayNextPage();
            table.reset(true, true);
            table.setCollapsedFilter(closed ? exclude('b') : null, { key: 'b', closed });
            expect(shownIds(table)).toEqual(before);
            // The heading of an opened group stays when it is no longer in the collapsed keys
            expect(table.shown.opening.map(group => group.key)).toEqual(closed ? [] : ['b']);
            await expect.poll(() => shownIds(table)).toEqual(closed ? ['a2', 'c1'] : ['a2', 'b1', 'c1']);
            expect(table.isReloading).toBe(false);
        });

        test.each(['slow', 'offline'])('only changes the toggled groups when a reload takes a while after a toggle (%s)', async (reason) => {
            const { table, fetch, delayNextPage, settle } = await useGroups(['a1', 'b1', 'c1', 'd1']);
            table.setCollapsedFilter(exclude('b'), { key: 'b', closed: true });
            await settle();
            let release = () => {};
            if (reason === 'offline') {
                fetch.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
            } else {
                delayNextPage();
            }
            table.reset(true, true);
            if (reason === 'slow') {
                release = delayNextPage();
            }
            table.setCollapsedFilter(null, { key: 'b', closed: false });
            if (reason === 'slow') {
                release = delayNextPage();
            }
            table.setCollapsedFilter(exclude('c'), { key: 'c', closed: true });
            expect(shownIds(table)).toEqual(['a1', 'c1', 'd1']);
            expect(table.shown.slowGroups).toEqual([]);
            await expect.poll(() => table.shown.slowGroups.map(group => group.key)).toEqual(['b']);
            expect(shownIds(table)).toEqual(['a1', 'd1']);
            expect(table.shown.visibleCount).toBe(2);
            if (reason === 'slow') {
                release();
                await expect.poll(() => table.isReloading).toBe(false);
                expect(shownIds(table)).toEqual(['a1', 'b1', 'd1']);
                expect(table.shown.slowGroups).toEqual([]);
            }
        });

        test('does not show rows again that were hidden by an error', async () => {
            const { table, fetch, delayNextPage } = await useGroups(['a1', 'b1', 'c1', 'd1'], { visible: 2 });
            fetch.mockRejectedValueOnce(new Error('Denied'));
            table.setVisible(0, 3);
            await expect.poll(() => table.errorState).not.toBeNull();
            const release = delayNextPage();
            table.reset(true, true);
            expect(table.isReloading).toBe(false);
            expect(shownIds(table)).toEqual([]);
            release();
            await expect.poll(() => shownIds(table)).toEqual(['a1', 'b1', 'c1', 'd1']);
        });

        test('updates the same instances only when the reloaded rows are shown', async () => {
            let number = 1;
            let ready = Promise.resolve();
            let release!: () => void;
            const table = new TableObjectFetcher<PrivateOrder>({ objectFetcher: {
                fetch: async ({ pageFilter }) => {
                    if (pageFilter) {
                        await ready;
                    }
                    return {
                        results: [PrivateOrder.create({ id: pageFilter ? 'b' : 'a', number, webshopId: 'shop' })],
                        next: pageFilter ? undefined : new LimitedFilteredRequest({ limit: 1, pageFilter: { after: 'a' } }),
                    };
                },
                fetchCount: async () => 2,
            } });
            onTestFinished(() => table.destroy());
            table.minimumLimit = 1;
            table.limit = 1;
            table.setVisible(0, 9);
            table.reset(true, true);
            await expect.poll(() => table.objects.length).toBe(2);
            const opened = table.objects[0];
            number = 2;
            ready = new Promise(resolve => release = resolve);
            table.reset(true, true);
            await expect.poll(() => table.objects.length).toBe(1);
            expect(table.isReloading).toBe(true);
            expect(opened.number).toBe(1);
            release();
            await expect.poll(() => table.isReloading).toBe(false);
            expect(table.objects[0]).toBe(opened);
            expect(opened.number).toBe(2);
        });
    });

    test('checks the first page version again when it changes during a continuation request', async () => {
        let current = true;
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockResolvedValueOnce({
                results: [{ id: 'old' }],
                next: new LimitedFilteredRequest({ limit: 1 }),
                isCurrent: async () => current,
            })
            .mockImplementationOnce(async () => {
                current = false;
                return { results: [{ id: 'last' }], isCurrent: async () => true };
            })
            .mockResolvedValueOnce({ results: [{ id: 'new' }, { id: 'last' }], isCurrent: async () => true });
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount: async () => 2 } });
        table.minimumLimit = 1;
        table.setSort([{ key: 'number', order: ASC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 0);
        await flushPromises();
        expect(table.objects.map(item => item.id)).toEqual(['old']);
        table.setVisible(0, 1);
        await flushPromises();
        expect(table.objects.map(item => item.id)).toEqual(['new', 'last']);
        expect(fetch).toHaveBeenCalledTimes(3);
        expect(table.errorState).toBeNull();
        table.destroy();
    });

    test('stops after one automatic restart when grouped pages keep overlapping', async () => {
        const fetch = vi.fn(async () => ({ results: [{ id: 'a' }, { id: 'a' }] }));
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount: async () => 2 } });
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 1);
        await expect.poll(() => table.errorState).toBeInstanceOf(Error);
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(table.errorState).toMatchObject({ human: 'Niet alle rijen konden worden geladen. Probeer opnieuw.' });
        expect(table.objects).toEqual([]);

        fetch.mockResolvedValueOnce({ results: [{ id: 'a' }, { id: 'b' }] });
        table.reset();
        await expect.poll(() => table.objects.map(item => item.id)).toEqual(['a', 'b']);
        expect(table.errorState).toBeNull();
        table.destroy();
    });

    test.each(['before', 'after'])('a delayed group count finishing %s a failed recovery cannot start a third attempt', async (timing) => {
        let version = 0;
        let releasePage!: () => void;
        let releaseCount!: (count: number) => void;
        const continuation = new Promise<void>((resolve) => {
            releasePage = resolve;
        });
        const count = new Promise<number>((resolve) => {
            releaseCount = resolve;
        });
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockResolvedValueOnce({ results: [{ id: 'old' }], isCurrent: async () => false })
            .mockResolvedValueOnce({
                results: [{ id: 'first' }],
                next: new LimitedFilteredRequest({ limit: 1 }),
                isCurrent: async () => version === 0,
            })
            .mockImplementationOnce(async () => {
                await continuation;
                return { results: [{ id: 'second' }] };
            })
            .mockResolvedValue({ results: [{ id: 'unexpected' }, { id: 'restart' }] });
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { fetch, fetchCount: async request => request.filter ? count : 2 },
        });
        table.minimumLimit = 1;
        table.limit = 1;
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 1);
        await flushPromises();
        expect(table.objects).toEqual([{ id: 'first' }]);
        expect(fetch).toHaveBeenCalledTimes(3);
        const pending = table.fetchGroupCount({ status: 'first' }, new AbortController().signal);
        version++;
        if (timing === 'after') {
            releasePage();
            await flushPromises();
            expect(table.errorState).toMatchObject({ code: 'inconsistent_grouped_pages' });
        }
        const error = table.errorState;
        releaseCount(0);
        await pending;
        releasePage();
        await flushPromises();
        expect(fetch).toHaveBeenCalledTimes(3);
        expect(table.errorState).toMatchObject({ code: 'inconsistent_grouped_pages' });
        if (error) {
            expect(table.errorState).toBe(error);
        }
        table.destroy();
    });

    test.each([false, true])('recovers after two independent changes while paging orders (columns with late count: %s)', async (columns) => {
        let version = 0;
        let finish!: () => void;
        const delayed = new Promise<void>((resolve) => {
            finish = resolve;
        });
        const fetchCount = vi.fn<ObjectFetcher<Item>['fetchCount']>(async (request) => {
            if (columns && version === 1 && request.search) {
                await delayed;
            }
            return 6;
        });
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>(async (request) => {
            const snapshot = version;
            const cursor = request.pageFilter;
            const start = cursor && typeof cursor === 'object' && 'offset' in cursor ? Number(cursor.offset) : 0;
            return {
                results: [start, start + 1].map(index => ({ id: snapshot + '-' + index })),
                next: start < 4 ? new LimitedFilteredRequest({ limit: 2, pageFilter: { offset: start + 2 } }) : undefined,
                isCurrent: async () => snapshot === version,
            };
        });
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount } });
        table.minimumLimit = 2;
        table.limit = 2;
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        if (columns) {
            table.setSort([{ key: 'number', order: DESC }]);
            table.searchQuery = 'Anne';
        }
        table.delayFetchUntil = null;
        table.setVisible(0, 1);
        await flushPromises();
        expect(table.objects).toHaveLength(2);

        for (const end of [3, 5]) {
            version++;
            table.setVisible(0, end);
            await flushPromises();
            if (columns && version === 1) {
                expect(table.objects).toHaveLength(4);
                expect(table.fetchingFilteredCount).toBe(true);
                finish();
                await flushPromises();
                expect(table.totalFilteredCount).toBe(6);
            }
            expect(table.errorState).toBeNull();
            expect(table.objects.map(item => item.id)).toEqual(Array.from({ length: end + 1 }, (_, index) => version + '-' + index));
        }
        expect(fetchCount).toHaveBeenCalledTimes(columns ? 6 : 3);
        table.destroy();
    });

    test('keeps the page retry delay when the visible count arrives after a timeout', async () => {
        const timeout = new SimpleError({ code: 'network_timeout', message: 'Rows timed out' });
        let finish!: (count: number) => void;
        const late = new Promise<number>((resolve) => {
            finish = resolve;
        });
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>().mockRejectedValue(timeout);
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { fetch, fetchCount: async request => request.filter ? late : 4 },
        });
        vi.useFakeTimers();
        try {
            table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
            table.setCollapsedFilter({ $not: { status: 'old' } });
            table.delayFetchUntil = null;
            table.currentEndIndex = 1;
            await expect(table.fetchIfNeeded()).rejects.toBe(timeout);
            await vi.advanceTimersByTimeAsync(500);
            finish(3);
            await vi.advanceTimersByTimeAsync(4_499);
            expect(table.visibleCount).toBe(3);
            expect(fetch).toHaveBeenCalledOnce();
            await vi.advanceTimersByTimeAsync(1);
            expect(fetch).toHaveBeenCalledTimes(2);
        } finally {
            table.destroy();
            vi.useRealTimers();
        }
    });

    test('retries a failed visible count with the timed-out page and keeps the uncollapsed total', async () => {
        const timeout = new SimpleError({ code: 'network_timeout', message: 'Rows timed out' });
        const visibleCount = vi.fn(async () => 3).mockRejectedValueOnce(new Error('Visible count unavailable'));
        const totalCount = vi.fn(async () => 4);
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockRejectedValueOnce(timeout)
            .mockResolvedValue({ results: [{ id: 'a' }, { id: 'b' }], next: new LimitedFilteredRequest({ limit: 2 }) });
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { fetch, fetchCount: request => request.filter ? visibleCount() : totalCount() },
        });
        vi.useFakeTimers();
        try {
            table.minimumLimit = 2;
            table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
            table.setCollapsedFilter({ $not: { status: 'old' } });
            table.delayFetchUntil = null;
            table.currentEndIndex = 1;
            await expect(table.fetchIfNeeded()).rejects.toBe(timeout);
            await vi.advanceTimersByTimeAsync(5000);
            expect(fetch).toHaveBeenCalledTimes(2);
            expect(visibleCount).toHaveBeenCalledTimes(2);
            expect(totalCount).toHaveBeenCalledOnce();
            expect(table.visibleCount).toBe(3);
            expect(table.totalFilteredCount).toBe(4);
            expect(table.errorState).toBeNull();
        } finally {
            table.destroy();
            vi.useRealTimers();
        }
    });

    test('retries a rejected visible count without counting collapsed orders as visible', async () => {
        const visibleCount = vi.fn(async () => 1).mockRejectedValueOnce(new Error('Visible count unavailable'));
        const table = new TableObjectFetcher<Item>({
            objectFetcher: {
                fetch: async () => ({ results: [{ id: 'a' }] }),
                fetchCount: async request => request.filter ? visibleCount() : 3,
            },
        });
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.setCollapsedFilter({ $not: { status: 'old' } });
        table.delayFetchUntil = null;
        table.setVisible(0, 9);
        await flushPromises();

        expect(visibleCount).toHaveBeenCalledTimes(2);
        expect(table.errorState).toBeNull();
        expect(table.visibleCount).toBe(1);
        expect(table.totalFilteredCount).toBe(3);
        expect(table.totalCount).toBe(3);
        expect(table.objects).toEqual([{ id: 'a' }]);
        table.destroy();
    });

    test('bounds recovery when the visible count repeatedly misses an order after a full page', async () => {
        const first = () => ({ results: [{ id: 'a' }, { id: 'b' }], next: new LimitedFilteredRequest({ limit: 2 }) });
        const extra = { results: [{ id: 'c' }] };
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockResolvedValueOnce(first())
            .mockResolvedValueOnce(extra)
            .mockResolvedValueOnce(first())
            .mockResolvedValueOnce(extra)
            .mockRejectedValue(new Error('Unexpected second restart'));
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { fetch, fetchCount: async request => request.filter ? 2 : 4 },
        });
        table.minimumLimit = 2;
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.setCollapsedFilter({ $not: { status: 'old' } });
        table.delayFetchUntil = null;
        table.setVisible(0, 1);
        await flushPromises();
        expect(fetch).toHaveBeenCalledTimes(4);
        expect(table.errorState).toMatchObject({ code: 'inconsistent_grouped_pages' });
        table.destroy();
    });

    test('keeps the expected count and allows retry when a grouped page is still short after refreshing', async () => {
        const first = () => ({ results: [{ id: 'a' }, { id: 'b' }], next: new LimitedFilteredRequest({ limit: 2 }) });
        const last = { results: [{ id: 'd' }] };
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockResolvedValueOnce(first())
            .mockResolvedValueOnce(last)
            .mockResolvedValueOnce(first())
            .mockResolvedValueOnce(last);
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount: async () => 4 } });
        table.minimumLimit = 2;
        table.limit = 2;
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 3);
        await expect.poll(() => table.errorState).toBeInstanceOf(Error);
        expect(fetch).toHaveBeenCalledTimes(4);
        expect(table.totalFilteredCount).toBe(4);
        expect(table.objects.map(item => item.id)).toEqual(['a', 'b']);

        fetch.mockResolvedValueOnce(first()).mockResolvedValueOnce({ results: [{ id: 'c' }, { id: 'd' }] });
        table.reset();
        await expect.poll(() => table.objects.map(item => item.id)).toEqual(['a', 'b', 'c', 'd']);
        expect(table.errorState).toBeNull();
        table.destroy();
    });

    test.each(['total', 'filtered', 'collapsed'])('checks short grouped pages when both counts arrive late (%s)', async (scenario) => {
        const counts: ((count: number) => void)[] = [];
        let page = 0;
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>(async () => {
            page++;
            if (page % 2 === 1) {
                return { results: [{ id: 'a' }, { id: 'b' }], next: new LimitedFilteredRequest({ limit: 2 }) };
            }
            return { results: [{ id: 'd' }] };
        });
        const table = new TableObjectFetcher<Item>({
            objectFetcher: {
                fetch,
                fetchCount: request => scenario !== 'total' && !request.search && !request.filter ? Promise.resolve(6) : new Promise<number>(resolve => counts.push(resolve)),
            },
        });
        table.minimumLimit = 2;
        table.limit = 2;
        table.searchQuery = scenario === 'filtered' ? 'Lotte' : '';
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        if (scenario === 'collapsed') {
            table.setCollapsedFilter({ $not: { status: 'old' } });
        }
        table.delayFetchUntil = null;
        table.setVisible(0, 3);
        await flushPromises();
        expect(fetch).toHaveBeenCalledTimes(2);
        counts[0](4);
        await flushPromises();
        expect(fetch).toHaveBeenCalledTimes(4);
        counts[1](4);
        await flushPromises();
        expect(table.visibleCount).toBe(4);
        expect(table.totalFilteredCount).toBe(scenario === 'collapsed' ? 6 : 4);
        expect(table.errorState).toMatchObject({ human: 'Niet alle rijen konden worden geladen. Probeer opnieuw.' });
        expect(fetch).toHaveBeenCalledTimes(4);
        table.destroy();
    });

    test.each(['early', 'late search', 'late collapsed', 'late undercount'])('checks for more grouped orders when a page ends at the original count (%s)', async (scenario) => {
        const late = scenario !== 'early';
        const orders = Array.from({ length: 21 }, (_, i) => ({ id: String(i) }));
        let release!: (count: number) => void;
        const delayed = new Promise<number>((resolve) => {
            release = resolve;
        });
        const matchingCount = vi.fn<() => Promise<number>>().mockResolvedValue(21).mockReturnValueOnce(late ? delayed : Promise.resolve(20));
        const fetchCount: ObjectFetcher<Item>['fetchCount'] = request => late && !request.search && !request.filter ? Promise.resolve(30) : matchingCount();
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>(async (request) => {
            const cursor = request.pageFilter;
            const start = cursor && typeof cursor === 'object' && 'start' in cursor ? Number(cursor.start) : 0;
            const results = orders.slice(start, start + request.limit);
            const next = results.length === request.limit
                ? new LimitedFilteredRequest({ limit: request.limit, pageFilter: { start: start + request.limit } })
                : undefined;
            return { results, next };
        });
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount } });
        table.minimumLimit = 10;
        table.limit = 10;
        table.searchQuery = scenario === 'late search' ? 'Anne' : '';
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        if (scenario === 'late collapsed' || scenario === 'late undercount') {
            table.setCollapsedFilter({ $not: { status: 'old' } });
        }
        table.delayFetchUntil = null;
        table.setVisible(0, 19);
        await flushPromises();
        if (late) {
            expect(table.objects).toHaveLength(20);
            expect(table.visibleCount).toBeNull();
            release(scenario === 'late undercount' ? 19 : 20);
            await flushPromises();
        }
        expect(table.visibleCount).toBe(21);
        table.setVisible(0, 20);
        await flushPromises();
        expect(table.objects).toEqual(orders);
        expect(table.errorState).toBeNull();
        table.destroy();
    });

    test('recovers when the first grouped page is shorter than its count', async () => {
        const orders = [{ id: 'a' }, { id: 'b' }];
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>()
            .mockResolvedValueOnce({ results: orders.slice(0, 1) })
            .mockResolvedValue({ results: orders });
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount: async () => 2 } });
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 1);
        await flushPromises();
        expect(table.totalFilteredCount).toBe(2);
        expect(table.objects).toEqual(orders);
        expect(table.errorState).toBeNull();
        table.destroy();
    });

    test.each([false, true])('reloads grouped rows if a page contains more orders than counted (late count: %s)', async (late) => {
        const orders = Array.from({ length: 13 }, (_, i) => ({ id: String(i) }));
        let release!: (count: number) => void;
        const delayed = new Promise<number>((resolve) => {
            release = resolve;
        });
        const fetchCount = vi.fn<ObjectFetcher<Item>['fetchCount']>()
            .mockResolvedValue(13)
            .mockReturnValueOnce(late ? delayed : Promise.resolve(12));
        let page = 0;
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>(async () => {
            page++;
            return page % 2 === 1
                ? { results: orders.slice(0, 10), next: new LimitedFilteredRequest({ limit: 10 }) }
                : { results: orders.slice(10) };
        });
        const table = new TableObjectFetcher<Item>({ objectFetcher: { fetch, fetchCount } });
        table.minimumLimit = 10;
        table.limit = 10;
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 12);
        await flushPromises();
        if (late) {
            expect(fetch).toHaveBeenCalledTimes(2);
            release(12);
            await flushPromises();
        }
        expect(table.totalFilteredCount).toBe(13);
        expect(table.totalCount).toBe(13);
        expect(table.objects).toEqual(orders);
        expect(table.errorState).toBeNull();
        expect(fetchCount).toHaveBeenCalledTimes(2);
        table.destroy();
    });

    test.each([true, false])('refreshes the unfiltered total when switching views with the same filtered count (from list: %s)', async (fromList) => {
        let total = 2;
        const filter = { active: true };
        const table = new TableObjectFetcher<Item>({
            objectFetcher: {
                fetchCount: async request => request.filter ? (request.filter === filter ? 1 : 0) : total,
                fetch: async (_request, options) => {
                    if (!options?.uncollapsedQuery) {
                        return { results: [{ id: 'a' }] };
                    }
                    const version = total;
                    return { results: [], isCurrent: async () => total === version };
                },
            },
        });
        async function showView(list: boolean) {
            table.setSort([{ key: 'number', order: ASC }], list ? { column, direction: ASC } : null);
            table.setCollapsedFilter(list ? { $not: { status: 'a' } } : null);
            table.delayFetchUntil = null;
            await table.fetchIfNeeded();
            await flushPromises();
        }

        table.baseFilter = filter;
        table.currentEndIndex = 1;
        await showView(fromList);
        expect(table.totalCount).toBe(2);
        expect(table.visibleCount).toBe(fromList ? 0 : 1);

        total++;
        await showView(!fromList);
        expect(table.objects).toEqual(fromList ? [{ id: 'a' }] : []);
        expect(table.visibleCount).toBe(fromList ? 1 : 0);
        expect(table.totalFilteredCount).toBe(1);
        expect(table.totalCount).toBe(3);
        table.destroy();
    });

    test('only active list grouping reaches the query and changing direction resets pagination', async () => {
        const scope = effectScope();
        const flags = reactive<string[]>([]);
        const app = createApp({});
        app.provide('$context', { platform: { config: { featureFlags: flags } }, organization: null });
        const preferences = scope.run(() => app.runWithContext(() => useTableViewPreferences('sort-test', [column], ref(true), false)))!;
        const row = [{ key: 'number', order: DESC }];
        const requests: SortList[] = [];
        const table = new TableObjectFetcher<Item>({
            objectFetcher: {
                extendSort: sort => assertSort(sort, [{ key: 'id', order: sort.at(-1)?.order }]),
                fetchCount: async () => 1,
                fetch: async (request) => {
                    requests.push(request.sort);
                    return { results: [{ id: '1' }] };
                },
            },
        });

        async function query() {
            table.setSort(row, preferences.grouping.value);
            table.delayFetchUntil = null;
            table.currentEndIndex = 1;
            await table.fetchIfNeeded();
        }

        try {
            await query();
            flags.push('table-list-view');
            await flushPromises();
            preferences.setGrouping({ column, direction: ASC });
            await query();
            const generation = table._clearIndex;
            table.setSort(row, preferences.grouping.value);
            expect(table._clearIndex).toBe(generation);
            preferences.setGrouping({ column, direction: DESC });
            await query();
            flags.pop();
            await query();

            const ungrouped = [{ key: 'number', order: DESC }, { key: 'id', order: DESC }];
            expect(requests).toEqual([
                ungrouped,
                [{ key: 'status', order: ASC }, ...ungrouped],
                [{ key: 'status', order: DESC }, ...ungrouped],
                ungrouped,
            ]);
            expect(row).toEqual([{ key: 'number', order: DESC }]);
        } finally {
            table.destroy();
            scope.stop();
        }
    });

    test('only adds a group to a single row field before extending the sort', () => {
        const grouping = { column, direction: ASC };
        const row = [{ key: 'number', order: DESC }];
        const id = { key: 'id', order: DESC };
        const plain = new Column<Item, string>({ name: 'name', getValue: item => item.id });

        expect(getTableSort([], grouping)).toEqual([]);
        expect(getTableSort([id], grouping)).toEqual([id]);
        expect(getTableSort([...row, id], grouping)).toEqual([...row, id]);
        expect(getTableSort(row, { column: plain, direction: ASC })).toEqual(row);
        expect(getTableSort(row, null)).toEqual(row);
    });

    test('passes identical group and row sorts to extendSort before appending the id', async () => {
        const status = { key: 'status', order: DESC };
        const extendSort = vi.fn((sort: SortList) => assertSort(sort, [{ key: 'id' }]));
        const fetch = vi.fn<ObjectFetcher<Item>['fetch']>().mockResolvedValue({ results: [{ id: '1' }] });
        const table = new TableObjectFetcher<Item>({
            objectFetcher: { extendSort, fetch, fetchCount: async () => 1 },
        });

        try {
            table.setSort([status], { column, direction: DESC });
            table.delayFetchUntil = null;
            table.currentEndIndex = 1;
            await table.fetchIfNeeded();

            expect(extendSort).toHaveBeenCalledExactlyOnceWith([status, status]);
            expect(fetch.mock.calls[0][0].sort).toEqual([status, status, { key: 'id', order: DESC }]);
        } finally {
            table.destroy();
        }
    });

    test('keeps the group direction first even when sorting rows on the same column', () => {
        const { objectFetcher } = controllableFetcher();
        const table = new TableObjectFetcher<Item>({ objectFetcher });
        const row = [{ key: 'status', order: DESC }];
        table.setSort(row, { column, direction: ASC });
        expect(table.sort).toEqual([{ key: 'status', order: ASC }, ...row]);
        table.setSort(row);
        expect(table.sort).toEqual(row);
        table.destroy();
    });
});
