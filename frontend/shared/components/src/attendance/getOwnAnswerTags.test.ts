import { AttendanceAnswer, OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test } from 'vitest';
import { getOwnAnswerTags } from './getOwnAnswerTags.ts';

const own = (firstName: string, answer: AttendanceAnswer | null) => OwnAttendance.create({ eventId: 'event', memberId: firstName, firstName, answer });
const icons = (...attendances: OwnAttendance[]) => getOwnAnswerTags(attendances).map(tag => tag.icon);

test('shows nothing when the event is not meant for the user', () => {
    expect(icons()).toEqual([]);
});

test('asks for an answer until everyone in the family answered', () => {
    expect(icons(own('Lotte', null))).toEqual(['help']);
    expect(icons(own('Lotte', AttendanceAnswer.Present), own('Mats', null))).toEqual(['help']);
    expect(icons(own('Lotte', AttendanceAnswer.Present), own('Mats', AttendanceAnswer.Absent))).toEqual(['success', 'canceled']);
});
