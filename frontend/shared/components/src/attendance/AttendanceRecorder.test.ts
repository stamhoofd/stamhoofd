import { SimpleError } from '@stamhoofd/common-errors';
import type { AttendanceChange } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceResult, EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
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
    const attendances = [EventAttendance.create({ id: 'amira' }), EventAttendance.create({ id: 'bram' })];
    const requests: { changes: AttendanceChange[]; resolve: () => void; reject: (error: unknown) => void }[] = [];
    const change = (changes: AttendanceChange[]) => new Promise<void>((resolve, reject) => {
        requests.push({
            changes,
            resolve: () => {
                for (const { memberId, result } of changes) {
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
