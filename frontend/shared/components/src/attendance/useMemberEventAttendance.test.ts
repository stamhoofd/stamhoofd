import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { render } from 'vitest-browser-vue';
import { defineComponent, ref } from 'vue';
import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Event, EventMeta } from '@stamhoofd/structures';
import type { AttendanceAnswerRequest } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, MemberEventAttendance, OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MemberEventAttendanceManager, useMemberEventAttendance } from './useMemberEventAttendance.ts';
import { useOwnAttendances } from './useOwnAttendances.ts';

const { Present, Maybe, Absent } = AttendanceAnswer;

beforeEach(() => {
    // The error itself is tested with the toasts
    vi.spyOn(Toast.prototype, 'show').mockReturnThis();
});

afterEach(() => {
    vi.restoreAllMocks();
});

async function init() {
    const saved = { answer: Maybe as AttendanceAnswer | null, reason: 'Hangt af van mijn werk' as string | null };
    const getResponse = () => ({ data: MemberEventAttendance.create({ canAnswer: true, own: [OwnAttendance.create({ eventId: 'event', memberId: 'amira', firstName: 'Amira', ...saved })] }) });
    const requests: { body: AttendanceAnswerRequest; succeed: () => void; fail: () => void; loseResponse: () => void }[] = [];
    let get = () => Promise.resolve(getResponse());
    /** The next time everything is read, the response has what was saved then but arrives later. */
    const respondLate = () => {
        let finish = () => {};
        const waiting = new Promise<void>(resolve => finish = resolve);
        const normal = get;
        get = async () => {
            get = normal;
            const response = getResponse();
            await waiting;
            return response;
        };
        return finish;
    };
    const failOnce = () => {
        const normal = get;
        get = () => {
            get = normal;
            return Promise.reject(new SimpleError({ code: 'internal_error', message: 'Er ging iets mis' }));
        };
    };
    const request = ({ method, body }: { method: string; body: AttendanceAnswerRequest }) => method === 'GET'
        ? get()
        : new Promise((resolve, reject) => {
                const save = () => {
                    const { answer, reason } = body;
                    Object.assign(saved, { answer, reason: answer === Present ? null : reason === undefined ? saved.reason : reason });
                };
                requests.push({
                    body,
                    succeed: () => {
                        save();
                        resolve(getResponse());
                    },
                    loseResponse: () => {
                        save();
                        reject(new SimpleError({ code: 'network_timeout', message: 'Timeout' }));
                    },
                    fail: () => reject(new SimpleError({ code: 'network_error', message: 'Network error' })),
                });
            });
    const event = Event.create({ id: 'event', organizationId: 'organization', typeId: '', meta: EventMeta.create({ attendanceEnabled: true }) });
    const manager = new MemberEventAttendanceManager({ authenticatedServer: { request } } as unknown as SessionContext, event, {});
    await manager.load();
    const own = () => ({ answer: manager.data!.own[0].answer, reason: manager.data!.own[0].reason });
    const answer = (value: AttendanceAnswer) => manager.answer(manager.data!.own[0], value);
    const waitForRequest = (count: number) => vi.waitFor(() => expect(requests).toHaveLength(count));
    return { manager, requests, own, answer, waitForRequest, respondLate, failOnce };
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
    // The server decides what happens with the reason: an administrator can have changed it
    expect(requests[1].body).toMatchObject({ memberId: 'amira', answer: Present, reason: undefined });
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

test('shows the answer that was saved after all when the response got lost', async () => {
    const { requests, own, answer, waitForRequest } = await init();
    const absent = answer(Absent);
    await waitForRequest(1);
    requests[0].loseResponse();
    await absent;
    expect(Toast.prototype.show).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(own().answer).toBe(Absent));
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

test('loading again does not replace an answer that is on its way', async () => {
    const { manager, requests, own, answer, waitForRequest } = await init();
    const reloading = manager.reload();
    const answering = answer(Absent);
    await reloading;
    expect(own().answer).toBe(Absent);
    await waitForRequest(1);
    requests[0].succeed();
    await answering;
    expect(own().answer).toBe(Absent);
});

test('shows an answer that was saved when a later one fails', async () => {
    const { manager, requests, own, answer, waitForRequest } = await init();
    const before = manager.data;
    const answers = [answer(Present), answer(Absent)];
    await waitForRequest(1);
    requests[0].succeed();
    await waitForRequest(2);
    expect(manager.data).toBe(before);
    requests[1].fail();
    await Promise.all(answers);

    // Everything in the response, also who else comes
    expect(manager.data).not.toBe(before);
    expect(own()).toEqual({ answer: Present, reason: null });
});

test('a list that was read before an answer does not replace that answer', async () => {
    const { manager, own, answer, requests, respondLate, waitForRequest } = await init();
    const finishReload = respondLate();
    const reloading = manager.reload();
    await Promise.resolve();
    const answering = answer(Absent);
    await waitForRequest(1);
    requests[0].succeed();
    await answering;
    finishReload();
    await reloading;
    expect(own().answer).toBe(Absent);
});

test('shows who can see a member before the server is asked again', async () => {
    const { manager, respondLate } = await init();
    const finishReload = respondLate();
    const saving = manager.setVisibility('amira', false);
    expect(manager.data!.own[0].showInAttendances).toBe(false);
    finishReload();
    await saving;
});

test('an error the first time can be retried', async () => {
    const { manager, failOnce } = await init();
    manager.data = null;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failOnce();
    await manager.retry();
    expect(manager.errorBox).not.toBeNull();
    expect(manager.isLoading).toBe(false);
    // Also when it loads again by itself, after registering
    await manager.reload();
    expect(manager.errorBox).toBeNull();
    expect(manager.data).not.toBeNull();
});

test.each([true, false])('loads again after the user registered in another tab, only when members can answer (%s)', async (attendanceEnabled) => {
    const request = vi.fn(({ path }: { path: string }) => Promise.resolve({ data: path === '/user/attendances' ? [] : MemberEventAttendance.create({}) }));
    const event = Event.create({ id: 'event', organizationId: 'organization', typeId: '', meta: EventMeta.create({ attendanceEnabled }) });
    const { unmount } = render(defineComponent({
        setup() {
            useMemberEventAttendance(event);
            useOwnAttendances(ref(attendanceEnabled));
            return () => null;
        },
    }), { global: { provide: { $context: { authenticatedServer: { request } } } } });
    const count = (path: string) => request.mock.calls.filter(([r]) => r.path === path).length;
    for (const times of [1, 2]) {
        for (const path of ['/user/attendances', '/events/event/attendance']) {
            await vi.waitFor(() => expect(count(path)).toBe(attendanceEnabled ? times : 0));
        }
        await GlobalEventBus.sendEvent('members-added', []);
    }
    await unmount();
});
