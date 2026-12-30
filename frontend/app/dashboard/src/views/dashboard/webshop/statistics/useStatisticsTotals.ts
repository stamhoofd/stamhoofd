import type { PrivateOrderWithTickets, PrivateWebshop } from '@stamhoofd/structures';
import { ProductType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed } from 'vue';
import { formatItems, formatMetric, formatShare, formatShortMetric, formatTickets, getChange } from './formatStatistics';
import type { StatisticsMetricTab } from './StatisticsMetricTab';
import type { useStatisticsComparison } from './useStatisticsComparison';
import { isInRange } from './useStatisticsPeriod';
import type { useStatisticsPreferences } from './useStatisticsPreferences';
import type { DateRange, ItemScope } from './webshopStatistics';
import { getCountedProducts, getOccupancy, getTotalCapacity } from './statisticsStock';
import { getMetricValue, getTotals, StatisticsMetric, StatisticsPeriod } from './webshopStatistics';

/** The numbers in the tabs above the chart, and which of them is chosen. */
export function useStatisticsTotals({ orders, webshop, filtered, selected, scope, hasOrderFilter, period, periodRange, todayRange, preferences: { preferences, savePreferences }, comparison: { comparedTotals, isWithLater } }: {
    /** All orders, those that match the filters, and those that are also in the period. */
    orders: Readonly<Ref<PrivateOrderWithTickets[] | null>>;
    filtered: Readonly<Ref<PrivateOrderWithTickets[]>>;
    selected: Readonly<Ref<PrivateOrderWithTickets[]>>;
    webshop: Readonly<Ref<PrivateWebshop | null>>;
    scope: Readonly<Ref<ItemScope>>;
    hasOrderFilter: Readonly<Ref<boolean>>;
    period: Readonly<Ref<StatisticsPeriod>>;
    periodRange: Readonly<Ref<DateRange | null>>;
    todayRange: Readonly<Ref<DateRange | null>>;
    preferences: Pick<ReturnType<typeof useStatisticsPreferences>, 'preferences' | 'savePreferences'>;
    comparison: Pick<ReturnType<typeof useStatisticsComparison>, 'comparedTotals' | 'isWithLater'>;
}) {
    // Before the event starts, a zero for the scanned tickets says nothing. After it, the total stays with every filter.
    const hasScannedTickets = computed(() => !!orders.value?.some(order => order.tickets.some(ticket => ticket.scannedAt)));

    const metric = computed({
        get: () => {
            const metric = preferences.value.metric ?? StatisticsMetric.Revenue;
            // Without scans, their total is gone
            return metric === StatisticsMetric.Scans && !hasScannedTickets.value ? StatisticsMetric.Revenue : metric;
        },
        set: metric => savePreferences({ metric }),
    });

    const totals = computed(() => getTotals(selected.value, scope.value));
    const ordersToday = computed(() => selected.value.filter(order => isInRange(order.createdAt, todayRange.value)).length);
    // The tickets of all orders that were scanned in this period: who came does not depend on when the ticket was ordered
    const scanTotals = computed(() => getTotals(filtered.value, scope.value, periodRange.value));

    // Before there are orders, the articles of the webshop tell it
    const onlyTickets = computed(() => totals.value.items > 0 ? totals.value.ticketItems === totals.value.items : !!webshop.value?.products.length && webshop.value.products.every(product => product.type === ProductType.Ticket));
    // The stock is about all orders, so it says nothing next to the numbers of a period or a part of the orders
    const showsStock = computed(() => period.value === StatisticsPeriod.All && !hasOrderFilter.value);
    const capacity = computed(() => showsStock.value ? getTotalCapacity(getCountedProducts(webshop.value, orders.value ?? []).filter(product => (!scope.value || scope.value(product)) && (!onlyTickets.value || product.type === ProductType.Ticket)), webshop.value, scope.value) : null);

    function getComparison(id: StatisticsMetric, before: number): Partial<StatisticsMetricTab> {
        const { openBalance } = totals.value;
        const value = getMetricValue(totals.value, id);
        const percentage = getChange(value, before);
        const text = formatMetric(value, id);
        const shortText = formatShortMetric(value, id);
        return {
            value: shortText,
            exactValue: shortText === text ? undefined : text,
            comparison: isWithLater.value ? undefined : { trend: value === before || percentage === 0 ? 'same' : value > before ? 'up' : 'down', percentage },
            detail: formatMetric(before, id),
            secondDetail: id === StatisticsMetric.Revenue ? getOpenText(openBalance) : undefined,
        };
    }

    function getOpenText(openBalance: number) {
        return openBalance > 0 && !scope.value ? $t('{price} openstaand', { price: Formatter.price(openBalance) }) : undefined;
    }

    function getDetail(id: StatisticsMetric): Partial<StatisticsMetricTab> {
        const { openBalance, orders, items, ticketItems } = totals.value;
        const { tickets, scannedTickets, onlyVouchers } = scanTotals.value;
        switch (id) {
            case StatisticsMetric.Revenue:
                return { detail: getOpenText(openBalance) };
            case StatisticsMetric.Orders:
                return ordersToday.value && period.value !== StatisticsPeriod.Today ? { detail: $t('{count} vandaag', { count: Formatter.integer(ordersToday.value) }) } : {};
            case StatisticsMetric.Items:
                if (ticketItems && ticketItems < items) {
                    return { detail: formatTickets(ticketItems) };
                }
                return capacity.value ? { progress: getOccupancy(capacity.value, onlyTickets.value), detail: $t('{count} beschikbaar', { count: Formatter.integer(capacity.value.remaining) }) } : {};
            case StatisticsMetric.Average:
                return orders ? { detail: items === orders ? $t('1 artikel') : $t('{count} artikels', { count: Formatter.float(Math.round(items / orders * 10) / 10) }) } : {};
            case StatisticsMetric.Scans:
                return {
                    progress: tickets ? { share: scannedTickets / tickets, text: $t('{percentage} gescand', { percentage: formatShare(scannedTickets / tickets) }) } : undefined,
                    detail: tickets ? $t('van {total}', { total: (onlyVouchers ? formatItems : formatTickets)(tickets) }) : undefined,
                };
        }
    }

    const names = computed((): Record<StatisticsMetric, string> => ({
        [StatisticsMetric.Revenue]: $t('%a2i'),
        [StatisticsMetric.Orders]: $t('%1JX'),
        [StatisticsMetric.Items]: onlyTickets.value ? $t('Verkochte tickets') : $t('Verkochte artikels'),
        [StatisticsMetric.Average]: $t('Per bestelling'),
        [StatisticsMetric.Scans]: $t('%V1'),
    }));

    const metrics = computed((): StatisticsMetricTab[] => [
        { id: StatisticsMetric.Revenue, testId: 'graph-value' },
        { id: StatisticsMetric.Orders, testId: 'statistics-orders-count' },
        { id: StatisticsMetric.Items, testId: 'statistics-items-count' },
        { id: StatisticsMetric.Average, testId: 'statistics-orders-average' },
        ...(hasScannedTickets.value ? [{ id: StatisticsMetric.Scans, testId: 'statistics-tickets-scanned', detailTestId: 'statistics-tickets-count' }] : []),
    ].map(item => ({
        ...item,
        name: names.value[item.id],
        value: formatMetric(getMetricValue(item.id === StatisticsMetric.Scans ? scanTotals.value : totals.value, item.id), item.id),
        ...(comparedTotals.value && item.id !== StatisticsMetric.Scans ? getComparison(item.id, getMetricValue(comparedTotals.value, item.id)) : getDetail(item.id)),
    })));

    return { metric, metrics, names, totals, scanTotals, onlyTickets, showsStock };
}
