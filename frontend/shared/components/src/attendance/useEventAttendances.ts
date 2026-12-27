import { useContext } from '#hooks/useContext.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Event } from '@stamhoofd/structures';
import type { AttendanceChange, EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceResult, EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import { reactive } from 'vue';

/** The server of the organization of an event: in a platform, an administrator or member can open events of others. */
export function getEventServer(context: SessionContext, event: Event) {
    return STAMHOOFD.userMode === 'platform' ? context.getAuthenticatedServerForOrganization(event.organizationId) : context.authenticatedServer;
}

/** The attendance of one event, shared by the views of an administrator so they always show the same. */
export class EventAttendances {
    list: EventAttendanceList | null = null;
    private loadedAt = 0;
    private loading: Promise<EventAttendanceList> | null = null;

    constructor(private readonly context: SessionContext, readonly event: Event) {}

    get attendances(): EventAttendance[] {
        return this.list?.attendances ?? [];
    }

    /** At least one member is recorded as present. From then on, only the results count. */
    get isTaken() {
        return this.list?.isTaken ?? false;
    }

    /** Who is coming, or who was there once that is recorded. */
    get attendees() {
        return this.attendances.filter(a => this.isTaken ? a.result === AttendanceResult.Present : a.answer === AttendanceAnswer.Present);
    }

    /** Loads the list again, unless it is younger than maxAge (in milliseconds). */
    async load({ maxAge = 0, owner }: { maxAge?: number; owner?: object } = {}): Promise<EventAttendanceList> {
        if (this.loading) {
            return await this.loading;
        }
        if (this.list && Date.now() - this.loadedAt < maxAge) {
            return this.list;
        }
        this.loading = this.request(owner);
        try {
            return await this.loading;
        } finally {
            this.loading = null;
        }
    }

    private async request(owner?: object) {
        const response = await getEventServer(this.context, this.event).request({
            method: 'GET',
            path: `/organization/events/${this.event.id}/attendances`,
            decoder: EventAttendanceList as Decoder<EventAttendanceList>,
            shouldRetry: false,
            owner,
        });
        this.list = response.data;
        this.loadedAt = Date.now();
        return response.data;
    }

    /** Only sends the changes, so administrators who record at the same time don't overwrite each other. */
    async change(changes: AttendanceChange[], { owner }: { owner?: object } = {}) {
        const response = await getEventServer(this.context, this.event).request({
            method: 'PATCH',
            path: `/organization/events/${this.event.id}/attendances`,
            body: changes,
            decoder: EventAttendanceList as Decoder<EventAttendanceList>,
            shouldRetry: false,
            owner,
        });
        const changed = new Map(response.data.attendances.map(a => [a.id, a]));
        if (this.list) {
            this.list.attendances = this.list.attendances.map(a => changed.get(a.id) ?? a);
        }
    }
}

export function useEventAttendances(event: Event): EventAttendances {
    const context = useContext();
    return reactive(new EventAttendances(context.value, event)) as EventAttendances;
}
