import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { DateTime } from 'luxon';
import { getItemCount, getRevenue, getScanTickets, isScanned, shiftDate, StatisticsInterval, StatisticsMetric } from './webshopStatistics';
import type { DateRange, ItemScope } from './webshopStatistics';

const intervals: Record<StatisticsInterval, { unit: 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'; count: number }> = {
    [StatisticsInterval.Quarter]: { unit: 'minute', count: 15 },
    [StatisticsInterval.Hour]: { unit: 'hour', count: 1 },
    [StatisticsInterval.Day]: { unit: 'day', count: 1 },
    [StatisticsInterval.Week]: { unit: 'week', count: 1 },
    [StatisticsInterval.Month]: { unit: 'month', count: 1 },
    [StatisticsInterval.Year]: { unit: 'year', count: 1 },
};

const day = 24 * 60 * 60 * 1000;

/** The interval that gives a readable number of bars. */
export function getDefaultInterval(range: DateRange): StatisticsInterval {
    const days = (range.end.getTime() - range.start.getTime()) / day;
    if (days <= 0.5) {
        return StatisticsInterval.Quarter;
    }
    if (days <= 2) {
        return StatisticsInterval.Hour;
    }
    if (days <= 75) {
        return StatisticsInterval.Day;
    }
    if (days <= 400) {
        return StatisticsInterval.Week;
    }
    return days <= 3650 ? StatisticsInterval.Month : StatisticsInterval.Year;
}

/** Leaves out the intervals that would give one bar, or too many bars to tell them apart. */
export function getAvailableIntervals(range: DateRange): StatisticsInterval[] {
    return Object.values(StatisticsInterval).filter((interval) => {
        const { unit, count } = intervals[interval];
        const duration = { minute: day / 24 / 60, hour: day / 24, day, week: 7 * day, month: 30 * day, year: 365 * day }[unit] * count;
        const bars = (range.end.getTime() - range.start.getTime()) / duration;
        // Weeks stay available for five years: seasons are easier to recognize in them than in months
        return bars > (interval === StatisticsInterval.Year ? 1 : 1.5) && bars <= (interval === StatisticsInterval.Week ? 261 : 130);
    });
}

function startOfInterval(date: DateTime, interval: StatisticsInterval) {
    const { unit, count } = intervals[interval];
    const start = date.startOf(unit);
    return count === 1 ? start : start.set({ minute: Math.floor(start.minute / count) * count });
}

function getBuckets(range: DateRange, interval: StatisticsInterval): Date[] {
    const { unit, count } = intervals[interval];
    const buckets: Date[] = [];
    let date = startOfInterval(Formatter.luxon(range.start), interval);
    while (date.toJSDate() <= range.end) {
        buckets.push(date.toJSDate());
        date = date.plus({ [unit]: count });
    }
    return buckets;
}

/**
 * The moment that each running total is about. A total per hour or quarter counts up to the end of that interval, and the
 * last one up to now or the end of the range.
 */
export function getTotalMoments(dates: Date[], interval: StatisticsInterval, end: Date, now: Date): Date[] {
    if (interval !== StatisticsInterval.Quarter && interval !== StatisticsInterval.Hour) {
        return dates;
    }
    const { unit, count } = intervals[interval];
    return dates.map((date) => {
        const next = Formatter.luxon(date).plus({ [unit]: count }).toJSDate();
        if (date <= now && next > now) {
            return now < end ? now : end;
        }
        return next < end ? next : end;
    });
}

function findBucket(buckets: Date[], date: Date) {
    let low = 0;
    let high = buckets.length - 1;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (buckets[middle] <= date) {
            low = middle;
        } else {
            high = middle - 1;
        }
    }
    return low;
}

/**
 * The value of a metric per interval.
 *
 * `shiftDays` moves the orders in time, to put another period or webshop on the same axis. `until` leaves out the
 * intervals that did not start yet, instead of drawing a flat line. `now` counts the interval of today up to this moment,
 * like the totals of a comparison. `includesLater` counts what is later than the end or `until` in the last interval: an
 * order or scan can be a bit in the future when the clock of this device is behind. An average has no value without orders.
 */
export function getSeries(orders: PrivateOrderWithTickets[], { metric, scope, range, interval, cumulative = false, shiftDays = 0, until = null, now = null, scanPeriod = null, includesLater = false }: {
    metric: StatisticsMetric;
    scope: ItemScope;
    range: DateRange;
    interval: StatisticsInterval;
    cumulative?: boolean;
    shiftDays?: number;
    until?: Date | null;
    now?: Date | null;
    scanPeriod?: DateRange | null;
    includesLater?: boolean;
}): { dates: Date[]; values: (number | null)[] } {
    const dates = getBuckets(range, interval);
    const values = dates.map(() => 0);
    const counts = dates.map(() => 0);
    const current = now && now <= range.end ? findBucket(dates, now) : -1;
    /** What follows after now in the current interval: only counts in the running total from the next interval. */
    let later = 0;

    const last = until && until < range.end ? until : range.end;
    const add = (date: Date, value: number) => {
        let shifted = shiftDate(date, shiftDays);
        if (includesLater && shifted > last) {
            shifted = last;
        }
        if (shifted < range.start) {
            // What was sold before the first day still counts in a running total
            if (cumulative) {
                values[0] += value;
                counts[0] += 1;
            }
            return;
        }
        if (shifted > range.end) {
            return;
        }
        const index = findBucket(dates, shifted);
        if (now && index === current && shifted > now) {
            later += value;
            return;
        }
        values[index] += value;
        counts[index] += 1;
    };

    for (const order of orders) {
        switch (metric) {
            case StatisticsMetric.Revenue:
            case StatisticsMetric.Average:
                add(order.createdAt, getRevenue(order, scope));
                break;
            case StatisticsMetric.Orders:
                add(order.createdAt, 1);
                break;
            case StatisticsMetric.Items:
                add(order.createdAt, getItemCount(order, scope));
                break;
        }
    }
    if (metric === StatisticsMetric.Scans) {
        for (const ticket of getScanTickets(orders, scope).tickets) {
            if (ticket.scannedAt && isScanned(ticket, scanPeriod)) {
                add(ticket.scannedAt, 1);
            }
        }
    }

    let total = 0;
    return {
        dates,
        values: values.map((value, index) => {
            total += value + (index === current + 1 && index > 0 ? later : 0);
            if (until && dates[index] > until) {
                return null;
            }
            if (metric === StatisticsMetric.Average) {
                return counts[index] ? Math.round(value / counts[index]) : null;
            }
            return cumulative ? total : value;
        }),
    };
}
