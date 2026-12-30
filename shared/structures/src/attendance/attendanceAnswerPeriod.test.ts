import { getAttendanceDeadline, isAttendanceAnswerOpen } from './attendanceAnswerPeriod.js';

const createEvent = (attendanceDaysBefore: number | null) => ({
    // 19:30 in Brussels, a day after the clock changed
    startDate: new Date('2027-03-29T17:30:00Z'),
    endDate: new Date('2027-03-29T20:00:00Z'),
    meta: { attendanceDaysBefore },
});

test.each([
    ['the start', 0, '2027-03-29T17:30:00Z'],
    ['the same hour, also when the clock changed', 2, '2027-03-27T18:30:00Z'],
    ['the end', null, '2027-03-29T20:00:00Z'],
])('Members can answer until %s', (_, daysBefore, expected) => {
    const event = createEvent(daysBefore);
    const deadline = new Date(expected);
    expect(getAttendanceDeadline(event)).toEqual(deadline);
    expect(isAttendanceAnswerOpen(event, new Date(deadline.getTime() - 1))).toBe(true);
    expect(isAttendanceAnswerOpen(event, deadline)).toBe(false);
});
