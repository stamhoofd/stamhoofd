import { Cart, CartItem, CartItemPrice, OrderData, PrivateOrderWithTickets, Product, ProductPrice, ProductType, TicketPrivate, TranslatedString } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test } from 'vitest';
import { computed, ref, shallowRef } from 'vue';
import { useStatisticsChart } from './useStatisticsChart';
import type { ComparedOrders } from './useStatisticsComparison';
import type { StatisticsPreferences } from './useStatisticsPreferences';
import type { DateRange } from './webshopStatistics';
import { getTotals, StatisticsInterval, StatisticsMetric } from './webshopStatistics';

/** A moment on a day in January 2027 in Belgium. */
function at(day: number, hour = 12) {
    return Formatter.luxon(new Date(`2027-01-${String(day).padStart(2, '0')}T12:00:00Z`)).set({ hour, minute: 0 }).toJSDate();
}

const show = Product.create({ name: TranslatedString.create('Voorstelling'), type: ProductType.Ticket, prices: [ProductPrice.create({ price: 10_0000 })] });

/** An order of € 10 with one ticket. */
function createOrder(createdAt: Date, scannedAt: Date | null = null) {
    const item = CartItem.create({ product: show, productPrice: show.prices[0], calculatedPrices: [CartItemPrice.create({ price: 10_0000 })] });
    const tickets = [TicketPrivate.create({ itemId: item.id, secret: crypto.randomUUID(), index: 1, total: 1, scannedAt })];
    return PrivateOrderWithTickets.create({ id: crypto.randomUUID(), number: 1, createdAt, tickets, data: OrderData.create({ cart: Cart.create({ items: [item] }) }) });
}

function getChart(orders: PrivateOrderWithTickets[], { now, metric = StatisticsMetric.Revenue, range = null, other = null, futureEnd = null, preferences = {} }: { now: Date; metric?: StatisticsMetric; range?: DateRange | null; other?: ComparedOrders | null; futureEnd?: Date | null; preferences?: StatisticsPreferences }) {
    const all = shallowRef(orders);
    const { chart } = useStatisticsChart({
        metric: ref(metric),
        metricNames: computed(() => ({ Revenue: 'Omzet', Orders: '', Items: '', Average: '', Scans: 'Gescand' })),
        name: ref('Toneel 2027'),
        orders: all,
        filtered: all,
        selected: all,
        scope: shallowRef(null),
        periodRange: ref(range),
        now: ref(now),
        scanTotals: computed(() => getTotals(orders, null, range)),
        preferences: { preferences: ref(preferences), savePreferences: () => {} },
        comparison: { comparedOrders: computed(() => other), isWithWebshop: computed(() => !!other), futureEnd: computed(() => futureEnd) },
    });
    return chart.value;
}

test('the scans add up to a percentage, with more height for the first ones', () => {
    const scan = (scanned: number) => getChart(Array.from({ length: 4 }, (_, index) => createOrder(at(1), index < scanned ? at(10, 19 + index) : null)), { now: at(20), metric: StatisticsMetric.Scans })!;
    const { values, maximum, format } = scan(1);
    // Starts before the first scan
    expect([values[0], values.at(-1), maximum]).toEqual([0, 25, 50]);
    expect(format(25)).toBe('25% · één ticket');
    expect([scan(3).maximum, scan(4).maximum]).toEqual([75, 100]);
});

test('ends today, unless the comparison continues', () => {
    const range = { start: at(10, 0), end: Formatter.luxon(at(16)).endOf('day').toJSDate() };
    const preferences = { display: StatisticsInterval.Day };
    const orders = [createOrder(at(10)), createOrder(at(12))];
    expect(getChart(orders, { now: at(13), range, preferences })!.labels).toHaveLength(4);

    const other = { name: 'Toneel 2026', orders: [createOrder(at(1)), createOrder(at(6))], scope: null, shiftDays: 9 };
    const chart = getChart(orders, { now: at(13), other, futureEnd: Formatter.luxon(at(15)).endOf('day').toJSDate(), preferences })!;
    expect(chart.labels).toHaveLength(6);
    expect(chart.values).toEqual([10_0000, 0, 10_0000, 0, null, null]);
    expect(chart.compare).toEqual({ label: 'Toneel 2026', values: [10_0000, 0, 0, 0, 0, 10_0000] });
});
