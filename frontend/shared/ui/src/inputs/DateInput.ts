/** A day in the calendar, without a time or time zone. `month` runs from 1 to 12. */
export type CalendarDate = {
    year: number;
    month: number;
    day: number;
};

export function daysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Negative when `a` is before `b`, positive when after, 0 on the same day. */
export function compareCalendarDates(a: CalendarDate, b: CalendarDate): number {
    return (a.year - b.year) || (a.month - b.month) || (a.day - b.day);
}
