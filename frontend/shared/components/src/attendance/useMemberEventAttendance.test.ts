import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Event, EventMeta } from '@stamhoofd/structures';
import type { AttendanceAnswerRequest } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, MemberEventAttendance, OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MemberEventAttendanceManager } from './useMemberEventAttendance.ts';

const { Present, Maybe, Absent } = AttendanceAnswer;

beforeEach(() => {
    // The error itself is tested with the toasts
    vi.spyOn(Toast.prototype, 'show').mockReturnThis();
});

afterEach(() => {
    vi.restoreAllMocks();
});

async function init() {
    const saved = { answer: Maybe as AttendanceAnswer | null, reason: 'Hangt af van mijn werk' as string | null, showInAttendances: null as boolean | null };
    const onVisibilityChanged = vi.fn();
    const getResponse = () => ({ data: MemberEventAttendance.create({ canAnswer: true, own: [OwnAttendance.create({ eventId: 'event', memberId: 'amira', firstName: 'Amira', ...saved })] }) });
    const requests: { body: AttendanceAnswerRequest; succeed: () => void; fail: () => void }[] = [];
    const request = ({ method, body }: { method: string; body: AttendanceAnswerRequest }) => method === 'GET'
        ? Promise.resolve(getResponse())
        : new Promise((resolve, reject) => {
                requests.push({
                    body,
                    succeed: () => {
                        Object.assign(saved, { answer: body.answer, reason: body.reason, ...(body.showInAttendances === undefined ? {} : { showInAttendances: body.showInAttendances }) });
                        resolve(getResponse());
                    },
                    fail: () => reject(new SimpleError({ code: 'network_error', message: 'Network error' })),
                });
            });
    const event = Event.create({ id: 'event', organizationId: 'organization', typeId: '', meta: EventMeta.create({ attendanceEnabled: true }) });
    const manager = new MemberEventAttendanceManager({ authenticatedServer: { request } } as unknown as SessionContext, event, {}, onVisibilityChanged);
    await manager.load();
    const own = () => ({ answer: manager.data!.own[0].answer, reason: manager.data!.own[0].reason });
    const answer = (value: AttendanceAnswer) => manager.answer(manager.data!.own[0], value);
    const waitForRequest = (count: number) => vi.waitFor(() => expect(requests).toHaveLength(count));
    return { manager, requests, own, answer, waitForRequest, onVisibilityChanged };
}

test('shows an answer before it is saved, and clears the reason once the member comes', async () => {
    const { requests, own, answer, waitForRequest } = await init();
    const absent = answer(Absent);
    expect(own()).toEqual({ answer: Absent, reason: 'Hangt af van mijn werk' });
    await waitForRequest(1);
    requests[0].succeed();
    await absent;

    const present = answer(Present);
    expect(own()).toEqual({ answer: Present, reason: null });
    await waitForRequest(2);
    expect(requests[1].body).toMatchObject({ memberId: 'amira', answer: Present, reason: null });
    requests[1].succeed();
    await present;
    expect(own()).toEqual({ answer: Present, reason: null });
});

test('sends answers one by one, and an earlier response never replaces a later answer', async () => {
    const { requests, own, answer, waitForRequest } = await init();
    const first = answer(Present);
    const second = answer(Absent);
    await waitForRequest(1);
    requests[0].succeed();
    await first;
    expect(own().answer).toBe(Absent);

    await waitForRequest(2);
    expect(requests[1].body.answer).toBe(Absent);
    requests[1].succeed();
    await second;
    expect(own().answer).toBe(Absent);
});

test('goes back to the saved answer when several answers fail, and shows the errors', async () => {
    const { requests, own, answer, waitForRequest } = await init();
    const answers = [answer(Present), answer(Absent)];
    await waitForRequest(1);
    requests[0].fail();
    await waitForRequest(2);
    expect(own().answer).toBe(Absent);
    requests[1].fail();
    await Promise.all(answers);

    expect(own()).toEqual({ answer: Maybe, reason: 'Hangt af van mijn werk' });
    expect(Toast.prototype.show).toHaveBeenCalledTimes(2);
});

test('an error when saving a reason goes to its dialog, without a toast', async () => {
    const { manager, requests, waitForRequest } = await init();
    const saving = manager.setReason('amira', Absent, ' Ziek ');
    await waitForRequest(1);
    expect(requests[0].body.reason).toBe('Ziek');
    requests[0].fail();
    await expect(saving).rejects.toThrow('Network error');
    expect(Toast.prototype.show).not.toHaveBeenCalled();
});

test('a reason sends the answer again when saving that answer failed', async () => {
    const { manager, requests, own, answer, waitForRequest } = await init();
    const answering = answer(Absent);
    await waitForRequest(1);
    requests[0].fail();
    await answering;
    expect(own().answer).toBe(Maybe);
    const hide = vi.spyOn(Toast.prototype, 'hide');

    const saving = manager.setReason('amira', Absent, 'Ziek');
    await waitForRequest(2);
    expect(requests[1].body).toMatchObject({ answer: Absent, reason: 'Ziek' });
    requests[1].succeed();
    await saving;
    expect(own()).toEqual({ answer: Absent, reason: 'Ziek' });
    // The error about the first request is not true anymore
    expect(hide).toHaveBeenCalledOnce();
});

test('sends whether others can see the member together with the current answer', async () => {
    const { manager, requests, own, waitForRequest, onVisibilityChanged } = await init();
    const saving = manager.setVisibility('amira', true);
    await waitForRequest(1);
    expect(requests[0].body).toMatchObject({ memberId: 'amira', answer: Maybe, reason: 'Hangt af van mijn werk', showInAttendances: true });
    requests[0].succeed();
    await saving;
    expect(manager.data!.own[0].showInAttendances).toBe(true);
    expect(own().answer).toBe(Maybe);
    expect(onVisibilityChanged).toHaveBeenCalledExactlyOnceWith('amira', true);
});

test('asks again later when the choice could not be saved', async () => {
    const { manager, requests, waitForRequest, onVisibilityChanged } = await init();
    const saving = manager.setVisibility('amira', true);
    await waitForRequest(1);
    requests[0].fail();
    await saving.catch(() => {});
    expect(manager.data!.own[0].showInAttendances).toBeNull();
    expect(onVisibilityChanged).not.toHaveBeenCalled();
});
