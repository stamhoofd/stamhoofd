import { SimpleError } from '@stamhoofd/common-errors';
import type { SortList } from '@stamhoofd/structures';
import { assertSort, LimitedFilteredRequest, SortItemDirection } from '@stamhoofd/structures';
import { flushPromises } from '@vue/test-utils';
import { createApp, effectScope, reactive, ref } from 'vue';
import { Column } from '#tables/classes/Column';
import { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import { afterEach, describe, expect, test, vi } from 'vitest';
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

    test('the search query is trimmed', () => {
        const { objectFetcher } = controllableFetcher();
        const fetcher = new TableObjectFetcher<Item>({ objectFetcher });

        fetcher.setSearchQuery('  abc ');
        expect(fetcher.searchQuery).toBe('abc');
        fetcher.destroy();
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

    test.each([false, true])('checks short grouped pages when both counts arrive late (filtered: %s)', async (filtered) => {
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
                fetchCount: request => filtered && !request.search ? Promise.resolve(6) : new Promise<number>(resolve => counts.push(resolve)),
            },
        });
        table.minimumLimit = 2;
        table.limit = 2;
        table.searchQuery = filtered ? 'Lotte' : '';
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 3);
        await flushPromises();
        expect(fetch).toHaveBeenCalledTimes(2);
        counts[0](4);
        await flushPromises();
        expect(fetch).toHaveBeenCalledTimes(4);
        counts[1](4);
        await flushPromises();
        expect(table.totalFilteredCount).toBe(4);
        expect(table.errorState).toMatchObject({ human: 'Niet alle rijen konden worden geladen. Probeer opnieuw.' });
        expect(fetch).toHaveBeenCalledTimes(4);
        table.destroy();
    });

    test.each([false, true])('checks for more grouped orders when a page ends at the original count (late filtered count: %s)', async (late) => {
        const orders = Array.from({ length: 21 }, (_, i) => ({ id: String(i) }));
        let release!: (count: number) => void;
        const delayed = new Promise<number>((resolve) => {
            release = resolve;
        });
        const matchingCount = vi.fn<() => Promise<number>>().mockResolvedValue(21).mockReturnValueOnce(late ? delayed : Promise.resolve(20));
        const fetchCount: ObjectFetcher<Item>['fetchCount'] = request => late && !request.search ? Promise.resolve(30) : matchingCount();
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
        table.searchQuery = late ? 'Anne' : '';
        table.setSort([{ key: 'number', order: DESC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 19);
        await flushPromises();
        if (late) {
            expect(table.objects).toHaveLength(20);
            expect(table.totalFilteredCount).toBeNull();
            release(20);
            await flushPromises();
        }
        expect(table.totalFilteredCount).toBe(21);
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

    test('only active list grouping reaches the query and changing direction resets pagination', async () => {
        const scope = effectScope();
        const flags = reactive<string[]>([]);
        const app = createApp({});
        app.provide('$context', { platform: { config: { featureFlags: flags } }, organization: null });
        const preferences = scope.run(() => app.runWithContext(() => useTableViewPreferences('sort-test', [column], ref(true), {})))!;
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
