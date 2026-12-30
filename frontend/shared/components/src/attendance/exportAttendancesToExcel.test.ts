import { AttendanceResult, AttendanceTotals, EventAttendanceResults } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test } from 'vitest';
import { getAttendanceSheets } from './exportAttendancesToExcel.ts';

test('has a summary and a timeline, without reasons and without results of members without access', () => {
    const lotte = { id: 'lotte', firstName: 'Lotte', lastName: 'Peeters' };
    const mats = { id: 'mats', firstName: 'Mats', lastName: 'Peeters' };
    const event = EventAttendanceResults.create({
        id: 'repetitie',
        name: 'Repetitie',
        startDate: new Date('2027-01-05T18:30:00Z'),
        endDate: new Date('2027-01-05T21:00:00Z'),
        results: new Map([['lotte', AttendanceResult.Excused]]),
        reasons: new Map([['lotte', 'Ziek']]),
    });
    const sheets = getAttendanceSheets([event], new Map([['lotte', AttendanceTotals.create({ id: 'lotte', present: 3, excused: 1 })]]));
    const read = (index: number) => [
        sheets[index].columns.map(column => 'name' in column ? column.name : null),
        ...[lotte, mats].map(person => sheets[index].columns.map(column => 'getValue' in column ? column.getValue(person).value : null)),
    ];

    expect(sheets.map(sheet => sheet.name)).toEqual(['Samenvatting', 'Tijdlijn']);
    expect(read(0).slice(1)).toEqual([
        ['Lotte', 'Peeters', 3, 1, 0, 4, 0.75],
        ['Mats', 'Peeters', null, null, null, null, null],
    ]);
    expect(read(1)[0].at(-1)).toBe('05/01/2027 Repetitie');
    expect(read(1).slice(1)).toEqual([
        ['Lotte', 'Peeters', 'Verontschuldigd'],
        ['Mats', 'Peeters', null],
    ]);
});
