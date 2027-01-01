import { reportBrowserException } from '#errors/reportCaughtException.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import { useGlobalEventListener } from '#hooks/useGlobalEventListener.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import type { Ref } from 'vue';
import { ref, watch } from 'vue';

/** Sent with an OwnAttendancesChange, after the user answered or opened that event. */
export const ownAttendancesChanged = 'own-attendances-changed';

/** Everyone who can answer for the event: empty when nobody can anymore. */
export type OwnAttendancesChange = { eventId: string; attendances: OwnAttendance[] };

/**
 * Whether the members of the current user are coming to the upcoming events.
 *
 * @param isEnabled whether one of the organizations of the user has attendance
 */
export function useOwnAttendances(isEnabled: Ref<boolean>): Ref<OwnAttendance[]> {
    const context = useContext();
    const owner = useRequestOwner();
    const attendances = ref([]) as Ref<OwnAttendance[]>;
    const changedEvents = new Set<string>();

    async function load() {
        if (!isEnabled.value) {
            return;
        }
        changedEvents.clear();
        try {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/user/attendances',
                decoder: new ArrayDecoder(OwnAttendance as Decoder<OwnAttendance>),
                shouldRetry: false,
                owner,
            });
            // An event that was opened in the meantime is newer
            attendances.value = [
                ...response.data.filter(a => !changedEvents.has(a.eventId)),
                ...attendances.value.filter(a => changedEvents.has(a.eventId)),
            ];
        } catch (error) {
            // The list of events works without it
            if (!Request.isNetworkError(error)) {
                reportBrowserException('browser.attendance.own', error);
            }
        }
    }

    // The organizations of the user can change after loading
    watch(isEnabled, load, { immediate: true });
    // Someone who registered can answer for more events
    useGlobalEventListener('members-added', load);

    useGlobalEventListener<OwnAttendancesChange>(ownAttendancesChanged, ({ eventId, attendances: changed }) => {
        changedEvents.add(eventId);
        attendances.value = [...attendances.value.filter(a => a.eventId !== eventId), ...changed];
    });

    return attendances;
}
