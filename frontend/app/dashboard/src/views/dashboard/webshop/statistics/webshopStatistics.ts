import { OrderPaymentStatus } from '@stamhoofd/components/filters/filter-builders/orders.ts';
import { getPaymentMethodThumbnail } from '@stamhoofd/components/payments/paymentIcons';
import { getProductDate, getProductIcon } from '@stamhoofd/components/webshops/productDisplay.ts';
import { checkoutMethodIcons } from '@stamhoofd/components/webshops/orderListMetadata';
import { CheckoutMethodType, OrderStatus, PaymentMethodHelper, PaymentStatus, PaymentType, ProductType } from '@stamhoofd/structures';
import type { CartItem, CartItemOption, OptionMenu, PaymentMethod, PrivateOrderWithTickets, PrivateWebshop, Product, TicketPrivate } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { DateTime } from 'luxon';
import { getNameWords } from './getNameWords';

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

/**
 * Chooses which cart items count. Without a price, it tells whether an article can count at one of its prices. Null counts
 * everything, including delivery costs and administration fees.
 */
export type ItemScope = ((product: Product, priceId?: string) => boolean) | null;

export function countsInStatistics(order: PrivateOrderWithTickets) {
    return order.status !== OrderStatus.Canceled && order.status !== OrderStatus.Deleted;
}

function getItems(order: PrivateOrderWithTickets, scope: ItemScope) {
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
function getScanTickets(orders: PrivateOrderWithTickets[], scope: ItemScope): { tickets: TicketPrivate[]; onlyVouchers: boolean } {
    const all = orders.flatMap(order => getTickets(order, scope));
    const isVoucher = ({ item }: { item: CartItem | null }) => item?.product.type === ProductType.Voucher;
    const tickets = all.filter(entry => !isVoucher(entry)).map(({ ticket }) => ticket);
    const vouchers = all.filter(isVoucher).map(({ ticket }) => ticket);
    const hasScans = (tickets: TicketPrivate[]) => tickets.some(ticket => ticket.scannedAt);
    const onlyVouchers = vouchers.length > 0 && (!tickets.length || (hasScans(vouchers) && !hasScans(tickets)));
    return { tickets: onlyVouchers ? vouchers : tickets, onlyVouchers };
}

/** Whether a ticket is scanned, in this period if there is one. */
function isScanned(ticket: TicketPrivate, period: DateRange | null) {
    return !!ticket.scannedAt && (!period || (ticket.scannedAt >= period.start && ticket.scannedAt <= period.end));
}

export type StatisticsTotals = {
    revenue: number;
    orders: number;
    items: number;
    average: number;
    /** What still has to be paid or given back for whole orders: a payment is not linked to one article. */
    openBalance: number;
    openOrders: number;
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
    const totals: StatisticsTotals = { revenue: 0, orders: orders.length, items: 0, average: 0, openBalance: 0, openOrders: 0, ticketItems: 0, tickets: tickets.length, scannedTickets: tickets.filter(ticket => isScanned(ticket, scanPeriod)).length, onlyVouchers };
    for (const order of orders) {
        totals.revenue += getRevenue(order, scope);
        totals.items += getItemCount(order, scope);
        totals.ticketItems += getItemCount(order, (product, priceId) => product.type === ProductType.Ticket && (!scope || scope(product, priceId)));
        if (order.openBalance > 0) {
            totals.openBalance += order.openBalance;
            totals.openOrders += 1;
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

/** How much of the stock or the seats is taken. */
export type Occupancy = {
    /** From 0 to 1. */
    share: number;
    text: string;
    total: number;
    remaining: number;
};

/** A part of a whole, such as the revenue of one article. */
export function formatPart(share: number) {
    if (share > 0.99 && share < 1) {
        return '> 99%';
    }
    return share > 0 && share < 0.01 ? '< 1%' : `${Math.round(share * 100)}%`;
}

/** The change in whole percentages, or null without an earlier value. Only -100% when nothing is left. */
export function getChange(value: number, before: number) {
    if (!before) {
        return null;
    }
    const percentage = Math.round((value - before) / before * 100);
    return percentage === -100 && value ? -99 : percentage;
}

/** Rounded down, so 100% always means everything. */
export function formatShare(share: number) {
    return share > 0 && share < 0.01 ? '< 1%' : `${Math.floor(share * 100 + 1e-9)}%`;
}

/** One row of a ranked list. */
export type StatisticsRow = {
    id: string;
    name: string;
    description?: string;
    occupancy?: Occupancy;
    thumbnail?: { src?: string; fit?: 'contain'; icon?: string; iconSize?: 'large'; variant?: 'gray' | 'white' | 'error' };
    /** The number of articles, orders or tickets. */
    amount: number;
    /** What the amount is made of, such as the options that were chosen. */
    parts?: StatisticsRow[];
    price?: number;
    /** Out of how many, such as the tickets that were sold. */
    maximum?: number | null;
    children?: StatisticsRow[];
    /** Whether the children are the prices of an article. */
    hasPrices?: boolean;
    /** A price with its own stock, of which nothing is left. */
    soldOut?: boolean;
};

function group<T>(values: T[], getRow: (value: T) => StatisticsRow | null): StatisticsRow[] {
    const rows = new Map<string, StatisticsRow>();
    for (const value of values) {
        const row = getRow(value);
        if (!row) {
            continue;
        }
        const existing = rows.get(row.id);
        if (!existing) {
            rows.set(row.id, row);
            continue;
        }
        existing.amount += row.amount;
        existing.price = existing.price === undefined ? undefined : existing.price + (row.price ?? 0);
        existing.maximum = (existing.maximum ?? 0) + (row.maximum ?? 0);
    }
    return [...rows.values()].sort((a, b) => b.amount - a.amount);
}

/** The photo of an article, or an icon without a photo. */
function getProductThumbnail(product: Product): StatisticsRow['thumbnail'] {
    return {
        src: product.images[0]?.getPathForSize(36, 36),
        icon: getProductIcon(product),
    };
}

type Capacity = { total: number; remaining: number };

/**
 * How many of an article can be sold in total: the stock of the article, its prices or its options, or the seats of its
 * seating plan.
 * Of the prices, only those in the scope count.
 */
function getCapacity(product: Product, webshop: PrivateWebshop, scope: ItemScope): Capacity | null {
    const limits: Capacity[] = [];
    const prices = product.prices.filter(price => !scope || scope(product, price.id));
    // The stock and the seats of the article are also for its other prices
    const hasAllPrices = prices.length === product.prices.length;
    if (hasAllPrices && product.stock !== null) {
        limits.push({ total: product.stock, remaining: product.remainingStock ?? 0 });
    }
    // One price without a limit can still be sold
    if (prices.length && prices.every(price => price.stock !== null)) {
        limits.push({
            total: prices.reduce((total, price) => total + (price.stock ?? 0), 0),
            remaining: prices.reduce((total, price) => total + (price.remainingStock ?? 0), 0),
        });
    }
    for (const menu of hasAllPrices ? product.optionMenus : []) {
        // Customers have to choose one of these options, so together they are the limit
        if (!menu.multipleChoice && menu.options.length && menu.options.every(option => option.stock !== null)) {
            limits.push({
                total: menu.options.reduce((total, option) => total + (option.stock ?? 0), 0),
                remaining: menu.options.reduce((total, option) => total + (option.remainingStock ?? 0), 0),
            });
        }
    }
    const seats = webshop.meta.seatingPlans.find(({ id }) => id === product.seatingPlanId)?.seatCount;
    if (hasAllPrices && seats) {
        limits.push({ total: seats, remaining: Math.max(0, product.getRemainingSeats(webshop, true) ?? 0) });
    }
    return limits.sort((a, b) => a.remaining - b.remaining)[0] ?? null;
}

/** Null when one of the articles can be sold without a limit. */
export function getTotalCapacity(products: Product[], webshop: PrivateWebshop | null, scope: ItemScope): Capacity | null {
    if (!webshop || !products.length) {
        return null;
    }
    const total: Capacity = { total: 0, remaining: 0 };
    for (const product of products) {
        const capacity = getCapacity(product, webshop, scope);
        if (!capacity) {
            return null;
        }
        total.total += capacity.total;
        total.remaining += capacity.remaining;
    }
    return total;
}

export function getOccupancy(capacity: Capacity | null, onlyTickets: boolean): Occupancy | undefined {
    if (!capacity?.total) {
        return undefined;
    }
    const share = Math.min(1, Math.max(0, 1 - capacity.remaining / capacity.total));
    const replacements = { percentage: formatShare(share), remaining: Formatter.integer(capacity.remaining), stock: Formatter.integer(capacity.total) };
    return {
        ...capacity,
        share,
        text: onlyTickets
            ? $t('{percentage} bezet, nog {remaining} van {stock} beschikbaar', replacements)
            : $t('{percentage} verkocht, nog {remaining} van {stock} beschikbaar', replacements),
    };
}

/**
 * The chosen options together. The order of the choices does not matter in menus that only differ in their number: first
 * a sausage and then ribs is the same plate as first ribs and then a sausage.
 */
function getCombination(options: CartItemOption[]) {
    const menus = options.map(({ optionMenu }) => getMenuKey(optionMenu));
    const choices = options
        .map(({ option, optionMenu }, index) => ({
            id: `${menus[index]}\n${normalizeName(option.name)}`,
            name: option.name,
            menu: menus.indexOf(menus[index]),
            index: optionMenu.options.findIndex(({ id }) => id === option.id),
        }))
        .sort((a, b) => a.menu - b.menu || a.index - b.index);
    return { id: choices.map(({ id }) => id).sort().join('\n\n'), name: choices.map(({ name }) => name).join(' + ') };
}

/** The prices of an article with the options below them, or only the options of an article with one price. */
function getVariants(items: CartItem[], getPriceName: (item: CartItem) => string): StatisticsRow[] {
    const getOptions = (items: CartItem[]) => group(items.filter(item => item.options.length), item => ({
        ...getCombination(item.options),
        amount: item.amount,
        price: item.getPriceWithDiscounts(),
    }));
    if (!items.some(item => item.product.prices.length > 1)) {
        const options = getOptions(items);
        return options.length > 1 ? options : [];
    }
    const prices = group(items, item => ({
        id: item.productPrice.id,
        name: getPriceName(item),
        amount: item.amount,
        price: item.getPriceWithDiscounts(),
    }));
    for (const price of prices) {
        price.parts = getOptions(items.filter(item => item.productPrice.id === price.id));
    }
    return prices;
}

export type StatisticsCategory = {
    id: string;
    name: string;
    /** The articles in the webshop and the ones that were sold before they were removed. */
    articles: { id: string; name: string }[];
    rows: StatisticsRow[];
    /** `maximum` is only for the scanned tickets. */
    total: { amount: number; price: number; maximum?: number; onlyTickets: boolean; occupancy?: Occupancy };
};

/** Splits the rows of articles into the categories of the webshop, with the articles in no category at the end. */
function splitCategories(rows: StatisticsRow[], webshop: PrivateWebshop | null, getTotal: (rows: StatisticsRow[], includes: (productId: string) => boolean) => StatisticsCategory['total']): StatisticsCategory[] {
    const names = new Map((webshop?.products ?? []).map(product => [product.id, product.name]));
    const getCategory = (id: string, name: string, includes: (productId: string) => boolean): StatisticsCategory => {
        const included = rows.filter(row => includes(row.id));
        return {
            id,
            name,
            rows: included,
            articles: Formatter.uniqueArray([...[...names.keys()].filter(includes), ...included.map(row => row.id)]).map(id => ({ id, name: names.get(id) ?? included.find(row => row.id === id)?.name ?? '' })),
            total: getTotal(included, includes),
        };
    };
    const used = new Set((webshop?.categories ?? []).flatMap(category => category.productIds));
    return [
        ...(webshop?.categories ?? []).map(category => getCategory(category.id, category.name, id => category.productIds.includes(id))),
        getCategory('other', $t('%mV'), id => !used.has(id)),
    ].filter(category => category.rows.length > 0);
}

/**
 * An order keeps the article as it was. This finds the article as it is now in the webshop, such as with its new name or
 * date, or the one of the order when it was removed.
 */
function createProductFinder(webshop: PrivateWebshop | null) {
    const products = new Map((webshop?.products ?? []).map(product => [product.id, product]));
    return (product: Product) => products.get(product.id) ?? product;
}

/** The current name of the price of an item. */
function createPriceNamer(webshop: PrivateWebshop | null) {
    const findProduct = createProductFinder(webshop);
    return ({ product, productPrice }: CartItem) => {
        const current = findProduct(product);
        return (current.prices.find(({ id }) => id === productPrice.id) ?? productPrice).name || current.name;
    };
}

/** What the row of an article always has. */
function createProductRow(webshop: PrivateWebshop | null) {
    const findProduct = createProductFinder(webshop);
    const rows = new Map<string, Pick<StatisticsRow, 'id' | 'name' | 'description' | 'thumbnail'>>();
    return (product: Product) => {
        let row = rows.get(product.id);
        if (!row) {
            const current = findProduct(product);
            row = { id: current.id, name: current.name, description: getProductDate(current), thumbnail: getProductThumbnail(current) };
            rows.set(product.id, row);
        }
        return row;
    };
}

function groupBy<T>(values: T[], getKey: (value: T) => string | undefined) {
    const groups = new Map<string | undefined, T[]>();
    for (const value of values) {
        const key = getKey(value);
        const group = groups.get(key);
        if (group) {
            group.push(value);
        } else {
            groups.set(key, [value]);
        }
    }
    return groups;
}

/** Whether customers can see an article, also when it is sold out or the sale is over. */
function isListed(product: Product) {
    return product.enabled && !product.hidden;
}

/** The articles whose stock counts: not those that customers cannot see, unless they were sold before. */
export function getCountedProducts(webshop: PrivateWebshop | null, orders: PrivateOrderWithTickets[]) {
    const sold = new Set(orders.flatMap(order => order.data.cart.items.map(item => item.product.id)));
    return (webshop?.products ?? []).filter(product => isListed(product) || sold.has(product.id));
}

/** Whether the articles are in several categories, also when a filter only leaves one of them. */
export function hasSeveralCategories(orders: PrivateOrderWithTickets[], webshop: PrivateWebshop | null) {
    const ids = new Set([...orders.flatMap(order => order.data.cart.items.map(item => item.product.id)), ...(webshop?.products ?? []).filter(isListed).map(({ id }) => id)]);
    const used = (webshop?.categories ?? []).filter(category => category.productIds.some(id => ids.has(id)));
    const hasOthers = [...ids].some(id => !used.some(category => category.productIds.includes(id)));
    return used.length + (hasOthers ? 1 : 0) > 1;
}

/**
 * The sold articles per category, with their prices and options below them. The stock comes from the current webshop: an
 * order keeps the article as it was at that time. With the stock, the articles that were not sold yet are at the end.
 */
export function getProductsByCategory(orders: PrivateOrderWithTickets[], scope: ItemScope, webshop: PrivateWebshop | null, { showStock = false }: { showStock?: boolean } = {}): StatisticsCategory[] {
    const items = orders.flatMap(order => getItems(order, scope));
    const current = new Map((webshop?.products ?? []).map(product => [product.id, product]));
    const getStock = (products: Product[], onlyTickets: boolean) => showStock ? getOccupancy(getTotalCapacity(products, webshop, scope), onlyTickets) : undefined;
    const getProduct = createProductRow(webshop);
    const getPriceName = createPriceNamer(webshop);
    const rows = group(items, item => ({ ...getProduct(item.product), amount: item.amount, price: item.getPriceWithDiscounts() }));
    if (showStock && orders.length) {
        const sold = new Set(rows.map(({ id }) => id));
        const unsold = (webshop?.products ?? []).filter(product => isListed(product) && !sold.has(product.id) && (!scope || scope(product)));
        rows.push(...unsold.map(product => ({ ...getProduct(product), amount: 0, price: 0 })));
    }

    const itemsByProduct = groupBy(items, item => item.product.id);
    for (const row of rows) {
        const product = current.get(row.id);
        const sold = itemsByProduct.get(row.id) ?? [];
        row.occupancy = product && getStock([product], product.type === ProductType.Ticket);
        row.children = getVariants(sold, getPriceName);
        row.hasPrices = sold.some(item => item.product.prices.length > 1);
        for (const child of row.hasPrices && showStock ? row.children : []) {
            const price = product?.prices.find(({ id }) => id === child.id);
            child.soldOut = !!price?.stock && price.remainingStock === 0;
        }
    }

    return splitCategories(rows, webshop, (rows, includes) => {
        const included = new Set(rows.map(({ id }) => id));
        const onlyTickets = [...items.map(({ product }) => product), ...current.values()].every(product => !included.has(product.id) || product.type === ProductType.Ticket);
        return {
            amount: rows.reduce((total, row) => total + row.amount, 0),
            price: rows.reduce((total, row) => total + (row.price ?? 0), 0),
            onlyTickets,
            // Also counts what is left of the articles that were not sold yet
            occupancy: getStock(getCountedProducts(webshop, orders).filter(product => includes(product.id) && (!scope || scope(product))), onlyTickets),
        };
    });
}

const ordinals = new Set(['eerste', 'tweede', 'derde', 'vierde', 'vijfde', 'zesde', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'premier', 'premiere', 'deuxieme', 'troisieme', 'quatrieme', 'cinquieme', 'sixieme']);

/** The name of a menu without its number: `Eerste stuk vlees` and `Stuk vlees 2` are the same. */
function getUnnumberedName(name: string) {
    return getNameWords(name).filter(word => !ordinals.has(word)).join(' ');
}

function normalizeName(name: string) {
    return name.trim().toLowerCase();
}

/** Every sold item has its own copy of the menu, which is looked at again after every change of the filters. */
const optionKeys = new WeakMap<OptionMenu, string>();

function getOptionKey(menu: OptionMenu) {
    let key = optionKeys.get(menu);
    if (key === undefined) {
        key = menu.options.map(option => normalizeName(option.name)).sort().join('\n');
        optionKeys.set(menu, key);
    }
    return key;
}

/** The same for menus that only differ in their number. */
function getMenuKey(menu: OptionMenu) {
    return `${getUnnumberedName(menu.name)}\n${getOptionKey(menu)}`;
}

/**
 * How many times each option was chosen, over all articles. Articles have their own menus: those with the same name are one
 * menu here, and so are those with the same options that only differ in their number, such as the first and the second
 * piece of meat of a barbecue. The same options alone are not enough: that can be yes and no for two different questions.
 */
export function getOptionMenus(orders: PrivateOrderWithTickets[], scope: ItemScope): { id: string; name: string; rows: StatisticsRow[] }[] {
    const menus: { id: string; names: Set<string>; optionKeys: Set<string>; choices: { name: string; amount: number }[] }[] = [];
    for (const item of orders.flatMap(order => getItems(order, scope))) {
        for (const { option, optionMenu } of item.options) {
            const name = optionMenu.name.trim();
            const optionKey = getOptionKey(optionMenu);
            let menu = menus.find(({ names, optionKeys }) => [...names].some(other => normalizeName(other) === normalizeName(name) || (optionKeys.has(optionKey) && getUnnumberedName(other) === getUnnumberedName(name))));
            if (!menu) {
                menu = { id: optionMenu.id, names: new Set(), optionKeys: new Set(), choices: [] };
                menus.push(menu);
            }
            if (![...menu.names].some(other => normalizeName(other) === normalizeName(name))) {
                menu.names.add(name);
            }
            menu.optionKeys.add(optionKey);
            menu.choices.push({ name: option.name.trim(), amount: item.amount });
        }
    }
    const isOnlyCombined = menus.filter(({ names }) => names.size > 1).length === 1;
    return menus.map(({ id, names, choices }) => ({
        id,
        // Names such as “First piece, second piece” say nothing about the choices they have in common
        name: (names.size > 1 && isOnlyCombined ? '' : [...names].join(' / ')) || $t('Gekozen opties'),
        rows: group(choices, ({ name, amount }) => ({ id: normalizeName(name), name, amount })),
    }));
}

/**
 * What is paid and what is not, and for how many orders. Together this is the revenue. A partly paid order is in both.
 * What still has to be paid is also listed when that is nothing.
 */
export function getPaymentStatuses(orders: PrivateOrderWithTickets[]): StatisticsRow[] {
    if (!orders.length) {
        return [];
    }
    // Counts the same orders as the filter on this status
    const paid = orders.filter(order => order.amountToPay <= 0);
    const open = orders.filter(order => order.amountToPay > 0);
    const refund = orders.filter(order => order.openBalance < 0);
    return [
        { id: OrderPaymentStatus.Paid, name: $t('%1OD'), thumbnail: { icon: 'success' }, amount: paid.length, price: orders.reduce((total, order) => total + order.pricePaid, 0) },
        { id: OrderPaymentStatus.Unpaid, name: $t('%1Ps'), thumbnail: { icon: 'clock' }, amount: open.length, price: open.reduce((total, order) => total + order.openBalance, 0) },
        { id: OrderPaymentStatus.Refund, name: $t('%10b'), thumbnail: { icon: 'undo' }, amount: refund.length, price: refund.reduce((total, order) => total - order.openBalance, 0) },
    ].filter(row => row.amount > 0 || row.price > 0 || row.id === OrderPaymentStatus.Unpaid);
}

/** What was paid or still has to be paid per payment method, and for how many orders. An order can have several payments. */
export function getPaymentMethods(orders: PrivateOrderWithTickets[]): StatisticsRow[] {
    const rows = new Map<PaymentMethod, { orders: Set<string>; price: number; name: string }>();
    for (const order of orders) {
        for (const { payment, price } of order.balanceItems.flatMap(item => item.payments)) {
            if (payment.status === PaymentStatus.Failed || price === 0) {
                continue;
            }
            const row = rows.get(payment.method) ?? { orders: new Set(), price: 0, name: PaymentMethodHelper.getNameCapitalized(payment.method, order.data.checkoutMethod?.type ?? null) };
            row.orders.add(order.id);
            row.price += price;
            rows.set(payment.method, row);
        }
    }
    return [...rows.entries()]
        .map(([id, { orders: paid, price, name }]) => ({ id, name, description: $t('{percentage} van de bestellingen', { percentage: formatPart(paid.size / orders.length) }), amount: paid.size, price, thumbnail: getPaymentMethodThumbnail({ method: id, type: PaymentType.Payment }) }))
        .sort((a, b) => b.price - a.price);
}

/** Orders per moment of pick-up or delivery, in the order of the moments. The day is only named when there are several. */
export function getCheckoutMoments(orders: PrivateOrderWithTickets[], scope: ItemScope): { day: string | null; rows: StatisticsRow[] } {
    const dates = Formatter.uniqueArray(orders.flatMap(order => order.data.timeSlot ? [order.data.timeSlot.date.getTime()] : []));
    const days = Formatter.uniqueArray(dates.map(date => Formatter.dateIso(new Date(date))));
    const times = new Map<string, number>();
    const rows = group(orders, (order) => {
        const { checkoutMethod, timeSlot } = order.data;
        if (!checkoutMethod) {
            return null;
        }
        const id = `${checkoutMethod.id}-${timeSlot ? timeSlot.date.getTime() + '-' + timeSlot.startTime : ''}`;
        times.set(id, timeSlot ? timeSlot.date.getTime() + timeSlot.startTime * 60 * 1000 : Infinity);
        const name = checkoutMethod.type === CheckoutMethodType.Delivery || !checkoutMethod.name ? checkoutMethod.typeName : checkoutMethod.name;
        return {
            id,
            name: timeSlot ? [...(days.length > 1 ? [Formatter.capitalizeFirstLetter(Formatter.dateWithDay(timeSlot.date, false))] : []), timeSlot.timeRangeString()].join(', ') : name,
            description: timeSlot ? name : undefined,
            thumbnail: { icon: checkoutMethodIcons[checkoutMethod.type] },
            amount: getItemCount(order, scope),
            price: getRevenue(order, scope),
        };
    }).sort((a, b) => times.get(a.id)! - times.get(b.id)!);
    const slot = orders.find(order => order.data.timeSlot)?.data.timeSlot;
    return { day: days.length === 1 && slot ? Formatter.capitalizeFirstLetter(slot.dateString()) : null, rows };
}

export function getDiscountCodes(orders: PrivateOrderWithTickets[], scope: ItemScope): StatisticsRow[] {
    return group(orders.flatMap(order => order.data.discountCodes.map(code => ({ order, code }))), ({ order, code }) => ({
        // A code that was removed and added again is still the same code
        id: code.code,
        name: code.code,
        thumbnail: { icon: 'label' },
        description: code.description || undefined,
        amount: 1,
        price: getRevenue(order, scope),
    }));
}

/** How many tickets are scanned per article and category, in this period if there is one. In the order of the events. */
export function getScansByCategory(orders: PrivateOrderWithTickets[], scope: ItemScope, webshop: PrivateWebshop | null, period: DateRange | null): StatisticsCategory[] {
    const dates = new Map<string, number>();
    const tickets = orders.flatMap(order => getTickets(order, scope));
    const getProduct = createProductRow(webshop);
    const getPriceName = createPriceNamer(webshop);
    const findProduct = createProductFinder(webshop);
    const rows = group(tickets, ({ ticket, item }) => {
        dates.set(item?.product.id ?? '', (item && findProduct(item.product).dateRange?.startDate.getTime()) ?? Infinity);
        return {
            ...(item ? getProduct(item.product) : { id: '', name: $t('%1t'), thumbnail: { icon: 'ticket' } }),
            amount: isScanned(ticket, period) ? 1 : 0,
            maximum: 1,
        };
    });
    const ticketsByProduct = groupBy(tickets, ({ item }) => item?.product.id);
    for (const row of rows) {
        const prices = group((ticketsByProduct.get(row.id) ?? []).filter(({ item }) => item && item.product.prices.length > 1), ({ ticket, item }) => ({
            id: item!.productPrice.id,
            name: getPriceName(item!),
            amount: isScanned(ticket, period) ? 1 : 0,
            maximum: 1,
        }));
        row.children = prices;
        row.hasPrices = prices.length > 0;
    }
    rows.sort((a, b) => dates.get(a.id)! - dates.get(b.id)! || (b.maximum ?? 0) - (a.maximum ?? 0));
    return splitCategories(rows, webshop, (rows, includes) => ({
        amount: rows.reduce((total, row) => total + row.amount, 0),
        maximum: rows.reduce((total, row) => total + (row.maximum ?? 0), 0),
        price: 0,
        onlyTickets: tickets.every(({ item }) => !item || !includes(item.product.id) || item.product.type === ProductType.Ticket),
    }));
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
