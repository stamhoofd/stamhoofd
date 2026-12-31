import { useContext } from '#hooks/useContext.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Event } from '@stamhoofd/structures';
import type { EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceChange, AttendanceChanges, AttendanceResult, EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import { reactive } from 'vue';

/** The server of the organization of an event: in a platform, an administrator or member can open events of others. */
export function getEventServer(context: SessionContext, event: Event) {
    return STAMHOOFD.userMode === 'platform' ? context.getAuthenticatedServerForOrganization(event.organizationId) : context.authenticatedServer;
}

/** Changes wait for each other, so a connection that doesn't answer may not keep them waiting for minutes (in milliseconds). */
export const changeAttendanceTimeout = 15_000;

/** The attendance of one event, shared by the views of an administrator so they always show the same. */
export class EventAttendances {
    list: EventAttendanceList | null = null;
    private loadedAt = 0;
    private loading: Promise<EventAttendanceList> | null = null;
    /** Changed since the last request for the whole list started, which can have read them just before. */
    private readonly recentChanges = new Map<string, EventAttendance>();
    /** Who left the list by such a change. */
    private readonly recentlyRemoved = new Set<string>();
    private recentIsTaken: boolean | null = null;
    /** The recent changes have everyone, so who is not in it is no longer in the list. */
    private hasRecentEveryone = false;
    /** The administrator can open the event, but none of its members. */
    isForbidden = false;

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

    /** Loads the list again, unless it is younger than maxAge (in milliseconds). Views share a request, so closing one of them doesn't cancel it. */
    async load({ maxAge = 0 }: { maxAge?: number } = {}): Promise<EventAttendanceList> {
        if (this.loading) {
            return await this.loading;
        }
        if (this.list && Date.now() - this.loadedAt < maxAge) {
            return this.list;
        }
        this.loading = this.request();
        try {
            const list = await this.loading;
            this.isForbidden = false;
            return list;
        } catch (error) {
            if ((isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('permission_denied')) {
                this.isForbidden = true;
            }
            throw error;
        } finally {
            this.loading = null;
        }
    }

    private async request() {
        this.recentChanges.clear();
        this.recentlyRemoved.clear();
        this.recentIsTaken = null;
        this.hasRecentEveryone = false;
        const response = await getEventServer(this.context, this.event).request({
            method: 'GET',
            path: `/organization/events/${this.event.id}/attendances`,
            decoder: EventAttendanceList as Decoder<EventAttendanceList>,
            shouldRetry: false,
        });
        const list = response.data;
        list.attendances = this.hasRecentEveryone
            ? [...this.recentChanges.values()]
            : list.attendances.filter(a => !this.recentlyRemoved.has(a.id)).map(a => this.recentChanges.get(a.id) ?? a);
        list.isTaken = this.recentIsTaken ?? list.isTaken;
        this.list = list;
        this.loadedAt = Date.now();
        return list;
    }

    /**
     * Only sends the changes, so administrators who record at the same time don't overwrite each other.
     *
     * @param options.recordEveryone also record who has no result yet as absent or excused
     */
    async change(changes: AttendanceChange[], { recordEveryone = false, owner }: { recordEveryone?: boolean; owner?: object } = {}) {
        const response = await getEventServer(this.context, this.event).request({
            method: 'PATCH',
            path: `/organization/events/${this.event.id}/attendances`,
            body: AttendanceChanges.create({ changes, recordEveryone }),
            timeout: changeAttendanceTimeout,
            decoder: EventAttendanceList as Decoder<EventAttendanceList>,
            shouldRetry: false,
            owner,
        }).catch((error) => {
            // Without a response, the changes can be saved anyway
            this.loadedAt = 0;
            throw error;
        });
        const { isEveryone } = response.data;
        if (isEveryone) {
            this.recentChanges.clear();
            this.hasRecentEveryone = true;
        }
        const stillInList = new Set(response.data.attendances.map(a => a.id));
        for (const { memberId } of changes.filter(c => !stillInList.has(c.memberId))) {
            this.recentChanges.delete(memberId);
            this.recentlyRemoved.add(memberId);
        }
        // Who is known already keeps their place
        for (const attendance of response.data.attendances) {
            this.recentChanges.set(attendance.id, attendance);
            this.recentlyRemoved.delete(attendance.id);
        }
        this.recentIsTaken = response.data.isTaken;
        if (this.list) {
            const changed = new Map(response.data.attendances.map(a => [a.id, a]));
            const sent = new Set(changes.map(c => c.memberId));
            if (response.data.isTaken !== this.list.isTaken && !isEveryone) {
                // Someone else recorded everyone in the meantime, so the others are outdated too
                this.loadedAt = 0;
            }
            this.list.isTaken = response.data.isTaken;
            const known = new Set(this.list.attendances.map(a => a.id));
            this.list.attendances = [
                // Who is not in the response is no longer in the list
                ...this.list.attendances.filter(a => changed.has(a.id) || (!isEveryone && !sent.has(a.id))).map(a => changed.get(a.id) ?? a),
                ...response.data.attendances.filter(a => !known.has(a.id)),
            ];
        }
    }
}

export function useEventAttendances(event: Event): EventAttendances {
    const context = useContext();
    return reactive(new EventAttendances(context.value, event)) as EventAttendances;
}

/** Someone who is excused does not come: while recording, people are grouped by their answer. */
export function createResultChange({ id, answer }: Pick<EventAttendance, 'id' | 'answer'>, result: AttendanceResult | null) {
    return AttendanceChange.create({
        memberId: id,
        result,
        ...(result === AttendanceResult.Excused && answer !== AttendanceAnswer.Absent ? { answer: AttendanceAnswer.Absent } : {}),
    });
}
