import { SimpleError } from '@stamhoofd/common-errors';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Event } from '@stamhoofd/structures';
import { AttendanceAnswer, AttendanceChange, AttendanceResult, EventAttendance, EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test } from 'vitest';
import { createResultChange, EventAttendances } from './useEventAttendances.ts';

const { Present } = AttendanceResult;
const list = (...attendances: { id: string; result?: AttendanceResult }[]) => EventAttendanceList.create({ attendances: attendances.map(a => EventAttendance.create(a)) });

function init() {
    const requests: { method: string; respond: (data: EventAttendanceList) => void; reject: (error: unknown) => void }[] = [];
    const request = ({ method }: { method: string }) => new Promise((resolve, reject) => {
        requests.push({ method, respond: data => resolve({ data }), reject });
    });
    const event = Event.create({ id: 'event', organizationId: 'organization', typeId: '' });
    const attendances = new EventAttendances({ authenticatedServer: { request } } as unknown as SessionContext, event);
    const results = () => attendances.attendances.map(a => [a.id, a.result]);
    return { attendances, requests, results };
}

test('a list that was read before a change does not undo that change', async () => {
    const { attendances, requests, results } = init();
    const first = attendances.load();
    requests[0].respond(list({ id: 'amira' }, { id: 'bram' }));
    await first;

    const loading = attendances.load();
    const changing = attendances.change([AttendanceChange.create({ memberId: 'amira', result: Present })]);
    requests[2].respond(EventAttendanceList.create({ ...list({ id: 'amira', result: Present }), isTaken: true }));
    await changing;
    requests[1].respond(list({ id: 'amira' }, { id: 'bram' }));
    await loading;
    expect(attendances.isTaken).toBe(true);
    expect(results()).toEqual([['amira', Present], ['bram', null]]);
});

test('adds everyone who was recorded together with a change', async () => {
    const { attendances, requests, results } = init();
    const loading = attendances.load();
    requests[0].respond(list({ id: 'amira' }));
    await loading;
    const changing = attendances.change([AttendanceChange.create({ memberId: 'amira', result: Present })], { recordEveryone: true });
    requests[1].respond(list({ id: 'amira', result: Present }, { id: 'bram', result: AttendanceResult.Absent }));
    await changing;
    expect(results()).toEqual([['amira', Present], ['bram', AttendanceResult.Absent]]);
});

test.each([true, false])('removes who left once everyone is recorded again (while the list loads: %s)', async (isLoading) => {
    const { attendances, requests, results } = init();
    const old = list({ id: 'amira' }, { id: 'bram', result: AttendanceResult.Absent });
    const first = attendances.load();
    requests[0].respond(old);
    await first;
    const loading = isLoading ? attendances.load() : null;
    const changing = attendances.change([AttendanceChange.create({ memberId: 'amira', result: Present })]);
    requests.at(-1)!.respond(EventAttendanceList.create({ ...list({ id: 'amira', result: Present }), isTaken: true, isEveryone: true }));
    await changing;
    expect(results()).toEqual([['amira', Present]]);
    if (loading) {
        requests[1].respond(list({ id: 'amira' }, { id: 'bram', result: AttendanceResult.Absent }));
        await loading;
        expect(results()).toEqual([['amira', Present]]);
    }
});

test('nobody moves when a second change is saved while the list loads', async () => {
    const { attendances, requests, results } = init();
    const loading = attendances.load();
    const everyone = attendances.change([AttendanceChange.create({ memberId: 'bram', result: Present })]);
    requests[1].respond(EventAttendanceList.create({ ...list({ id: 'amira', result: AttendanceResult.Absent }, { id: 'bram', result: Present }), isTaken: true, isEveryone: true }));
    await everyone;
    const second = attendances.change([AttendanceChange.create({ memberId: 'amira', result: Present })]);
    requests[2].respond(EventAttendanceList.create({ ...list({ id: 'amira', result: Present }), isTaken: true }));
    await second;
    requests[0].respond(list({ id: 'amira' }, { id: 'bram' }));
    await loading;
    expect(results()).toEqual([['amira', Present], ['bram', Present]]);
});

test('loads again when someone else started recording in the meantime', async () => {
    const { attendances, requests, results } = init();
    const first = attendances.load();
    requests[0].respond(list({ id: 'amira' }, { id: 'bram' }));
    await first;
    const changing = attendances.change([AttendanceChange.create({ memberId: 'amira', answer: AttendanceAnswer.Maybe })]);
    requests[1].respond(EventAttendanceList.create({ ...list({ id: 'amira', result: AttendanceResult.Absent }), isTaken: true }));
    await changing;

    const loading = attendances.load({ maxAge: 10_000 });
    expect(requests).toHaveLength(3);
    requests[2].respond(EventAttendanceList.create({ ...list({ id: 'amira', result: AttendanceResult.Absent }, { id: 'bram', result: Present }), isTaken: true, isEveryone: true }));
    await loading;
    expect(results()).toEqual([['amira', AttendanceResult.Absent], ['bram', Present]]);
});

test('who is excused afterwards is no longer expected', () => {
    const { Absent, Excused } = AttendanceResult;
    const create = (answer: AttendanceAnswer, result: AttendanceResult) => createResultChange(EventAttendance.create({ id: 'amira', answer }), result);
    expect(create(AttendanceAnswer.Present, Excused)).toMatchObject({ memberId: 'amira', result: Excused, answer: AttendanceAnswer.Absent });
    expect(create(AttendanceAnswer.Present, Absent).answer).toBeUndefined();
    // Their own answer stays theirs
    expect(create(AttendanceAnswer.Absent, Excused).answer).toBeUndefined();
});

test.each([true, false])('removes a member who is no longer in the list after a change (while the list loads: %s)', async (isLoading) => {
    const { attendances, requests, results } = init();
    const old = () => list({ id: 'amira', result: Present }, { id: 'bram' });
    const loading = attendances.load();
    requests[0].respond(old());
    await loading;
    const reloading = isLoading ? attendances.load() : null;
    const changing = attendances.change([AttendanceChange.create({ memberId: 'amira', result: null })]);
    requests.at(-1)!.respond(list());
    await changing;
    if (reloading) {
        requests[1].respond(old());
        await reloading;
    }
    expect(results()).toEqual([['bram', null]]);
});

test('knows when the administrator has no access to the members', async () => {
    const { attendances, requests } = init();
    const loading = attendances.load();
    requests[0].reject(new SimpleError({ code: 'permission_denied', message: 'No access' }));
    await expect(loading).rejects.toThrow();
    expect(attendances.isForbidden).toBe(true);
});
