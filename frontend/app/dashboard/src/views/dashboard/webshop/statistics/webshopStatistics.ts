import { OrderStatus, ProductType } from '@stamhoofd/structures';
import type { CartItem, PrivateOrderWithTickets, Product, TicketPrivate } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

export enum StatisticsMetric {
    Revenue = 'Revenue',
    Orders = 'Orders',
    Items = 'Items',
    Average = 'Average',
    Scans = 'Scans',
}

export enum StatisticsInterval {
    Quarter = 'Quarter',
    Hour = 'Hour',
    Day = 'Day',
    Week = 'Week',
    Month = 'Month',
    Year = 'Year',
}

export enum StatisticsPeriod {
    All = 'All',
    Today = 'Today',
    Week = 'Week',
    Month = 'Month',
    Quarter = 'Quarter',
    HalfYear = 'HalfYear',
    Year = 'Year',
    /** Dates that the user chose. */
    Custom = 'Custom',
}

export type DateRange = { start: Date; end: Date };

export function isInRange(date: Date, range: DateRange | null) {
    return !range || (date >= range.start && date <= range.end);
}

/**
 * Chooses which cart items count. Without a price, it tells whether an article can count at one of its prices. Null counts
 * everything, including delivery costs and administration fees.
 */
export type ItemScope = ((product: Product, priceId?: string) => boolean) | null;

export function countsInStatistics(order: PrivateOrderWithTickets) {
    return order.status !== OrderStatus.Canceled && order.status !== OrderStatus.Deleted;
}

export function getItems(order: PrivateOrderWithTickets, scope: ItemScope) {
    return scope ? order.data.cart.items.filter(item => scope(item.product, item.productPrice.id)) : order.data.cart.items;
}

export function getRevenue(order: PrivateOrderWithTickets, scope: ItemScope) {
    return scope ? getItems(order, scope).reduce((total, item) => total + item.getPriceWithDiscounts(), 0) : order.data.totalPrice;
}

export function getItemCount(order: PrivateOrderWithTickets, scope: ItemScope) {
    return getItems(order, scope).reduce((total, item) => total + item.amount, 0);
}

/** The tickets of an order with the cart item they belong to. A ticket for the whole order has no item. */
export function getTickets(order: PrivateOrderWithTickets, scope: ItemScope): { ticket: TicketPrivate; item: CartItem | null }[] {
    const items = new Map(order.data.cart.items.map(item => [item.id, item]));
    return order.tickets
        .map(ticket => ({ ticket, item: (ticket.itemId ? items.get(ticket.itemId) : null) ?? null }))
        .filter(({ item }) => !scope || !item || scope(item.product, item.productPrice.id));
}

/**
 * The tickets for an event. Vouchers, such as for drinks, only count when there is nothing else, such as after choosing
 * that article, or when only vouchers are scanned.
 */
export function getScanTickets(orders: PrivateOrderWithTickets[], scope: ItemScope): { tickets: TicketPrivate[]; onlyVouchers: boolean } {
    const all = orders.flatMap(order => getTickets(order, scope));
    const isVoucher = ({ item }: { item: CartItem | null }) => item?.product.type === ProductType.Voucher;
    const tickets = all.filter(entry => !isVoucher(entry)).map(({ ticket }) => ticket);
    const vouchers = all.filter(isVoucher).map(({ ticket }) => ticket);
    const hasScans = (tickets: TicketPrivate[]) => tickets.some(ticket => ticket.scannedAt);
    const onlyVouchers = vouchers.length > 0 && (!tickets.length || (hasScans(vouchers) && !hasScans(tickets)));
    return { tickets: onlyVouchers ? vouchers : tickets, onlyVouchers };
}

/** Whether a ticket is scanned, in this period if there is one. */
export function isScanned(ticket: TicketPrivate, period: DateRange | null) {
    return !!ticket.scannedAt && isInRange(ticket.scannedAt, period);
}

export type StatisticsTotals = {
    revenue: number;
    orders: number;
    items: number;
    average: number;
    /** What still has to be paid for whole orders: a payment is not linked to one article. */
    openBalance: number;
    /** The sold articles that are a ticket, also when the ticket itself is not made yet because the order is not paid. */
    ticketItems: number;
    /** The tickets that are made, or the vouchers when only those count. */
    tickets: number;
    scannedTickets: number;
    onlyVouchers: boolean;
};

/** `scanPeriod`: only counts the tickets as scanned that were scanned then. */
export function getTotals(orders: PrivateOrderWithTickets[], scope: ItemScope, scanPeriod: DateRange | null = null): StatisticsTotals {
    const { tickets, onlyVouchers } = getScanTickets(orders, scope);
    const totals: StatisticsTotals = { revenue: 0, orders: orders.length, items: 0, average: 0, openBalance: 0, ticketItems: 0, tickets: tickets.length, scannedTickets: tickets.filter(ticket => isScanned(ticket, scanPeriod)).length, onlyVouchers };
    for (const order of orders) {
        totals.revenue += getRevenue(order, scope);
        totals.items += getItemCount(order, scope);
        totals.ticketItems += getItemCount(order, (product, priceId) => product.type === ProductType.Ticket && (!scope || scope(product, priceId)));
        if (order.openBalance > 0) {
            totals.openBalance += order.openBalance;
        }
    }
    totals.average = orders.length ? Math.round(totals.revenue / orders.length) : 0;
    return totals;
}

export function getMetricValue(totals: StatisticsTotals, metric: StatisticsMetric) {
    switch (metric) {
        case StatisticsMetric.Revenue: return totals.revenue;
        case StatisticsMetric.Orders: return totals.orders;
        case StatisticsMetric.Items: return totals.items;
        case StatisticsMetric.Average: return totals.average;
        case StatisticsMetric.Scans: return totals.scannedTickets;
    }
}

/** The difference per number of days and per hour: looking up the time zone is slow for thousands of orders. */
const shifts = new Map<number, Map<number, number>>();

/** Moves a date by whole days, and keeps its time when the clock changes in between. */
export function shiftDate(date: Date, days: number) {
    if (!days) {
        return date;
    }
    const differences = shifts.get(days) ?? new Map<number, number>();
    shifts.set(days, differences);
    const hour = Math.floor(date.getTime() / (60 * 60 * 1000));
    const difference = differences.get(hour) ?? Formatter.luxon(date).plus({ days }).toMillis() - date.getTime();
    differences.set(hour, difference);
    return new Date(date.getTime() + difference);
}

export function getDaysBetween(from: Date, to: Date) {
    return Math.round(Formatter.luxon(to).startOf('day').diff(Formatter.luxon(from).startOf('day'), 'days').days);
}

export function getOrderRange(orders: PrivateOrderWithTickets[]): DateRange | null {
    if (!orders.length) {
        return null;
    }
    const times = orders.map(order => order.createdAt.getTime());
    return {
        start: Formatter.luxon(new Date(times.reduce((a, b) => Math.min(a, b)))).startOf('day').toJSDate(),
        end: Formatter.luxon(new Date(times.reduce((a, b) => Math.max(a, b)))).endOf('day').toJSDate(),
    };
}

export function getScanRange(orders: PrivateOrderWithTickets[], scope: ItemScope, period: DateRange | null): DateRange | null {
    const times = getScanTickets(orders, scope).tickets.flatMap(ticket => ticket.scannedAt && isScanned(ticket, period) ? [ticket.scannedAt.getTime()] : []);
    if (!times.length) {
        return null;
    }
    return { start: new Date(times.reduce((a, b) => Math.min(a, b))), end: new Date(times.reduce((a, b) => Math.max(a, b))) };
}
