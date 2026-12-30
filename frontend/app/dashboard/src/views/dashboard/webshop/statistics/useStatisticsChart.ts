import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed } from 'vue';
import { formatAxis, formatItems, formatMetric, formatTickets } from './formatStatistics';
import type { useStatisticsComparison } from './useStatisticsComparison';
import type { useStatisticsPreferences } from './useStatisticsPreferences';
import type { DateRange, ItemScope, StatisticsTotals } from './webshopStatistics';
import { getAvailableIntervals, getDefaultInterval, getSeries, getTotalMoments } from './statisticsSeries';
import { getDaysBetween, getOrderRange, getScanRange, isInRange, shiftDate, StatisticsInterval, StatisticsMetric } from './webshopStatistics';

/** The chart of the chosen metric, and in which intervals it is shown. */
export function useStatisticsChart({ metric, metricNames, name, orders, filtered, selected, scope, periodRange, now, scanTotals, preferences: { preferences, savePreferences }, comparison: { comparedOrders, isWithWebshop, futureEnd } }: {
    metric: Readonly<Ref<StatisticsMetric>>;
    metricNames: Readonly<Ref<Record<StatisticsMetric, string>>>;
    /** The name of the webshop. */
    name: Readonly<Ref<string>>;
    /** All orders, those that match the filters, and those that are also in the period. */
    orders: Readonly<Ref<PrivateOrderWithTickets[] | null>>;
    filtered: Readonly<Ref<PrivateOrderWithTickets[]>>;
    selected: Readonly<Ref<PrivateOrderWithTickets[]>>;
    scope: Readonly<Ref<ItemScope>>;
    periodRange: Readonly<Ref<DateRange | null>>;
    now: Readonly<Ref<Date>>;
    scanTotals: Readonly<Ref<StatisticsTotals>>;
    preferences: Pick<ReturnType<typeof useStatisticsPreferences>, 'preferences' | 'savePreferences'>;
    comparison: Pick<ReturnType<typeof useStatisticsComparison>, 'comparedOrders' | 'isWithWebshop' | 'futureEnd'>;
}) {
    const chartRange = computed((): DateRange | null => {
        if (metric.value === StatisticsMetric.Scans) {
            return getScanRange(filtered.value, scope.value, periodRange.value);
        }
        if (periodRange.value) {
            const { start, end } = periodRange.value;
            return { start, end: futureEnd.value && futureEnd.value > end ? futureEnd.value : end };
        }
        const range = getOrderRange(selected.value);
        // Up to the last order without the filters, so it shows when an article was not sold anymore
        const last = getOrderRange(orders.value ?? []);
        if (range && last) {
            range.end = last.end;
        }
        const other = isWithWebshop.value && comparedOrders.value ? getOrderRange(comparedOrders.value.orders) : null;
        if (!range || !other) {
            return range;
        }
        const shiftDays = comparedOrders.value!.shiftDays;
        return {
            start: new Date(Math.min(range.start.getTime(), shiftDate(other.start, shiftDays).getTime())),
            end: new Date(Math.max(range.end.getTime(), futureEnd.value?.getTime() ?? Math.min(shiftDate(other.end, shiftDays).getTime(), Formatter.luxon(now.value).endOf('day').toMillis()))),
        };
    });

    const canAddUp = computed(() => metric.value !== StatisticsMetric.Average);
    const intervals = computed(() => chartRange.value ? getAvailableIntervals(chartRange.value) : []);

    /** A running total or an interval. An interval that does not fit the period is replaced by one that does. */
    const display = computed({
        get: () => {
            // Two webshops are easiest to compare by what was sold up to each day
            const chosen = metric.value === StatisticsMetric.Scans
                ? preferences.value.scanDisplay ?? 'total'
                : preferences.value.display ?? (isWithWebshop.value ? 'total' : null);
            if (chosen === 'total' ? canAddUp.value : chosen && intervals.value.includes(chosen)) {
                return chosen;
            }
            return chartRange.value ? getDefaultInterval(chartRange.value) : null;
        },
        set: display => savePreferences({ [metric.value === StatisticsMetric.Scans ? 'scanDisplay' : 'display']: display ?? undefined }),
    });

    const intervalNames: Record<StatisticsInterval, string> = {
        [StatisticsInterval.Quarter]: $t('Per kwartier'),
        [StatisticsInterval.Hour]: $t('Per uur'),
        [StatisticsInterval.Day]: $t('Per dag'),
        [StatisticsInterval.Week]: $t('Per week'),
        [StatisticsInterval.Month]: $t('Per maand'),
        [StatisticsInterval.Year]: $t('%1aT'),
    };

    const displayOptions = computed((): DropdownOption[] => {
        const options = Formatter.uniqueArray([...intervals.value, ...(display.value && display.value !== 'total' ? [display.value] : [])]);
        return [
            ...Object.values(StatisticsInterval).filter(interval => options.includes(interval)).map(interval => ({ value: interval, label: intervalNames[interval] })),
            ...(canAddUp.value ? [{ value: 'total', label: $t('Opgeteld') }] : []),
        ];
    });

    function getLabel(date: Date, interval: StatisticsInterval, days: number) {
        const luxon = Formatter.luxon(date);
        switch (interval) {
            case StatisticsInterval.Quarter:
            case StatisticsInterval.Hour:
                return days > 0 ? `${Formatter.weekDayShort(date)} ${Formatter.time(date)}` : Formatter.time(date);
            case StatisticsInterval.Month:
                return `${Formatter.monthShort(luxon.month)} ${luxon.year}`;
            case StatisticsInterval.Year:
                return Formatter.year(date).toString();
            default:
                return `${luxon.day} ${Formatter.monthShort(luxon.month)}${days > 365 ? ` ${luxon.year}` : ''}`;
        }
    }

    function getTitle(date: Date, interval: StatisticsInterval) {
        switch (interval) {
            case StatisticsInterval.Quarter:
            case StatisticsInterval.Hour:
                return `${Formatter.dateWithDay(date)}, ${Formatter.time(date)}`;
            case StatisticsInterval.Day:
                return Formatter.capitalizeFirstLetter(Formatter.dateWithDay(date));
            case StatisticsInterval.Week:
                return $t('%ZjI', { date: Formatter.date(date, true) });
            case StatisticsInterval.Month:
                return `${Formatter.capitalizeFirstLetter(Formatter.month(date))} ${Formatter.year(date)}`;
            case StatisticsInterval.Year:
                return Formatter.year(date).toString();
        }
    }

    /** The end of the line that is compared with. It also stops at today for the other webshop, when that is still open. */
    function getComparedUntil(shiftDays: number, now: Date) {
        const otherToday = shiftDate(now, shiftDays);
        return futureEnd.value || otherToday < now ? otherToday : now;
    }

    const chart = computed(() => {
        const range = chartRange.value;
        if (!range || !display.value) {
            return null;
        }
        const cumulative = display.value === 'total';
        const days = getDaysBetween(range.start, range.end);
        // People arrive within a few hours, also when there are several days
        const isScanTotal = cumulative && metric.value === StatisticsMetric.Scans;
        const totalInterval = isScanTotal && days > 0 && days <= 14
            ? StatisticsInterval.Hour
            // A running total of a few months keeps a point per day
            : days > 2 && days <= 400 ? StatisticsInterval.Day : getDefaultInterval(range);
        const interval = display.value !== 'total' ? display.value : totalInterval;
        const { tickets, onlyVouchers } = scanTotals.value;
        // Starts before the first scan, so the line starts at zero
        const lead = interval === StatisticsInterval.Quarter ? { minutes: 15 } : interval === StatisticsInterval.Hour ? { hours: 1 } : { days: 1 };
        const start = isScanTotal ? Formatter.luxon(range.start).minus(lead).toJSDate() : range.start;
        // The rest of today is only shown when the comparison has something there
        const end = new Date(Math.max(start.getTime(), (futureEnd.value || range.end < now.value ? range.end : now.value).getTime()));
        const options = { metric: metric.value, range: { start, end }, interval, cumulative };
        const { dates: starts, values } = getSeries(metric.value === StatisticsMetric.Scans ? filtered.value : selected.value, { ...options, scope: scope.value, until: now.value, scanPeriod: periodRange.value, includesLater: true });
        const dates = cumulative ? getTotalMoments(starts, interval, end, now.value) : starts;
        const other = metric.value === StatisticsMetric.Scans ? null : comparedOrders.value;
        const scanShares = isScanTotal ? values.map(value => value === null ? null : value / tickets * 100) : [];
        return {
            name: metricNames.value[metric.value],
            label: !other ? metricNames.value[metric.value] : isWithWebshop.value ? name.value : $t('Deze periode'),
            labels: dates.map(date => getLabel(date, interval, days)),
            titles: dates.map(date => getTitle(date, interval)),
            // The scanned tickets fill up to all tickets. The first scans get more height.
            values: isScanTotal ? scanShares : values,
            maximum: isScanTotal ? [50, 75].find(maximum => scanShares.every(share => (share ?? 0) <= maximum)) ?? 100 : undefined,
            compare: other
                ? { label: other.name, values: getSeries(other.orders.filter(order => !periodRange.value || isInRange(shiftDate(order.createdAt, other.shiftDays), range)), { ...options, scope: other.scope, shiftDays: other.shiftDays, until: getComparedUntil(other.shiftDays, now.value), now: now.value }).values }
                : null,
            format: (value: number) => isScanTotal ? `${Math.round(value)}% · ${(onlyVouchers ? formatItems : formatTickets)(Math.round(value / 100 * tickets))}` : formatMetric(value, metric.value),
            formatAxis: (value: number) => isScanTotal ? `${value}%` : formatAxis(value, metric.value),
        };
    });

    return { chart, display, displayOptions };
}
