import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer } from '@stamhoofd/structures/attendance/Attendance.js';
import { getAnswerStatus } from './attendanceStatus.ts';

type Tag = { icon: string; label: string; variant: 'success' | 'warning' | 'error' | 'primary' };

/** What a list of events shows about the answers of one user, for the members of that user an event is meant for. */
export function getOwnAnswerTags(attendances: OwnAttendance[]): Tag[] {
    if (attendances.some(a => !a.answer)) {
        return [{ icon: 'help', variant: 'primary', label: attendances.length === 1 ? $t('Kom je?') : $t('Wie komt er?') }];
    }
    return attendances.map((attendance) => {
        const { icon, variant } = getAnswerStatus(attendance.answer);
        const label = attendances.length === 1 ? getLabel(attendance.answer!) : getLabelWithName(attendance.answer!, attendance.firstName);
        return { icon, variant: variant as Tag['variant'], label };
    });
}

function getLabel(answer: AttendanceAnswer) {
    switch (answer) {
        case AttendanceAnswer.Present: return $t('Je komt');
        case AttendanceAnswer.Maybe: return $t('Je komt misschien');
        case AttendanceAnswer.Absent: return $t('Je komt niet');
    }
}

function getLabelWithName(answer: AttendanceAnswer, name: string) {
    switch (answer) {
        case AttendanceAnswer.Present: return $t('{name} komt', { name });
        case AttendanceAnswer.Maybe: return $t('{name} komt misschien', { name });
        case AttendanceAnswer.Absent: return $t('{name} komt niet', { name });
    }
}
