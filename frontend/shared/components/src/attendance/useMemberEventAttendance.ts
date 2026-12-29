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
    /** Goes away once an answer is saved after all. */
    private errorToast: Toast | null = null;

    constructor(
        private readonly context: SessionContext,
        private readonly event: Event,
        private readonly owner: object,
        private readonly onVisibilityChanged: (memberId: string, visible: boolean) => void = () => {},
    ) {
        const { attendanceEnabled, attendanceByMembers } = event.meta;
        this.isLoading = !!event.organizationId && attendanceEnabled && attendanceByMembers;
    }

    async load() {
        if (!this.isLoading) {
            return;
        }
        try {
            const response = await getEventServer(this.context, this.event).request({
                method: 'GET',
                path: `/events/${this.event.id}/attendance`,
                decoder: MemberEventAttendance as Decoder<MemberEventAttendance>,
                shouldRetry: true,
                owner: this.owner,
            });
            this.setSaved(response.data);
            this.setData(response.data);
        } catch (error) {
            // Not found: the organization does not use attendance. Members can't read its feature flags.
            const isExpected = Request.isNetworkError(error) || ((isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('not_found'));
            if (!isExpected) {
                reportBrowserException('browser.attendance.event', error);
            }
        }
        this.isLoading = false;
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

    /** Whether other members can see this member, here and for other events. Sent together with the current answer. */
    async setVisibility(memberId: string, showInAttendances: boolean) {
        const own = this.data?.own.find(a => a.memberId === memberId);
        if (!own?.answer) {
            // Saving the answer failed, so we ask again with the next one
            return;
        }
        await this.save(memberId, own.answer, own.reason, showInAttendances);
        this.onVisibilityChanged(memberId, showInAttendances);
    }

    private async save(memberId: string, answer: AttendanceAnswer, reason: string | null, showInAttendances?: boolean) {
        this.waiting++;
        const request = this.queue.then(async () => {
            try {
                const response = await getEventServer(this.context, this.event).request({
                    method: 'POST',
                    path: `/events/${this.event.id}/attendance`,
                    body: AttendanceAnswerRequest.create({ memberId, answer, reason, showInAttendances }),
                    decoder: MemberEventAttendance as Decoder<MemberEventAttendance>,
                    shouldRetry: false,
                });
                this.setSaved(response.data);
                this.errorToast?.hide();
                // A later answer is still on its way: this response does not have it yet
                if (this.waiting === 1) {
                    this.setData(response.data);
                }
            } finally {
                this.waiting--;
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

/**
 * @param options.onVisibilityChanged the user chose whether other members can see a member
 */
export function useMemberEventAttendance(event: Event, { onVisibilityChanged }: { onVisibilityChanged: (memberId: string, visible: boolean) => void }): MemberEventAttendanceManager {
    const context = useContext();
    const owner = useRequestOwner();
    const manager = reactive(new MemberEventAttendanceManager(context.value, event, owner, onVisibilityChanged)) as MemberEventAttendanceManager;
    onMounted(() => manager.load());
    return manager;
}
