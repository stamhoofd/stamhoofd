import { SimpleError } from '@stamhoofd/common-errors';
import { LimitedFilteredRequest } from '@stamhoofd/structures';
import { AttendanceChange, AttendanceResult, EventAttendance, EventAttendanceList, EventAttendanceResults } from '@stamhoofd/structures/attendance/Attendance.js';
import { beforeEach, expect, test, vi } from 'vitest';
import { useAttendanceComparison } from './useAttendanceComparison.ts';

const request = vi.hoisted(() => vi.fn());
vi.mock('#hooks/useContext.ts', () => ({ useContext: () => ({ value: { authenticatedServer: { request } } }) }));
vi.mock('#hooks/networking/useRequestOwner.ts', () => ({ useRequestOwner: () => ({}) }));

const next = new LimitedFilteredRequest({ filter: null, pageFilter: { id: 'next' }, limit: 40 });
const respond = (ids: string[], page?: LimitedFilteredRequest) => ({ data: { results: ids.map(id => EventAttendanceResults.create({ id, startDate: new Date(), endDate: new Date() })), next: page } });
const getPages = () => request.mock.calls.map(([{ body }]) => body.page.pageFilter);

beforeEach(() => {
    request.mockReset();
});

test('loads the next page once, and stops at the last one', async () => {
    const { events, loadMore, reset } = useAttendanceComparison(['amira']);
    request.mockResolvedValueOnce(respond(['a', 'b'], next)).mockResolvedValueOnce(respond(['c']));
    await reset(null);
    await Promise.all([loadMore(), loadMore()]);
    await loadMore();
    expect(events.value.map(e => e.id)).toEqual(['a', 'b', 'c']);
    expect(getPages()).toEqual([null, { id: 'next' }]);
});

test('loads all pages for an export, without changing what is shown', async () => {
    const { events, fetchAll } = useAttendanceComparison(['amira']);
    request.mockResolvedValueOnce(respond(['a', 'b'], next)).mockResolvedValueOnce(respond(['c']));
    expect((await fetchAll(null)).map(e => e.id)).toEqual(['a', 'b', 'c']);
    expect(getPages()).toEqual([null, { id: 'next' }]);
    expect(events.value).toEqual([]);
});

test('ignores what still arrives for the previous filter', async () => {
    const { events, reset } = useAttendanceComparison(['amira']);
    let finish = (_: unknown) => {};
    request.mockReturnValueOnce(new Promise((resolve) => {
        finish = resolve;
    })).mockResolvedValueOnce(respond(['new']));
    const old = reset({ name: 'old' });
    await reset({ name: 'new' });
    finish(respond(['old'], next));
    await old;
    expect(events.value.map(e => e.id)).toEqual(['new']);
    expect(request).toHaveBeenCalledTimes(2);
});

test('does not keep trying after an error, until the filter changes', async () => {
    const { events, error, loadMore, reset } = useAttendanceComparison(['amira']);
    request.mockRejectedValueOnce(new SimpleError({ code: 'invalid_filter', message: 'Ongeldig' })).mockResolvedValueOnce(respond(['a']));
    await reset({ name: 'wrong' });
    await loadMore();
    expect(error.value?.message).toBe('Ongeldig');
    expect(request).toHaveBeenCalledOnce();

    await reset(null);
    expect(error.value).toBeNull();
    expect(events.value.map(e => e.id)).toEqual(['a']);
});

const { Absent, Excused, Present } = AttendanceResult;
const createEvent = (id: string) => EventAttendanceResults.create({ id, startDate: new Date(), endDate: new Date(), results: new Map([['amira', Absent], ['bram', Absent]]), reasons: new Map([['bram', 'Ziek']]) });
const saved = (...attendances: { id: string; result?: AttendanceResult; reason?: string }[]) => ({ data: EventAttendanceList.create({ attendances: attendances.map(a => EventAttendance.create(a)) }) });

async function initChanges() {
    const comparison = useAttendanceComparison(['amira', 'bram']);
    request.mockResolvedValueOnce({ data: { results: [createEvent('a'), createEvent('b')] } });
    await comparison.reset(null);
    const get = () => comparison.events.value.map(({ results, reasons }) => [results.get('amira'), reasons.get('amira'), results.get('bram'), reasons.get('bram')]);
    const setAmira = async (result: AttendanceResult) => await comparison.change('a', AttendanceChange.create({ memberId: 'amira', result }));
    return { ...comparison, get, setAmira };
}

test('shows a change once it is saved, only for that member and event', async () => {
    const { get, setAmira } = await initChanges();
    request.mockRejectedValueOnce(new SimpleError({ code: 'network', message: 'Geen verbinding' }));
    await expect(setAmira(Excused)).rejects.toThrow('Geen verbinding');
    expect(get()[0]).toEqual([Absent, undefined, Absent, 'Ziek']);

    request.mockResolvedValueOnce(saved({ id: 'amira', result: Excused, reason: 'Op kamp' }));
    expect(await setAmira(Excused)).toBe(true);
    expect(get()).toEqual([[Excused, 'Op kamp', Absent, 'Ziek'], [Absent, undefined, Absent, 'Ziek']]);
});

test.each([true, false])('sends a choice again when nobody knows whether it was saved (loads again: %s)', async (canLoad) => {
    const { get, setAmira } = await initChanges();
    const timeout = new SimpleError({ code: 'network_timeout', message: 'Timeout' });
    request.mockRejectedValueOnce(timeout);
    const event = createEvent('a');
    event.results.set('amira', Present);
    if (canLoad) {
        request.mockResolvedValueOnce({ data: { results: [event] } });
    } else {
        request.mockRejectedValueOnce(timeout);
    }
    await expect(setAmira(Present)).rejects.toThrow('Timeout');
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));
    expect(request.mock.calls[2][0]).toMatchObject({ shouldRetry: false, body: { page: { filter: { id: 'a' } } } });
    await vi.waitFor(() => expect(get()[0][0]).toBe(canLoad ? Present : Absent));

    request.mockResolvedValueOnce(saved({ id: 'amira', result: Absent }));
    expect(await setAmira(Absent)).toBe(true);
    expect(get()[0][0]).toBe(Absent);
    // Known again, so nothing to save
    expect(await setAmira(Absent)).toBe(false);
});

test.each([[[]], [[{ id: 'chris', result: Absent }]]])('shows the results of everyone when they were recorded again (others: %j)', async (others) => {
    const { get, setAmira } = await initChanges();
    const { data } = saved({ id: 'amira', result: Present }, ...others);
    request.mockResolvedValueOnce({ data: EventAttendanceList.create({ ...data, isEveryone: true }) });
    await setAmira(Present);
    expect(get()[0]).toEqual([Present, undefined, undefined, undefined]);
});

test('saves one change at a time, so changing back during a save is not lost', async () => {
    const { get, setAmira } = await initChanges();
    let finish = (_: unknown) => {};
    request.mockReturnValueOnce(new Promise((resolve) => {
        finish = resolve;
    })).mockResolvedValueOnce(saved({ id: 'amira', result: Absent }));
    const first = setAmira(Present);
    const second = setAmira(Absent);
    await new Promise(resolve => setTimeout(resolve));
    expect(request).toHaveBeenCalledTimes(2);

    finish(saved({ id: 'amira', result: Present }));
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(get()[0][0]).toBe(Absent);
    // Nothing to save
    expect(await setAmira(Absent)).toBe(false);
    expect(request).toHaveBeenCalledTimes(3);
});

test('refreshes everything that was loaded, and keeps showing it in the meantime', async () => {
    const { events, next: nextPage, reset, loadMore, refresh } = useAttendanceComparison(['amira']);
    request.mockResolvedValueOnce(respond(['a'], next)).mockResolvedValueOnce(respond(['b'], next));
    await reset(null);
    await loadMore();

    let finish = (_: unknown) => {};
    request.mockReturnValueOnce(new Promise((resolve) => {
        finish = resolve;
    })).mockResolvedValueOnce(respond(['new'], next));
    const refreshing = refresh();
    await new Promise(resolve => setTimeout(resolve));
    expect(events.value.map(e => e.id)).toEqual(['a', 'b']);
    finish(respond(['a'], next));
    await refreshing;
    expect(events.value.map(e => e.id)).toEqual(['a', 'new']);
    expect(nextPage.value).toBe(next);
});

test('loads the next page after refreshing, when someone scrolled to the end in the meantime', async () => {
    const { events, reset, loadMore, refresh } = useAttendanceComparison(['amira']);
    request.mockResolvedValueOnce(respond(['a'], next));
    await reset(null);

    let finish = (_: unknown) => {};
    request.mockReturnValueOnce(new Promise((resolve) => {
        finish = resolve;
    })).mockResolvedValueOnce(respond(['b']));
    const refreshing = refresh();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await loadMore();
    expect(request).toHaveBeenCalledTimes(2);
    finish(respond(['a'], next));
    await refreshing;
    expect(events.value.map(e => e.id)).toEqual(['a', 'b']);
});

test('loads again when the filter changed during a save', async () => {
    const { get, reset, change } = await initChanges();
    let finish = (_: unknown) => {};
    request.mockReturnValueOnce(new Promise((resolve) => {
        finish = resolve;
    })).mockReturnValueOnce(new Promise(() => {}));
    const saving = change('a', AttendanceChange.create({ memberId: 'amira', result: Present }));
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    void reset({ name: 'new' });
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));

    const event = createEvent('a');
    event.results.set('amira', Present);
    request.mockResolvedValueOnce({ data: { results: [event] } });
    finish(saved({ id: 'amira', result: Present }));
    await saving;
    await vi.waitFor(() => expect(get()).toEqual([[Present, undefined, Absent, 'Ziek']]));
});

test('a change that is saved while the next page loads stays', async () => {
    const { get, setAmira, loadMore, next: nextPage } = await initChanges();
    nextPage.value = next;
    let finish = (_: unknown) => {};
    request.mockReturnValueOnce(new Promise((resolve) => {
        finish = resolve;
    })).mockResolvedValueOnce(saved({ id: 'amira', result: Excused }));
    const loading = loadMore();
    await setAmira(Excused);
    finish(respond(['c']));
    await loading;
    expect(get().map(([amira]) => amira)).toEqual([Excused, Absent, undefined]);
});
