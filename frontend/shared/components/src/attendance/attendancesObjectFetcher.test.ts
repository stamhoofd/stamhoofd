import type { StamhoofdFilter } from '@stamhoofd/structures';
import { CountFilteredRequest, LimitedFilteredRequest, SortItemDirection } from '@stamhoofd/structures';
import { AttendanceAnswer, AttendanceResult, EventAttendance, EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test } from 'vitest';
import { createAttendancesObjectFetcher } from './attendancesObjectFetcher.ts';
import type { EventAttendances } from './useEventAttendances.ts';

const list = EventAttendanceList.create({
    isTaken: true,
    attendances: [
        EventAttendance.create({ id: '1', firstName: 'Zoë', lastName: 'Aerts', groups: ['Alten'], answer: AttendanceAnswer.Present, result: AttendanceResult.Present }),
        EventAttendance.create({ id: '2', firstName: 'Bram', lastName: 'Claes', nickname: 'Bever', groups: ['Bassen'], answer: AttendanceAnswer.Absent, result: AttendanceResult.Excused }),
        EventAttendance.create({ id: '3', firstName: 'Amira', lastName: 'Benali', groups: ['Alten', 'Bestuur'], result: AttendanceResult.Absent }),
        // Registered after the attendance was recorded
        EventAttendance.create({ id: '4', firstName: 'Nieuw', lastName: 'Lid', groups: ['Alten'] }),
    ],
});
const fetcher = createAttendancesObjectFetcher({ load: () => Promise.resolve(list) } as unknown as EventAttendances);

async function fetchIds({ filter = null, search, sort = [] }: { filter?: StamhoofdFilter; search?: string; sort?: { key: string; order: SortItemDirection }[] }) {
    const { results, next } = await fetcher.fetch(new LimitedFilteredRequest({ filter, search, sort: fetcher.extendSort!(sort), limit: 100 }));
    expect(next).toBeUndefined();
    expect(await fetcher.fetchCount(new CountFilteredRequest({ filter, search }))).toBe(results.length);
    return results.map(r => r.id);
}

test('sorts by name without another sort', async () => {
    expect(await fetchIds({})).toEqual(['3', '2', '1']);
});

test('sorts answers and results in the order of the groups, and then by name', async () => {
    expect(await fetchIds({ sort: [{ key: 'answer', order: SortItemDirection.ASC }] })).toEqual(['1', '2', '3']);
    expect(await fetchIds({ sort: [{ key: 'answer', order: SortItemDirection.DESC }] })).toEqual(['3', '2', '1']);
    expect(await fetchIds({ sort: [{ key: 'result', order: SortItemDirection.ASC }] })).toEqual(['1', '3', '2']);
});

test('filters on who did not answer, on the result and on one of several groups', async () => {
    expect(await fetchIds({ filter: { answer: { $in: [null] } } })).toEqual(['3']);
    expect(await fetchIds({ filter: { answer: null } })).toEqual(['3']);
    expect(await fetchIds({ filter: { result: AttendanceResult.Excused } })).toEqual(['2']);
    expect(await fetchIds({ filter: { result: { $in: [AttendanceResult.Absent] } } })).toEqual(['3']);
    expect(await fetchIds({ filter: { groups: { $contains: 'Bestuur' } } })).toEqual(['3']);
});

test('searches names and nicknames without accents', async () => {
    expect(await fetchIds({ search: 'zoe' })).toEqual(['1']);
    expect(await fetchIds({ search: 'bever' })).toEqual(['2']);
});
