import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import type { CountFilteredRequest, LimitedFilteredRequest } from '@stamhoofd/structures';
import { baseInMemoryFilterCompilers, compileToInMemoryFilter, createInMemoryFilterCompiler, SortItemDirection } from '@stamhoofd/structures';
import type { EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceResult, getAttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import { Formatter, StringCompare } from '@stamhoofd/utility';
import type { EventAttendances } from './useEventAttendances.ts';

/** The order of the groups in the list. */
export const answerKeys = [AttendanceAnswer.Present, AttendanceAnswer.Maybe, AttendanceAnswer.Absent, null];
export const resultKeys = [AttendanceResult.Present, AttendanceResult.Absent, AttendanceResult.Excused];

/** Opening, filtering and grouping the table all read the list. Loading it again after this time (ms) is enough. */
const maxAge = 10_000;

const filterCompilers = new Map([
    ...baseInMemoryFilterCompilers,
    ...['id', 'name', 'groups', 'answer', 'result'].map(key => [key, createInMemoryFilterCompiler(key)] as const),
]);

function getValues(attendance: EventAttendance) {
    return {
        id: attendance.id,
        name: attendance.name,
        groups: Formatter.joinLast(attendance.groups, ', ', ' ' + $t('en') + ' '),
        answer: attendance.answer,
        result: getAttendanceResult(attendance),
        reason: attendance.reason ?? '',
    };
}

function compare(a: EventAttendance, b: EventAttendance, key: string): number {
    if (key === 'answer') {
        return answerKeys.indexOf(a.answer) - answerKeys.indexOf(b.answer);
    }
    if (key === 'result') {
        return resultKeys.indexOf(getAttendanceResult(a)) - resultKeys.indexOf(getAttendanceResult(b));
    }
    const field = key as 'id' | 'name' | 'groups' | 'reason';
    return getValues(a)[field].localeCompare(getValues(b)[field]);
}

/** The list of one event is small enough to load at once, so the table filters, sorts and counts it in memory. */
export function createAttendancesObjectFetcher(attendances: EventAttendances): ObjectFetcher<EventAttendance> {
    async function filter(request: LimitedFilteredRequest | CountFilteredRequest) {
        const list = await attendances.load({ maxAge });
        const matches = compileToInMemoryFilter(request.filter, filterCompilers);
        return list.attendances.filter(a => matches(getValues(a)) && (!request.search || StringCompare.contains(a.name, request.search)));
    }

    return {
        extendSort: list => list.some(({ key }) => key === 'id') ? list : [...list, { key: 'name', order: SortItemDirection.ASC }, { key: 'id', order: SortItemDirection.ASC }],
        async fetch(request) {
            const results = await filter(request);
            results.sort((a, b) => {
                for (const { key, order } of request.sort) {
                    const result = compare(a, b, key);
                    if (result !== 0) {
                        return order === SortItemDirection.DESC ? -result : result;
                    }
                }
                return 0;
            });
            return { results };
        },
        async fetchCount(request) {
            return (await filter(request)).length;
        },
    };
}
