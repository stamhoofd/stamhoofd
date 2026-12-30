import { Formatter } from '@stamhoofd/utility';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed } from 'vue';
import type { StatisticsChoice } from './StatisticsChoice';
import type { useStatisticsPreferences } from './useStatisticsPreferences';
import type { DateRange } from './webshopStatistics';
import { getOrderRange, StatisticsPeriod } from './webshopStatistics';

export function isInRange(date: Date, range: DateRange | null) {
    return !range || (date >= range.start && date <= range.end);
}

/** The period that the user chose. `now` moves along while the page stays open, also after midnight. */
export function useStatisticsPeriod({ preferences, savePreferences }: Pick<ReturnType<typeof useStatisticsPreferences>, 'preferences' | 'savePreferences'>, orders: Readonly<Ref<PrivateOrderWithTickets[] | null>>, now: Readonly<Ref<Date>>) {
    const period = computed({
        get: () => {
            const period = preferences.value.period ?? StatisticsPeriod.All;
            // The dates are only for the webshop they were chosen in
            return period === StatisticsPeriod.Custom && !preferences.value.range ? StatisticsPeriod.All : period;
        },
        set: period => savePreferences({ period }),
    });
    const periodOptions: DropdownOption<StatisticsPeriod>[] = [
        { value: StatisticsPeriod.All, label: $t('%bW') },
        { value: StatisticsPeriod.Today, label: $t('%gd') },
        { value: StatisticsPeriod.Week, label: $t('7 dagen') },
        { value: StatisticsPeriod.Month, label: $t('1 maand') },
        { value: StatisticsPeriod.Quarter, label: $t('3 maanden') },
        { value: StatisticsPeriod.HalfYear, label: $t('6 maanden') },
        { value: StatisticsPeriod.Year, label: $t('1 jaar') },
    ];

    /** The start of the day, as a number so it only changes at midnight. */
    const today = computed(() => Formatter.luxon(now.value).startOf('day').toMillis());

    function getPeriodRange(period: StatisticsPeriod): DateRange | null {
        const { range } = preferences.value;
        const start = Formatter.luxon(new Date(today.value));
        const end = start.endOf('day').toJSDate();
        switch (period) {
            case StatisticsPeriod.All: return null;
            case StatisticsPeriod.Custom: return range ? { start: Formatter.luxon(range.start).startOf('day').toJSDate(), end: Formatter.luxon(range.end).endOf('day').toJSDate() } : null;
            case StatisticsPeriod.Today: return { start: start.toJSDate(), end };
            case StatisticsPeriod.Week: return { start: start.minus({ days: 6 }).toJSDate(), end };
            case StatisticsPeriod.Month: return { start: start.minus({ months: 1 }).toJSDate(), end };
            case StatisticsPeriod.Quarter: return { start: start.minus({ months: 3 }).toJSDate(), end };
            case StatisticsPeriod.HalfYear: return { start: start.minus({ months: 6 }).toJSDate(), end };
            case StatisticsPeriod.Year: return { start: start.minus({ years: 1 }).toJSDate(), end };
        }
    }

    const periodRange = computed(() => getPeriodRange(period.value));
    const todayRange = computed(() => getPeriodRange(StatisticsPeriod.Today));

    const customRangeText = computed(() => period.value === StatisticsPeriod.Custom && periodRange.value ? Formatter.dateRangeShort(periodRange.value.start, periodRange.value.end) : undefined);
    const customRange = computed((): StatisticsChoice['range'] => {
        const end = Formatter.luxon(new Date(today.value)).endOf('day').toJSDate();
        return {
            label: $t('%1cz'),
            description: customRangeText.value,
            // Starts with what is shown now
            initial: periodRange.value ?? { start: getOrderRange(orders.value ?? [])?.start ?? end, end },
            max: end,
            choose: range => savePreferences({ period: StatisticsPeriod.Custom, range }),
        };
    });

    return { period, periodOptions, periodRange, todayRange, customRange, customRangeText };
}
