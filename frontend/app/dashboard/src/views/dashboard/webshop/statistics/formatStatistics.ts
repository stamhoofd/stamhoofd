import { Formatter } from '@stamhoofd/utility';
import { StatisticsMetric } from './webshopStatistics';

/** One euro in the unit of all prices. */
const euro = 1_0000;

function isPrice(metric: StatisticsMetric) {
    return metric === StatisticsMetric.Revenue || metric === StatisticsMetric.Average;
}

export function formatMetric(value: number, metric: StatisticsMetric) {
    return isPrice(metric) ? Formatter.price(value) : Formatter.integer(value);
}

/** Leaves out the cents of a large amount, so there is room for a percentage next to it. */
export function formatShortMetric(value: number, metric: StatisticsMetric) {
    return formatMetric(isPrice(metric) && Math.abs(value) >= 10_000 * euro ? Math.round(value / euro) * euro : value, metric);
}

/** Shortens thousands on the axis, such as € 1,5k. Written in full when the short text would not be exact. */
export function formatAxis(value: number, metric: StatisticsMetric) {
    const thousands = value / (isPrice(metric) ? 1000 * euro : 1000);
    if (thousands < 1 || Math.abs(thousands * 100 - Math.round(thousands * 100)) > 0.0001) {
        return formatMetric(value, metric);
    }
    return `${isPrice(metric) ? '€\u00A0' : ''}${Formatter.float(thousands, { maximumFractionDigits: 2 })}k`;
}

export function formatTickets(amount: number) {
    return Formatter.pluralText(amount, $t('ticket'), $t('tickets'));
}

export function formatItems(amount: number) {
    return Formatter.pluralText(amount, $t('%12Q'), $t('%12S'));
}

export function formatOrders(amount: number) {
    return Formatter.pluralText(amount, $t('%aHi'), $t('%aRK'));
}
