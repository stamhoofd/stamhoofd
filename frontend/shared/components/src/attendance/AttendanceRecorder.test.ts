import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { AttendanceAnswer, AttendanceChange, AttendanceResult, EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { reactive } from 'vue';
import { AttendanceRecorder } from './AttendanceRecorder.ts';
import type { EventAttendances } from './useEventAttendances.ts';

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

const networkError = () => new SimpleError({ code: 'network_error', message: 'Network error' });

function init() {
    const attendances = reactive([EventAttendance.create({ id: 'amira' }), EventAttendance.create({ id: 'bram' })]);
    const requests: { changes: AttendanceChange[]; recordEveryone: boolean; resolve: () => void; reject: (error: unknown) => void }[] = [];
    const change = (changes: AttendanceChange[], { recordEveryone = false }: { recordEveryone?: boolean } = {}) => new Promise<void>((resolve, reject) => {
        requests.push({
            changes,
            recordEveryone,
            resolve: () => {
                for (const { memberId, result } of changes.filter(c => c.result !== undefined)) {
                    attendances.find(a => a.id === memberId)!.result = result ?? null;
                }
                resolve();
            },
            reject,
        });
    });
    const onError = vi.fn();
    const recorder = new AttendanceRecorder({ attendances, change } as unknown as EventAttendances, onError, 3000);
    const sent = () => requests.map(r => r.changes.map(c => [c.memberId, c.result]));
    return { attendances, requests, recorder, onError, sent };
}

const settle = async () => await vi.advanceTimersByTimeAsync(0);

test('a tap shows immediately and only sends that person', async () => {
    const { recorder, requests, sent } = init();
    recorder.set(['amira'], true);

    expect(recorder.isPresent('amira')).toBe(true);
    expect(recorder.isPresent('bram')).toBe(false);
    expect(sent()).toEqual([[['amira', AttendanceResult.Present]]]);

    requests[0].resolve();
    await settle();
    expect(recorder.hasUnsavedChanges).toBe(false);
    expect(recorder.isPresent('amira')).toBe(true);
});

test('taps during a request wait for it, and the last tap on a person wins', async () => {
    const { recorder, requests, sent } = init();
    recorder.set(['amira'], true);
    recorder.set(['amira'], false);
    recorder.set(['bram'], true);
    expect(requests).toHaveLength(1);

    requests[0].resolve();
    await settle();
    expect(recorder.isPresent('amira')).toBe(false);
    expect(sent()[1]).toEqual([['amira', null], ['bram', AttendanceResult.Present]]);

    requests[1].resolve();
    await settle();
    expect(recorder.isPresent('amira')).toBe(false);
    expect(recorder.isPresent('bram')).toBe(true);
    expect(recorder.hasUnsavedChanges).toBe(false);
});

test('without a connection the tap stays, says it is not saved, and is sent again', async () => {
    const { recorder, requests, onError } = init();
    recorder.set(['amira'], true);
    requests[0].reject(networkError());
    await settle();

    expect(recorder.isPresent('amira')).toBe(true);
    expect(recorder.hasFailed('amira')).toBe(true);
    expect(onError).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(3000);
    expect(requests).toHaveLength(2);
    requests[1].resolve();
    await settle();
    expect(recorder.hasFailed('amira')).toBe(false);
    expect(recorder.hasUnsavedChanges).toBe(false);
});

test('an error that will not go away puts the person back and is shown', async () => {
    const { recorder, requests, onError } = init();
    recorder.set(['amira'], true);
    const error = new SimpleError({ code: 'permission_denied', message: 'No access' });
    requests[0].reject(error);
    await settle();

    expect(recorder.isPresent('amira')).toBe(false);
    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(requests).toHaveLength(1);
});

test('stops trying once the view is closed', async () => {
    const { recorder, requests } = init();
    recorder.set(['amira'], true);
    requests[0].reject(networkError());
    await settle();
    recorder.destroy();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(requests).toHaveLength(1);
});

test('saving waits for the request that is running, so leaving the view gives no false warning', async () => {
    const { recorder, requests } = init();
    recorder.set(['amira'], true);
    const leaving = vi.fn();
    void recorder.save().then(leaving);
    await settle();
    expect(leaving).not.toHaveBeenCalled();

    requests[0].resolve();
    await settle();
    expect(leaving).toHaveBeenCalled();
    expect(recorder.hasUnsavedChanges).toBe(false);
});

test.each([
    new SimpleError({ code: 'http_status_error', message: 'Bad gateway', statusCode: 502 }),
    new SimpleErrors(new SimpleError({ code: 'SHUTDOWN', message: 'Shutting down' })),
    new SimpleErrors(new SimpleError({ code: 'internal_error', message: 'Er ging iets mis' })),
])('tries again when the server is restarting ($message)', async (error) => {
    const { recorder, requests, onError } = init();
    recorder.set(['amira'], true);
    requests[0].reject(error);
    await vi.advanceTimersByTimeAsync(3000);
    expect(onError).not.toHaveBeenCalled();
    expect(requests).toHaveLength(2);
});

test('one person who can not be saved does not lose the others', async () => {
    const { recorder, requests, onError, sent } = init();
    recorder.set(['amira', 'bram'], true);
    const error = new SimpleError({ code: 'not_found', message: 'Member not found', statusCode: 404 });
    requests[0].reject(error);
    await settle();
    requests[1].reject(error);
    await settle();
    requests[2].resolve();
    await settle();

    expect(sent().slice(1)).toEqual([[['amira', AttendanceResult.Present]], [['bram', AttendanceResult.Present]]]);
    expect(recorder.isPresent('amira')).toBe(false);
    expect(recorder.isPresent('bram')).toBe(true);
    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    expect(recorder.hasUnsavedChanges).toBe(false);
});

test('says who was refused, also when the connection is lost right after', async () => {
    const { recorder, requests, onError } = init();
    recorder.set(['amira', 'bram'], true);
    const error = new SimpleError({ code: 'not_found', message: 'Member not found', statusCode: 404 });
    requests[0].reject(error);
    await settle();
    requests[1].reject(error);
    await settle();
    requests[2].reject(networkError());
    await settle();
    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    expect(recorder.isPresent('amira')).toBe(false);
    expect(recorder.hasFailed('bram')).toBe(true);
});

test('the first person who is present records everyone, until that is saved', async () => {
    const { recorder, requests } = init();
    recorder.set(['amira'], true);
    requests[0].reject(networkError());
    await vi.advanceTimersByTimeAsync(3000);
    requests[1].resolve();
    await settle();
    recorder.set(['bram'], true);
    requests[2].resolve();
    await settle();
    expect(requests.map(r => r.recordEveryone)).toEqual([true, true, false]);
});

test('someone who gets another answer does not go back to the result of before', async () => {
    const { attendances, recorder, requests, sent } = init();
    attendances[0].result = AttendanceResult.Excused;
    recorder.set(['amira'], true);
    requests[0].resolve();
    await settle();
    const changing = recorder.change(AttendanceChange.create({ memberId: 'amira', answer: AttendanceAnswer.Present }));
    await settle();
    // Waits for the change
    recorder.set(['bram'], true);
    await settle();
    expect(requests).toHaveLength(2);
    requests[1].resolve();
    await changing;
    await settle();
    requests[2].resolve();
    await settle();
    recorder.set(['amira'], false);
    expect(sent().slice(2)).toEqual([[['bram', AttendanceResult.Present]], [['amira', null]]]);
});

test('a change that fails without a connection does not lose the tap of before', async () => {
    const { recorder, requests } = init();
    recorder.set(['amira'], true);
    requests[0].reject(networkError());
    await settle();

    const changing = recorder.change(AttendanceChange.create({ memberId: 'amira', answer: AttendanceAnswer.Absent, result: null }));
    const failed = expect(changing).rejects.toThrow('Network error');
    await settle();
    requests[1].reject(networkError());
    await settle();
    requests[2].reject(networkError());
    await failed;
    await settle();
    expect(recorder.isPresent('amira')).toBe(true);
    expect(recorder.hasUnsavedChanges).toBe(true);
});

test('undoing gives back what was recorded before', async () => {
    const { attendances, recorder, requests, sent } = init();
    attendances[0].result = AttendanceResult.Excused;
    recorder.set(['amira', 'bram'], true);
    requests[0].resolve();
    await settle();
    recorder.set(['amira', 'bram'], false);
    expect(sent()[1]).toEqual([['amira', AttendanceResult.Excused], ['bram', null]]);
});
