import { reportBrowserException } from '#errors/reportCaughtException.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import { useGlobalEventListener } from '#hooks/useGlobalEventListener.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Event } from '@stamhoofd/structures';
import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceAnswerRequest, MemberEventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { onMounted, reactive } from 'vue';
import { changeAttendanceTimeout, getEventServer } from './useEventAttendances.ts';
import type { OwnAttendancesChange } from './useOwnAttendances.ts';
import { ownAttendancesChanged } from './useOwnAttendances.ts';

/** What a member can answer and see for one event in the member portal. */
export class MemberEventAttendanceManager {
    /** Null while loading, and when this event keeps no attendance for members. */
    data: MemberEventAttendance | null = null;
    isLoading: boolean;
    private readonly isEnabled: boolean;
    /** The first time failed, so nothing can be shown. */
    errorBox: ErrorBox | null = null;
    /** What the server confirmed last, for when saving an answer fails. */
    private saved = new Map<string, Pick<OwnAttendance, 'answer' | 'reason'>>();
    /** Answers are sent one by one, so the last answer always wins. */
    private queue: Promise<void> = Promise.resolve();
    private waiting = 0;
    /** How many answers were sent, to recognize a response that was read before the last one. */
    private sent = 0;
    /** Saved while a later answer was still waiting. Shown if that answer fails. */
    private lastResponse: MemberEventAttendance | null = null;
    /** Goes away once an answer is saved after all. */
    private errorToast: Toast | null = null;

    constructor(private readonly context: SessionContext, private readonly event: Event, private readonly owner: object) {
        const { attendanceEnabled, attendanceByMembers } = event.meta;
        this.isEnabled = !!event.organizationId && attendanceEnabled && attendanceByMembers;
        this.isLoading = this.isEnabled;
    }

    async load() {
        if (this.isLoading) {
            await this.fetch();
            this.isLoading = false;
        }
    }

    async retry() {
        this.errorBox = null;
        this.isLoading = true;
        await this.load();
    }

    /** Shows a choice about who can see the member before the server is asked again: that can take a while without a good connection. */
    async setVisibility(memberId: string, isVisible: boolean) {
        const member = this.data?.own.find(a => a.memberId === memberId);
        if (member) {
            member.showInAttendances = isVisible;
            member.needsPictureConsent = false;
        }
        await this.reload();
    }

    /** After the details or registrations of a member changed */
    async reload() {
        if (!this.isEnabled) {
            return;
        }
        while (this.waiting > 0) {
            await this.queue;
        }
        await this.fetch();
    }

    private async fetch() {
        const sent = this.sent;
        try {
            const response = await getEventServer(this.context, this.event).request({
                method: 'GET',
                path: `/events/${this.event.id}/attendance`,
                decoder: MemberEventAttendance as Decoder<MemberEventAttendance>,
                shouldRetry: true,
                owner: this.owner,
            });
            // Otherwise the response of that answer is newer
            if (this.sent === sent && this.waiting === 0) {
                this.setSaved(response.data);
                this.setData(response.data);
            }
        } catch (error) {
            // Not found: the organization does not use attendance. Members can't read its feature flags.
            const isExpected = Request.isNetworkError(error) || ((isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('not_found'));
            if (!isExpected) {
                if (!this.data) {
                    this.errorBox = new ErrorBox(error);
                }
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
            await this.save(attendance.memberId, answer);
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

    private async save(memberId: string, answer: AttendanceAnswer, reason?: string | null) {
        this.waiting++;
        this.sent++;
        const request = this.queue.then(async () => {
            try {
                const response = await getEventServer(this.context, this.event).request({
                    method: 'POST',
                    path: `/events/${this.event.id}/attendance`,
                    body: AttendanceAnswerRequest.create({ memberId, answer, reason }),
                    timeout: changeAttendanceTimeout,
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
        try {
            await request;
        } catch (error) {
            if (Request.isNetworkError(error)) {
                // The server can have saved it, without us getting the response
                void this.reload();
            }
            throw error;
        }
    }

    private setSaved(data: MemberEventAttendance) {
        this.saved = new Map(data.own.map(({ memberId, answer, reason }) => [memberId, { answer, reason }]));
    }

    private setData(data: MemberEventAttendance) {
        this.data = data;
        this.errorBox = null;
        const change: OwnAttendancesChange = { eventId: this.event.id, attendances: data.own };
        GlobalEventBus.sendEvent(ownAttendancesChanged, change).catch(console.error);
    }
}

export function useMemberEventAttendance(event: Event): MemberEventAttendanceManager {
    const context = useContext();
    const owner = useRequestOwner();
    const manager = reactive(new MemberEventAttendanceManager(context.value, event, owner)) as MemberEventAttendanceManager;
    onMounted(() => manager.load());
    // The page stays open in its tab while the user registers in the cart
    useGlobalEventListener('members-added', async () => await manager.reload());
    return manager;
}
