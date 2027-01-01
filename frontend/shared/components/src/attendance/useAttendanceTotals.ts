import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { CountFilteredRequest } from '@stamhoofd/structures';
import { AttendanceTotals, AttendanceTotalsRequest } from '@stamhoofd/structures/attendance/Attendance.js';
import { shallowRef } from 'vue';

/** Loads how often every member was present, by member id. Members without access are missing. Null while loading. */
export function useAttendanceTotals(memberIds: string[]) {
    const context = useContext();
    const owner = useRequestOwner();
    // Choosing another filter does not stop an export
    const exportOwner = useRequestOwner();
    const totals = shallowRef<Map<string, AttendanceTotals> | null>(null);
    const error = shallowRef<Error | null>(null);

    let loadedFilter: string | null = null;
    /** The last started load: an older one no longer changes anything, also when it is cancelled while it waits to try again. */
    let loading: object | null = null;

    async function load(filter: StamhoofdFilter | null) {
        Request.cancelAll(owner);
        const current = {};
        loading = current;
        const key = JSON.stringify(filter);
        if (key !== loadedFilter) {
            // The totals for the same filter stay visible until the new ones are loaded
            totals.value = null;
            loadedFilter = key;
        }
        error.value = null;
        try {
            const loaded = await request(filter, owner);
            if (loading === current) {
                totals.value = loaded;
            }
        } catch (e) {
            if (loading === current && !Request.isAbortError(e as Error)) {
                error.value = e as Error;
            }
        }
    }

    async function request(filter: StamhoofdFilter | null, owner: object) {
        const { data } = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/organization/members/attendance-totals',
            body: AttendanceTotalsRequest.create({ memberIds, request: new CountFilteredRequest({ filter }) }),
            decoder: new ArrayDecoder(AttendanceTotals as Decoder<AttendanceTotals>),
            shouldRetry: true,
            owner,
        });
        return new Map(data.map(total => [total.id, total]));
    }

    /** For an export, without changing what is shown. */
    async function fetchTotals(filter: StamhoofdFilter | null) {
        return await request(filter, exportOwner);
    }

    return { totals, error, load, fetchTotals };
}
