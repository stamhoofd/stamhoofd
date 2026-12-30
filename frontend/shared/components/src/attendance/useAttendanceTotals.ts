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
    const totals = shallowRef<Map<string, AttendanceTotals> | null>(null);
    const error = shallowRef<Error | null>(null);

    let loadedFilter: string | null = null;

    async function load(filter: StamhoofdFilter | null) {
        Request.cancelAll(owner);
        const key = JSON.stringify(filter);
        if (key !== loadedFilter) {
            // The totals for the same filter stay visible until the new ones are loaded
            totals.value = null;
            loadedFilter = key;
        }
        error.value = null;
        try {
            const { data } = await context.value.authenticatedServer.request({
                method: 'POST',
                path: '/organization/members/attendance-totals',
                body: AttendanceTotalsRequest.create({ memberIds, request: new CountFilteredRequest({ filter }) }),
                decoder: new ArrayDecoder(AttendanceTotals as Decoder<AttendanceTotals>),
                shouldRetry: true,
                owner,
            });
            totals.value = new Map(data.map(total => [total.id, total]));
        } catch (e) {
            if (!Request.isAbortError(e as Error)) {
                error.value = e as Error;
            }
        }
    }

    return { totals, error, load };
}
