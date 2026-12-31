import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import type { StamhoofdFilter, PaginatedResponse } from '@stamhoofd/structures';
import { LimitedFilteredRequest, PaginatedResponseDecoder } from '@stamhoofd/structures';
import type { AttendanceChange } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceChanges, CompareAttendancesRequest, EventAttendanceList, EventAttendanceResults } from '@stamhoofd/structures/attendance/Attendance.js';
import { shallowRef } from 'vue';
import { changeAttendanceTimeout } from './useEventAttendances.ts';

/** Loads the events with the recorded attendance of some members, one page at a time. */
export function useAttendanceComparison(memberIds: string[]) {
    const context = useContext();
    const owner = useRequestOwner();
    // Choosing another filter does not stop an export
    const exportOwner = useRequestOwner();
    // Thousands of results: not deeply reactive
    const events = shallowRef<EventAttendanceResults[]>([]);
    const next = shallowRef<LimitedFilteredRequest | null>(null);
    const error = shallowRef<Error | null>(null);
    let first: LimitedFilteredRequest | null = null;
    /** The last started load: an older one no longer changes anything. */
    let loading: object | null = null;
    /** Someone scrolled to the end while something else was loading. */
    let needsMore = false;
    /** Changes are saved one by one, so the last choice for a member always wins. */
    let queue: Promise<unknown> = Promise.resolve();
    /** Changes without an answer of the server, by event and member id: they can be saved, so what we show can be wrong. */
    const unsure = new Set<string>();

    function enqueue<T>(task: () => Promise<T>): Promise<T> {
        const promise = queue.then(task);
        queue = promise.catch(() => {});
        return promise;
    }

    async function reset(filter: StamhoofdFilter | null) {
        Request.cancelAll(owner);
        loading = null;
        error.value = null;
        events.value = [];
        first = new LimitedFilteredRequest({ filter, limit: 40 });
        next.value = first;
        await loadMore();
    }

    async function loadMore() {
        if (loading) {
            needsMore = true;
        } else if (next.value && !error.value) {
            await load(next.value, 1);
        }
    }

    /** Loads the same events again, and keeps showing the current ones in the meantime. */
    async function refresh() {
        await enqueue(async () => {
            if (first && !error.value) {
                // Replaces the page that is being loaded now
                await load(first, Math.max(1, events.value.length + (loading ? 1 : 0)), { replace: true });
            }
        });
        if (needsMore && !loading) {
            // The number of events can stay the same, so the table does not ask again
            await loadMore();
        }
    }

    async function requestPage(page: LimitedFilteredRequest, owner: object, options: { shouldRetry?: boolean; timeout?: number } = {}): Promise<PaginatedResponse<EventAttendanceResults[], LimitedFilteredRequest>> {
        const { data } = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/organization/members/attendances',
            body: CompareAttendancesRequest.create({ memberIds, page }),
            decoder: new PaginatedResponseDecoder(new ArrayDecoder(EventAttendanceResults as Decoder<EventAttendanceResults>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
            shouldRetry: true,
            owner,
            ...options,
        });
        return data;
    }

    /** All events for an export, without changing what is shown. */
    async function fetchAll(filter: StamhoofdFilter | null): Promise<EventAttendanceResults[]> {
        const all: EventAttendanceResults[] = [];
        let page: LimitedFilteredRequest | null = new LimitedFilteredRequest({ filter, limit: 100 });
        while (page) {
            const data = await requestPage(page, exportOwner);
            all.push(...data.results);
            page = data.next ?? null;
        }
        return all;
    }

    /** Loads pages until there are at least this many events. Adds them, or replaces what is there. */
    async function load(page: LimitedFilteredRequest | null, minimum: number, { replace = false } = {}) {
        let loaded: EventAttendanceResults[] = [];
        const current = {};
        loading = current;
        needsMore = false;
        try {
            while (page && loaded.length < minimum) {
                const data = await requestPage(page, owner);
                if (loading !== current) {
                    return;
                }
                loaded = [...loaded, ...data.results];
                page = data.next ?? null;
            }
            // Not what was there when it started: a result can be changed in the meantime
            events.value = replace ? loaded : [...events.value, ...loaded];
            next.value = page;
        } catch (e) {
            if (loading === current) {
                error.value = e as Error;
            }
        } finally {
            if (loading === current) {
                loading = null;
            }
        }
    }

    /** Shows what is really saved for one event. Only tries once, because the next change waits for it. */
    async function refreshEvent(eventId: string) {
        await enqueue(async () => {
            const { results } = await requestPage(new LimitedFilteredRequest({ filter: { id: eventId }, limit: 1 }), owner, { shouldRetry: false, timeout: changeAttendanceTimeout });
            events.value = events.value.map(event => results.find(r => r.id === event.id) ?? event);
        }).catch(() => {
            // Still no connection: the next choice is sent anyway
        });
    }

    /** Changes the result or reason of one member, and shows it once it is saved. False when they already had that result. */
    async function change(eventId: string, change: AttendanceChange): Promise<boolean> {
        return await enqueue(async () => {
            const key = `${eventId}-${change.memberId}`;
            if (change.result && !unsure.has(key) && events.value.find(e => e.id === eventId)?.results.get(change.memberId) === change.result) {
                return false;
            }
            const { data } = await context.value.authenticatedServer.request({
                method: 'PATCH',
                path: `/organization/events/${eventId}/attendances`,
                body: AttendanceChanges.create({ changes: [change] }),
                timeout: changeAttendanceTimeout,
                decoder: EventAttendanceList as Decoder<EventAttendanceList>,
                shouldRetry: false,
            }).catch((e) => {
                if (Request.isNetworkError(e)) {
                    unsure.add(key);
                    void refreshEvent(eventId);
                }
                throw e;
            });
            unsure.delete(key);
            if (!events.value.some(e => e.id === eventId)) {
                // The filter changed in the meantime: what is loading now can be from before this change
                void refresh();
            }
            events.value = events.value.map(event => event.id === eventId ? applyChanges(event, data) : event);
            return true;
        });
    }

    return { events, next, error, reset, loadMore, refresh, change, fetchAll };
}

/** An event where nobody is present anymore stays until everything loads again, so a wrong click can be corrected. */
function applyChanges(event: EventAttendanceResults, { attendances, isEveryone }: EventAttendanceList) {
    // Everyone is recorded again when someone is present after nobody was: then who is not in the list has no result anymore
    const results = new Map(isEveryone ? [] : event.results);
    const reasons = new Map(isEveryone ? [] : event.reasons);
    for (const { id, result, reason } of attendances) {
        results.delete(id);
        reasons.delete(id);
        if (result) {
            results.set(id, result);
        }
        if (result && reason) {
            reasons.set(id, reason);
        }
    }
    return EventAttendanceResults.create({ ...event, results, reasons });
}
