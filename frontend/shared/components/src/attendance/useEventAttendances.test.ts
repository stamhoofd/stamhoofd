import { SimpleError } from '@stamhoofd/common-errors';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Event } from '@stamhoofd/structures';
import { AttendanceChange, AttendanceResult, EventAttendance, EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test } from 'vitest';
import { EventAttendances } from './useEventAttendances.ts';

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
    requests[2].respond(list({ id: 'amira', result: Present }));
    await changing;
    requests[1].respond(list({ id: 'amira' }, { id: 'bram' }));
    await loading;
    expect(results()).toEqual([['amira', Present], ['bram', null]]);
});

test('removes a member who is no longer in the list after a change', async () => {
    const { attendances, requests, results } = init();
    const loading = attendances.load();
    requests[0].respond(list({ id: 'amira', result: Present }, { id: 'bram' }));
    await loading;
    const changing = attendances.change([AttendanceChange.create({ memberId: 'amira', result: null })]);
    requests[1].respond(list());
    await changing;
    expect(results()).toEqual([['bram', null]]);
});

test('knows when the administrator has no access to the members', async () => {
    const { attendances, requests } = init();
    const loading = attendances.load();
    requests[0].reject(new SimpleError({ code: 'permission_denied', message: 'No access' }));
    await expect(loading).rejects.toThrow();
    expect(attendances.isForbidden).toBe(true);
});
