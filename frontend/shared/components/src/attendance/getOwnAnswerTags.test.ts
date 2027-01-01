import { AttendanceAnswer, OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test } from 'vitest';
import { getOwnAnswerTags } from './getOwnAnswerTags.ts';

const { Present, Absent } = AttendanceAnswer;
const own = (firstName: string, answer: AttendanceAnswer | null, isSelf = false) => OwnAttendance.create({ eventId: 'event', memberId: firstName, firstName, answer, isSelf });
const tags = (...attendances: OwnAttendance[]) => getOwnAnswerTags(attendances).map(({ icon, label }) => [icon, label]);

test('shows nothing when the event is not meant for the user', () => {
    expect(tags()).toEqual([]);
});

test('asks for an answer until everyone in the family answered', () => {
    expect(tags(own('Lotte', Present), own('Mats', null))).toEqual([['help', 'Wie komt er?']]);
    expect(tags(own('Lotte', Present), own('Mats', Absent))).toEqual([['success', 'Lotte komt'], ['canceled', 'Mats komt niet']]);
});

test('only says “you” to a member with an own account, and names the child of a parent', () => {
    expect(tags(own('Amira', null, true))).toEqual([['help', 'Kom je?']]);
    expect(tags(own('Amira', Present, true))).toEqual([['success', 'Je komt']]);
    expect(tags(own('Lotte', null))).toEqual([['help', 'Komt Lotte?']]);
    expect(tags(own('Lotte', Present))).toEqual([['success', 'Lotte komt']]);
});
