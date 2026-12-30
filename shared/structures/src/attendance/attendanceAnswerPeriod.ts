import { Formatter } from '@stamhoofd/utility';
import type { Event } from '../Event.js';

type EventForAnswers = Pick<Event, 'startDate' | 'endDate'> & {
    meta: Pick<Event['meta'], 'attendanceDaysBefore'>;
};

export const maxAttendanceDaysBefore = 365;

/** Until when members can answer: the end, the start, or the same hour as the start a number of days earlier. */
export function getAttendanceDeadline(event: EventForAnswers): Date {
    if (event.meta.attendanceDaysBefore === null) {
        return event.endDate;
    }
    return Formatter.luxon(event.startDate)
        .minus({ days: event.meta.attendanceDaysBefore })
        .toJSDate();
}

/** Whether members can answer now. Administrators can always change an answer. */
export function isAttendanceAnswerOpen(event: EventForAnswers, now = new Date()): boolean {
    return now < getAttendanceDeadline(event);
}
