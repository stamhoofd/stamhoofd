import { reportBrowserException } from '#errors/reportCaughtException.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Event } from '@stamhoofd/structures';
import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceAnswerRequest, MemberEventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { onMounted, reactive } from 'vue';
import { getEventServer } from './useEventAttendances.ts';
import { ownAttendancesChanged } from './useOwnAttendances.ts';

/** What a member can answer and see for one event in the member portal. */
export class MemberEventAttendanceManager {
    /** Null while loading, and when this event keeps no attendance for members. */
    data: MemberEventAttendance | null = null;
    isLoading: boolean;
    /** What the server confirmed last, for when saving an answer fails. */
    private saved = new Map<string, Pick<OwnAttendance, 'answer' | 'reason'>>();
    /** Answers are sent one by one, so the last answer always wins. */
    private queue: Promise<void> = Promise.resolve();
    private waiting = 0;
    /** Saved while a later answer was still waiting. Shown if that answer fails. */
    private lastResponse: MemberEventAttendance | null = null;
    /** Goes away once an answer is saved after all. */
    private errorToast: Toast | null = null;

    constructor(private readonly context: SessionContext, private readonly event: Event, private readonly owner: object) {
        const { attendanceEnabled, attendanceByMembers } = event.meta;
        this.isLoading = !!event.organizationId && attendanceEnabled && attendanceByMembers;
    }

    async load() {
        if (this.isLoading) {
            await this.fetch();
            this.isLoading = false;
        }
    }

    /** After the details of a member changed */
    async reload() {
        await this.queue;
        await this.fetch();
    }

    private async fetch() {
        try {
            const response = await getEventServer(this.context, this.event).request({
                method: 'GET',
                path: `/events/${this.event.id}/attendance`,
                decoder: MemberEventAttendance as Decoder<MemberEventAttendance>,
                shouldRetry: true,
                owner: this.owner,
            });
            this.setSaved(response.data);
            // The response of an answer that is on its way is newer
            if (this.waiting === 0) {
                this.setData(response.data);
            }
        } catch (error) {
            // Not found: the organization does not use attendance. Members can't read its feature flags.
            const isExpected = Request.isNetworkError(error) || ((isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('not_found'));
            if (!isExpected) {
                reportBrowserException('browser.attendance.event', error);
            }
        }
    }

    /** Shows the answer immediately, and puts the saved one back when saving fails. Throws the error only for a reason, which has its own dialog. */
    async answer(attendance: OwnAttendance, answer: AttendanceAnswer) {
        // Changing from “maybe” to “not coming” keeps the reason
        const reason = answer === AttendanceAnswer.Present ? null : attendance.reason;
        attendance.answer = answer;
        attendance.reason = reason;
        try {
            await this.save(attendance.memberId, answer, reason);
        } catch (error) {
            if (attendance.answer === answer) {
                Object.assign(attendance, this.saved.get(attendance.memberId));
            }
            this.errorToast?.hide();
            this.errorToast = Toast.fromError(error).show();
        }
    }

    /** Sends the answer again, because saving it can have failed while the member typed the reason. */
    async setReason(memberId: string, answer: AttendanceAnswer, reason: string) {
        await this.save(memberId, answer, reason.trim() || null);
    }

    private async save(memberId: string, answer: AttendanceAnswer, reason: string | null) {
        this.waiting++;
        const request = this.queue.then(async () => {
            try {
                const response = await getEventServer(this.context, this.event).request({
                    method: 'POST',
                    path: `/events/${this.event.id}/attendance`,
                    body: AttendanceAnswerRequest.create({ memberId, answer, reason }),
                    decoder: MemberEventAttendance as Decoder<MemberEventAttendance>,
                    shouldRetry: false,
                });
                this.setSaved(response.data);
                this.lastResponse = response.data;
                this.errorToast?.hide();
            } finally {
                this.waiting--;
                // With a later answer on its way, this response does not have it yet
                if (this.waiting === 0 && this.lastResponse) {
                    this.setData(this.lastResponse);
                    this.lastResponse = null;
                }
            }
        });
        this.queue = request.catch(() => {});
        await request;
    }

    private setSaved(data: MemberEventAttendance) {
        this.saved = new Map(data.own.map(({ memberId, answer, reason }) => [memberId, { answer, reason }]));
    }

    private setData(data: MemberEventAttendance) {
        this.data = data;
        GlobalEventBus.sendEvent(ownAttendancesChanged, data.own).catch(console.error);
    }
}

export function useMemberEventAttendance(event: Event): MemberEventAttendanceManager {
    const context = useContext();
    const owner = useRequestOwner();
    const manager = reactive(new MemberEventAttendanceManager(context.value, event, owner)) as MemberEventAttendanceManager;
    onMounted(() => manager.load());
    return manager;
}
