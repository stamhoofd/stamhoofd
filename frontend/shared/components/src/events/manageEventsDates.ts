import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

/**
 * An activity stays upcoming until the day after it ended.
 *
 * The start date has an index, the end date has none. The lower limit on the start date keeps the database from
 * reading every past activity: it reads those of the last year. An activity that started more than a year ago is left out.
 */
export function getUpcomingEventsFilter(now = new Date()): StamhoofdFilter {
    const today = Formatter.luxon(now).startOf('day');

    return {
        endDate: {
            $gte: today.toJSDate(),
        },
        startDate: {
            $gte: today.minus({ years: 1 }).toJSDate(),
        },
    };
}

/**
 * 12:00 - 14:00 on the given day, or tomorrow when no day is given.
 */
export function getNewEventDates(day?: Date): { startDate: Date; endDate: Date } {
    const date = day ? Formatter.luxon(day) : Formatter.luxon().plus({ days: 1 });

    return {
        startDate: date.set({ hour: 12, minute: 0, second: 0, millisecond: 0 }).toJSDate(),
        endDate: date.set({ hour: 14, minute: 0, second: 0, millisecond: 0 }).toJSDate(),
    };
}
