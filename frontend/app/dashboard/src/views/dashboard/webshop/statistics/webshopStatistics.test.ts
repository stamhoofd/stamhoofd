import { OrderPaymentStatus } from '@stamhoofd/components/filters/filter-builders/orders.ts';
import type { GroupUIFilter } from '@stamhoofd/components/filters/GroupUIFilter.ts';
import type { RecordAnswer } from '@stamhoofd/structures';
import { Address, BalanceItemPaymentWithPrivatePayment, BalanceItemWithPrivatePayments, Cart, CartItem, CartItemOption, CartItemPrice, Category, compileToInMemoryFilter, DiscountCode, isEmptyFilter, Option, OptionMenu, OrderData, OrderStatus, PaymentMethod, PaymentStatus, PrivateOrderWithTickets, PrivatePayment, PrivateWebshop, Product, ProductDateRange, ProductPrice, ProductType, RecordCategory, RecordChoice, RecordChooseOneAnswer, RecordSettings, RecordTextAnswer, RecordType, TicketPrivate, TranslatedString, WebshopMetaData, WebshopTakeoutMethod, WebshopTimeSlot } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { clearItems, containsFilter, getStatisticsFilterBuilders, splitStatisticsFilter, toggleItems, toggleOption } from './getStatisticsFilterBuilders';
import { getFingerprint } from './loadStatisticsOrders';
import { getAnswerFilterOptions, getAnswerOptions, getAnswerRows, getStatisticsFilterCompilers, getStatisticsQuestions } from './statisticsQuestions';
import { getNameSimilarity, getProductSimilarity } from './useSimilarWebshop';
import { formatPart, getChange } from './formatStatistics';
import { getAvailableIntervals, getDefaultInterval, getSeries, getTotalMoments } from './statisticsSeries';
import { getCheckoutMoments, getDiscountCodes, getPaymentMethods, getPaymentStatuses } from './statisticsOrderRows';
import { getCountedProducts, getTotalCapacity } from './statisticsStock';
import { getOptionMenus, getProductsByCategory, getScansByCategory, hasSeveralCategories } from './statisticsProducts';
import { getScanRange, getTotals, shiftDate, StatisticsInterval, StatisticsMetric } from './webshopStatistics';

/** A moment in Belgium, whatever the time zone of the computer is. */
function at(text: string) {
    const [date, time] = text.split(' ');
    const [hour, minute] = time.split(':').map(Number);
    return Formatter.luxon(new Date(`${date}T12:00:00Z`)).set({ hour, minute }).toJSDate();
}

function createItem(product: Product, { price = product.prices[0], amount = 1, options = [] }: { price?: ProductPrice; amount?: number; options?: CartItemOption[] } = {}) {
    return CartItem.create({ product, productPrice: price, amount, options, calculatedPrices: Array.from({ length: amount }, () => CartItemPrice.create({ price: price.price })) });
}

function createOrder(items: CartItem[], { createdAt = at('2027-01-10 12:00'), tickets = [], ...data }: { createdAt?: Date; tickets?: TicketPrivate[] } & Partial<OrderData> = {}) {
    return PrivateOrderWithTickets.create({ id: crypto.randomUUID(), number: 1, createdAt, tickets, status: OrderStatus.Created, data: OrderData.create({ cart: Cart.create({ items }), ...data }) });
}

const adult = ProductPrice.create({ name: TranslatedString.create('Volwassene'), price: 10_0000 });
const child = ProductPrice.create({ name: TranslatedString.create('Kind'), price: 5_0000 });
const show = Product.create({ name: TranslatedString.create('Voorstelling'), type: ProductType.Ticket, prices: [adult, child], stock: 100, usedStock: 60 });
const drink = Product.create({ name: TranslatedString.create('Drankkaart'), type: ProductType.Voucher, prices: [ProductPrice.create({ price: 20_0000 })] });

describe('getSeries', () => {
    const range = { start: at('2027-01-10 00:00'), end: at('2027-01-13 23:59') };
    const options = { metric: StatisticsMetric.Revenue, scope: null, range, interval: StatisticsInterval.Day };
    const orders = ['2027-01-10 09:00', '2027-01-11 09:00', '2027-01-11 20:00', '2027-01-12 09:00'].map(date => createOrder([createItem(show)], { createdAt: at(date) }));

    test('adds up the orders of each day', () => {
        expect(getSeries(orders, options).values).toEqual([10_0000, 20_0000, 10_0000, 0]);
        expect(getSeries(orders, { ...options, cumulative: true }).values).toEqual([10_0000, 30_0000, 40_0000, 40_0000]);
    });

    test('has no value for the days that did not start yet', () => {
        expect(getSeries(orders, { ...options, until: at('2027-01-11 12:00') }).values).toEqual([10_0000, 20_0000, null, null]);
    });

    test('[Regression] counts today up to now, like the totals above the chart', () => {
        const now = at('2027-01-11 12:00');
        expect(getSeries(orders, { ...options, now }).values).toEqual([10_0000, 10_0000, 10_0000, 0]);
        // What followed later that day is still in the total of the next day
        expect(getSeries(orders, { ...options, now, cumulative: true }).values).toEqual([10_0000, 20_0000, 40_0000, 40_0000]);
    });

    test('[Regression] an order after the end is still in the last interval when the clock of this device is behind', () => {
        const until = at('2027-01-12 08:00');
        expect(getSeries(orders, { ...options, until, includesLater: true }).values).toEqual([10_0000, 20_0000, 10_0000, null]);
        const last = createOrder([createItem(show)], { createdAt: at('2027-01-14 00:01') });
        expect(getSeries([...orders, last], { ...options, includesLater: true, cumulative: true }).values.at(-1)).toBe(50_0000);
    });

    test('puts orders of another period on the same days', () => {
        const earlier = orders.map(order => createOrder(order.data.cart.items, { createdAt: shiftDate(order.createdAt, -365) }));
        expect(getSeries(earlier, { ...options, shiftDays: 365 }).values).toEqual(getSeries(orders, options).values);
    });

    test('has no average for a day without orders', () => {
        expect(getSeries(orders, { ...options, metric: StatisticsMetric.Average }).values).toEqual([10_0000, 10_0000, 10_0000, null]);
    });
});

test('[Regression] a running total per hour is labelled with the moment it counts up to', () => {
    const [end, now] = [at('2027-01-10 23:59'), at('2027-01-10 22:40')];
    const starts = ['20:00', '21:00', '22:00'].map(time => at(`2027-01-10 ${time}`));
    expect(getTotalMoments(starts, StatisticsInterval.Hour, end, now)).toEqual([at('2027-01-10 21:00'), at('2027-01-10 22:00'), now]);
    // Stops at the last scan of an event that is over
    expect(getTotalMoments(starts, StatisticsInterval.Hour, at('2027-01-10 22:10'), at('2027-02-01 12:00'))).toEqual([at('2027-01-10 21:00'), at('2027-01-10 22:00'), at('2027-01-10 22:10')]);
    expect(getTotalMoments(starts, StatisticsInterval.Day, end, now)).toEqual(starts);
});

test.each([
    ['2027-01-10', StatisticsInterval.Hour, [StatisticsInterval.Quarter, StatisticsInterval.Hour]],
    ['2027-02-10', StatisticsInterval.Day, [StatisticsInterval.Day, StatisticsInterval.Week]],
    ['2027-12-31', StatisticsInterval.Week, [StatisticsInterval.Week, StatisticsInterval.Month]],
    ['2030-01-10', StatisticsInterval.Month, [StatisticsInterval.Week, StatisticsInterval.Month, StatisticsInterval.Year]],
])('a period up to %s shows a readable number of intervals', (end, interval, available) => {
    const range = { start: at('2027-01-10 00:00'), end: at(`${end} 23:59`) };
    expect(getDefaultInterval(range)).toBe(interval);
    expect(getAvailableIntervals(range)).toEqual(available);
});

test('the scans are shown from the first to the last one', () => {
    const tickets = ['20:10', '21:30', null].map((time, index) => TicketPrivate.create({ secret: `${index}`, index, total: 3, scannedAt: time ? at(`2027-01-10 ${time}`) : null }));
    const orders = [createOrder([createItem(show)], { tickets })];
    expect(getScanRange(orders, null, null)).toEqual({ start: at('2027-01-10 20:10'), end: at('2027-01-10 21:30') });
    expect(getScanRange(orders, null, { start: at('2027-01-11 00:00'), end: at('2027-01-11 23:59') })).toBeNull();
});

describe('payments', () => {
    function pay(order: PrivateOrderWithTickets, payments: [PaymentMethod, number, PaymentStatus?][]) {
        const paid = payments.filter(([,, status]) => status !== PaymentStatus.Failed && status !== PaymentStatus.Pending).reduce((total, [, price]) => total + price, 0);
        order.balanceItems = [BalanceItemWithPrivatePayments.create({ pricePaid: paid, unitPrice: order.data.totalPrice, payments: payments.map(([method, price, status = PaymentStatus.Succeeded]) => BalanceItemPaymentWithPrivatePayment.create({ price, payment: PrivatePayment.create({ method, status, price }) })) })];
        return order;
    }
    const orders = [
        pay(createOrder([createItem(show)]), [[PaymentMethod.Bancontact, 10_0000]]),
        // Partly paid, after a payment that failed
        pay(createOrder([createItem(show)]), [[PaymentMethod.Bancontact, 10_0000, PaymentStatus.Failed], [PaymentMethod.Transfer, 4_0000]]),
        // Paid too much
        pay(createOrder([createItem(show)]), [[PaymentMethod.Transfer, 12_0000]]),
    ];

    test('what is paid, open and to refund is together the revenue', () => {
        const rows = getPaymentStatuses(orders);
        expect(rows.map(({ id, amount, price }) => [id, amount, price])).toEqual([[OrderPaymentStatus.Paid, 2, 26_0000], [OrderPaymentStatus.Unpaid, 1, 6_0000], [OrderPaymentStatus.Refund, 1, 2_0000]]);
        expect(rows[0].price! + rows[1].price! - rows[2].price!).toBe(getTotals(orders, null).revenue);
        // Also says that nothing is open
        expect(getPaymentStatuses(orders.slice(0, 1)).map(({ id, amount }) => [id, amount])).toEqual([[OrderPaymentStatus.Paid, 1], [OrderPaymentStatus.Unpaid, 0]]);
        expect(getPaymentStatuses([])).toEqual([]);
    });

    test('leaves out the payments that failed', () => {
        expect(getPaymentMethods(orders).map(({ id, amount, price }) => [id, amount, price])).toEqual([[PaymentMethod.Transfer, 2, 16_0000], [PaymentMethod.Bancontact, 1, 10_0000]]);
    });
});

describe('similar webshops', () => {
    test.each([['Toneel 2027', 'Toneel 2026', 1], ['Spaghetti avond', 'Spaghettiavond 2026', 1], ['Wafelverkoop', 'Toneel', 0], ['2027', '2026', 0]])('%s and %s', (a, b, similarity) => {
        expect(getNameSimilarity(a, b)).toBe(similarity);
    });

    test('compares the names of the articles without their year', () => {
        const createWebshop = (names: string[]) => PrivateWebshop.create({ products: names.map(name => Product.create({ name: TranslatedString.create(name) })) });
        expect(getProductSimilarity(createWebshop(['Inkom 2027', 'Drank']), createWebshop(['Inkom 2026', 'Drank']))).toBe(1);
        expect(getProductSimilarity(createWebshop(['Inkom', 'Drank']), createWebshop(['Inkom', 'Taart']))).toBe(0.5);
        expect(getProductSimilarity(createWebshop([]), createWebshop([]))).toBe(0);
    });
});

test('shiftDate keeps the time when the clock changes in between', () => {
    // The clock moves forward on 28 March 2027 and back on 31 October 2027
    for (const [from, days, to] of [['2027-03-27 20:15', 1, '2027-03-28 20:15'], ['2027-03-27 20:45', 1, '2027-03-28 20:45'], ['2027-10-30 20:15', 2, '2027-11-01 20:15'], ['2027-04-01 08:00', -10, '2027-03-22 08:00']] as const) {
        expect(shiftDate(at(from), days)).toEqual(at(to));
    }
});

test('shares are only rounded to 100% when they are complete', () => {
    expect([0, 0.004, 0.915, 0.999].map(formatPart)).toEqual(['0%', '< 1%', '92%', '> 99%']);
    expect(formatPart(1)).toBe('100%');
    expect([[0, 100], [1, 1000], [50, 100], [150, 100]].map(([value, before]) => getChange(value, before))).toEqual([-100, -99, -50, 50]);
    expect(getChange(10, 0)).toBeNull();
});

describe('getTotals', () => {
    test('only counts the chosen articles of an order', () => {
        const orders = [createOrder([createItem(show, { amount: 2 }), createItem(drink)]), createOrder([createItem(drink)])];
        expect(getTotals(orders, null)).toMatchObject({ revenue: 60_0000, orders: 2, items: 4, ticketItems: 2, average: 30_0000 });
        expect(getTotals(orders.slice(0, 1), product => product.id === show.id)).toMatchObject({ revenue: 20_0000, orders: 1, items: 2 });
    });

    test('counts scans in the period of the scan, and vouchers only when there is nothing else', () => {
        const [ticket, voucher] = [createItem(show), createItem(drink)];
        const scans = [ticket, voucher].map(item => TicketPrivate.create({ itemId: item.id, secret: item.id, index: 1, total: 1, scannedAt: at('2027-01-20 20:00') }));
        const order = createOrder([ticket, voucher], { tickets: scans });
        expect(getTotals([order], null)).toMatchObject({ tickets: 1, scannedTickets: 1, onlyVouchers: false });
        expect(getTotals([order], null, { start: at('2027-01-21 00:00'), end: at('2027-01-22 00:00') })).toMatchObject({ tickets: 1, scannedTickets: 0 });
        expect(getTotals([order], product => product.id === drink.id)).toMatchObject({ tickets: 1, scannedTickets: 1, onlyVouchers: true });
        expect(getScansByCategory([order], null, null, null).flatMap(({ rows }) => rows).map(({ name, amount, maximum }) => [name, amount, maximum])).toEqual([['Voorstelling', 1, 1], ['Drankkaart', 1, 1]]);
    });
});

test('[Regression] counts the scans of vouchers when no other ticket is scanned', () => {
    const [ticket, voucher] = [createItem(show), createItem(drink)];
    const tickets = [ticket, voucher].map(item => TicketPrivate.create({ itemId: item.id, secret: item.id, index: 1, total: 1 }));
    const order = createOrder([ticket, voucher], { tickets });
    expect(getTotals([order], null)).toMatchObject({ tickets: 1, scannedTickets: 0, onlyVouchers: false });
    tickets[1].scannedAt = at('2027-01-20 20:00');
    expect(getTotals([order], null)).toMatchObject({ tickets: 1, scannedTickets: 1, onlyVouchers: true });
});

describe('getTotalCapacity', () => {
    const webshop = PrivateWebshop.create({ products: [show, drink] });

    test('is unknown when one of the articles has no limit', () => {
        expect(getTotalCapacity([show], webshop, null)).toEqual({ total: 100, remaining: 40 });
        expect(getTotalCapacity([show, drink], webshop, null)).toBeNull();
    });

    test('[Regression] only counts the stock of articles that customers can see or that were sold', () => {
        const disabled = Product.create({ name: TranslatedString.create('Afgelast'), enabled: false, stock: 100 });
        const stopped = Product.create({ name: TranslatedString.create('Stopgezet'), enabled: false, stock: 10, usedStock: 10 });
        const shop = PrivateWebshop.create({ products: [show, disabled, stopped] });
        expect(getTotalCapacity(getCountedProducts(shop, [createOrder([createItem(stopped)])]), shop, null)).toEqual({ total: 110, remaining: 40 });
    });

    test('[Regression] a single price only has its own stock, not that of the whole article', () => {
        const limited = ProductPrice.create({ name: TranslatedString.create('Vroege vogel'), stock: 20, usedStock: 15 });
        const concert = Product.create({ name: TranslatedString.create('Concert'), prices: [adult, limited], stock: 100, usedStock: 60 });
        expect(getTotalCapacity([concert], webshop, (_, priceId) => priceId === undefined || priceId === adult.id)).toBeNull();
        expect(getTotalCapacity([concert], webshop, (_, priceId) => priceId === undefined || priceId === limited.id)).toEqual({ total: 20, remaining: 5 });
    });
});

test('[Regression] the options of a required menu limit what can be sold', () => {
    const createMenu = (stock: number | null, multipleChoice = false) => OptionMenu.create({ multipleChoice, options: [Option.create({ stock: 10, usedStock: 10 }), Option.create({ stock, usedStock: 10 })] });
    const capacity = (menu: OptionMenu) => {
        const shirt = Product.create({ stock: 100, usedStock: 20, optionMenus: [menu] });
        return getTotalCapacity([shirt], PrivateWebshop.create({ products: [shirt] }), null);
    };
    expect(capacity(createMenu(10))).toEqual({ total: 20, remaining: 0 });
    // The second option has no limit, or nobody has to choose
    expect(capacity(createMenu(null))).toEqual({ total: 100, remaining: 80 });
    expect(capacity(createMenu(10, true))).toEqual({ total: 100, remaining: 80 });
});

test('[Regression] shows the current name, date and prices of an article', () => {
    // A date in more than half a year also shows its year
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-01-10 12:00') });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    const createShow = (name: string, day: string, price: string) => Product.create({ id: 'show', name: TranslatedString.create(name), type: ProductType.Ticket, dateRange: ProductDateRange.create({ startDate: at(`${day} 20:00`), endDate: at(`${day} 22:00`) }), prices: ['a', 'b'].map(id => ProductPrice.create({ id, name: TranslatedString.create(`${price} ${id}`) })) });
    const item = createItem(createShow('Vrijdg', '2027-01-15', 'Volwasene'));
    const orders = [createOrder([item], { tickets: [TicketPrivate.create({ itemId: item.id, secret: 'a', index: 1, total: 1 })] })];
    const webshop = PrivateWebshop.create({ products: [createShow('Vrijdag', '2027-02-19', 'Volwassene')] });
    for (const [{ rows: [row] }] of [getProductsByCategory(orders, null, webshop), getScansByCategory(orders, null, webshop, null)]) {
        expect([row.name, row.description, row.children?.[0].name]).toEqual(['Vrijdag', 'vr 19 feb, 20:00', 'Volwassene a']);
    }
    // Removed from the webshop
    expect(getProductsByCategory(orders, null, PrivateWebshop.create({}))[0].rows[0].name).toBe('Vrijdg');
});

describe('getProductsByCategory', () => {
    const unsold = Product.create({ name: TranslatedString.create('Workshop') });
    const hidden = Product.create({ name: TranslatedString.create('Verborgen'), hidden: true });
    const webshop = PrivateWebshop.create({
        products: [show, unsold, hidden, drink],
        categories: [Category.create({ name: TranslatedString.create('Tickets'), productIds: [show.id, unsold.id, hidden.id] }), Category.create({ name: TranslatedString.create('Extra'), productIds: [drink.id] })],
    });
    const orders = [createOrder([createItem(show, { amount: 2 }), createItem(show, { price: child }), createItem(drink)])];
    const names = (options?: { showStock?: boolean }) => getProductsByCategory(orders, null, webshop, options).map(({ name, rows }) => [name, ...rows.map(row => `${row.amount} ${row.name}`)]);

    test('splits the articles into the categories of the webshop', () => {
        expect(names()).toEqual([['Tickets', '3 Voorstelling'], ['Extra', '1 Drankkaart']]);
        expect(getProductsByCategory(orders, null, webshop)[0].rows[0].children?.map(({ name, amount, price }) => [name, amount, price])).toEqual([['Volwassene', 2, 20_0000], ['Kind', 1, 5_0000]]);
    });

    test('also lists the articles that nobody bought next to the stock, but not the hidden ones', () => {
        expect(names({ showStock: true })).toEqual([['Tickets', '3 Voorstelling', '0 Workshop'], ['Extra', '1 Drankkaart']]);
        expect(getProductsByCategory([], null, webshop, { showStock: true })).toEqual([]);
    });

    test('knows whether there are several categories, whatever is sold', () => {
        expect(hasSeveralCategories([], webshop)).toBe(true);
        expect(hasSeveralCategories(orders, PrivateWebshop.create({ products: [show, drink] }))).toBe(false);
    });
});

describe('options', () => {
    const createMenu = (name: string, options = ['Worst', 'Ribbetjes']) => OptionMenu.create({ name: TranslatedString.create(name), options: options.map(name => Option.create({ name: TranslatedString.create(name) })) });
    const [first, second] = [createMenu('Eerste stuk vlees'), createMenu('Tweede stuk vlees')];
    const choose = (menu: OptionMenu, index: number) => CartItemOption.create({ optionMenu: menu, option: menu.options[index] });
    const barbecue = Product.create({ name: TranslatedString.create('Barbecue'), optionMenus: [first, second] });

    test('[Regression] the same plate is one combination, in whatever order it was chosen', () => {
        const orders = [createOrder([createItem(barbecue, { options: [choose(first, 0), choose(second, 1)] }), createItem(barbecue, { amount: 2, options: [choose(first, 1), choose(second, 0)] }), createItem(barbecue, { options: [choose(first, 0), choose(second, 0)] })])];
        const [row] = getProductsByCategory(orders, null, null)[0].rows;
        expect(row.children?.map(({ name, amount }) => [name, amount])).toEqual([['Worst + Ribbetjes', 3], ['Worst + Worst', 1]]);
        expect(getOptionMenus(orders, null, null)).toMatchObject([{ rows: [{ name: 'Worst', amount: 5 }, { name: 'Ribbetjes', amount: 3 }] }]);
    });

    test('[Regression] a menu or option with another name is still the same one', () => {
        const createSauce = (name: string, sausage: string) => OptionMenu.create({ id: 'sauce', name: TranslatedString.create(name), options: [Option.create({ id: 'a', name: TranslatedString.create(sausage) }), Option.create({ id: 'b', name: TranslatedString.create('Mayonaise') })] });
        const createProduct = (menu: OptionMenu) => Product.create({ id: 'fries', name: TranslatedString.create('Frieten'), optionMenus: [menu] });
        const [before, after] = [createSauce('Saus', 'Ketchup'), createSauce('Dipsaus', 'Curryketchup')];
        const orders = [before, before, after].map(menu => createOrder([createItem(createProduct(menu), { options: [choose(menu, 0)] })])).concat(createOrder([createItem(createProduct(before), { options: [choose(before, 1)] })]));
        const webshop = PrivateWebshop.create({ products: [createProduct(after)] });
        expect(getOptionMenus(orders, null, webshop)).toMatchObject([{ name: 'Dipsaus', rows: [{ name: 'Curryketchup', amount: 3 }, { name: 'Mayonaise', amount: 1 }] }]);
        expect(getProductsByCategory(orders, null, webshop)[0].rows[0].children?.map(({ name, amount }) => [name, amount])).toEqual([['Curryketchup', 3], ['Mayonaise', 1]]);
        // Also when it is not in the webshop anymore
        expect(getOptionMenus(orders, null, null)).toHaveLength(1);
    });

    test('keeps two different questions with the same options apart', () => {
        const [vegetarian, parking] = [createMenu('Vegetarisch', ['Ja', 'Nee']), createMenu('Parking', ['Ja', 'Nee'])];
        const product = Product.create({ name: TranslatedString.create('Menu'), optionMenus: [vegetarian, parking] });
        const orders = [createOrder([createItem(product, { options: [choose(vegetarian, 0), choose(parking, 1)] }), createItem(product, { options: [choose(vegetarian, 1), choose(parking, 0)] })])];
        expect(getOptionMenus(orders, null, null).map(({ name }) => name)).toEqual(['Vegetarisch', 'Parking']);
        expect(getProductsByCategory(orders, null, null)[0].rows[0].children?.map(({ name }) => name)).toEqual(['Ja + Nee', 'Nee + Ja']);
    });
});

test('counts the orders with a discount code, also when the code was made again', () => {
    const codes = ['VROEG', 'VROEG', 'LID'].map(code => DiscountCode.create({ code }));
    const orders = [...codes.map(code => createOrder([createItem(show)], { discountCodes: [code] })), createOrder([createItem(show)])];
    expect(getDiscountCodes(orders, null).map(({ id, amount }) => [id, amount])).toEqual([['VROEG', 2], ['LID', 1]]);
    expect(getCheckoutMoments(orders, null)).toEqual({ day: null, rows: [] });
});

describe('questions', () => {
    const createRecord = (name: string, settings: Partial<RecordSettings> = {}) => RecordSettings.create({ name: TranslatedString.create(name), required: false, choices: [], ...settings });
    const classRecord = createRecord('Klas');
    const pickUp = createRecord('Wie haalt af?', { type: RecordType.ChooseOne, choices: ['Leerling', 'Ouder'].map(name => RecordChoice.create({ name: TranslatedString.create(name) })) });
    const webshop = PrivateWebshop.create({ products: [show], meta: WebshopMetaData.create({ recordCategories: [RecordCategory.create({ records: [classRecord, pickUp, createRecord('Allergie', { sensitive: true }), createRecord('Opmerkingen', { type: RecordType.Textarea }), createRecord('Telefoon', { type: RecordType.Phone })] })] }) });
    const createAnswer = (value: string | null, choice = 0) => createOrder([createItem(show)], {
        recordAnswers: new Map<string, RecordAnswer>([
            [classRecord.id, RecordTextAnswer.create({ settings: classRecord, value })],
            [pickUp.id, RecordChooseOneAnswer.create({ settings: pickUp, selectedChoice: pickUp.choices[choice] })],
        ]),
    });
    const orders = [createAnswer('3A'), createAnswer('3a'), createAnswer('3 A'), createAnswer('10B'), createAnswer('10B', 1), createAnswer('3A'), createAnswer(null)];

    test('leaves out questions with sensitive data, contact details and long texts', () => {
        expect(getStatisticsQuestions(webshop).map(({ record }) => record.name.toString())).toEqual(['Klas', 'Wie haalt af?']);
    });

    test('counts different spellings of an answer as one, and names the most used one', () => {
        expect(getAnswerOptions(orders, classRecord).map(({ name }) => name)).toEqual(['3A', '10B', 'Niet ingevuld']);
        const [question] = getStatisticsQuestions(webshop);
        question.builder.multipleChoiceOptions = getAnswerFilterOptions(getAnswerOptions(orders, classRecord));
        expect(getAnswerRows(orders, question, null, 'amount').map(({ name, amount }) => [name, amount])).toEqual([['3A', 4], ['10B', 2], ['Niet ingevuld', 1]]);
    });

    test.each([['1,5', '15'], ['1/2', '12'], ['3-4', '34']])('[Regression] keeps the numbers %s and %s apart', (a, b) => {
        expect(getAnswerOptions([a, a, b, b].map(value => createAnswer(value)), classRecord)).toHaveLength(2);
    });

    test('leaves out an open question with mostly different answers, and a question that everyone answered the same', () => {
        expect(getAnswerOptions(['An', 'Bo', 'Cas', 'An'].map(name => createAnswer(name)), classRecord)).toEqual([]);
        expect(getAnswerOptions([createAnswer('3A'), createAnswer('3A')], pickUp)).toEqual([]);
    });

    test('choosing an answer only leaves the orders with it, and choosing it again shows all orders', () => {
        const filters = getStatisticsFilterBuilders(webshop);
        const [question] = filters.questions;
        question.builder.multipleChoiceOptions = getAnswerFilterOptions(getAnswerOptions(orders, classRecord));
        const root = filters.builders[0].create() as GroupUIFilter;
        const count = () => {
            const { orders: filter } = splitStatisticsFilter(root, filters);
            return isEmptyFilter(filter) ? orders.length : orders.filter(compileToInMemoryFilter(filter, getStatisticsFilterCompilers(filters.questions))).length;
        };
        const [{ value }] = question.builder.multipleChoiceOptions;
        toggleOption(root, question.builder, value as string);
        expect(count()).toBe(4);
        // Questions are different in another webshop
        expect(splitStatisticsFilter(root, filters).isGeneral).toBe(false);
        toggleOption(root, question.builder, value as string);
        expect(count()).toBe(7);
    });
});

describe('splitStatisticsFilter', () => {
    const webshop = PrivateWebshop.create({ products: [show, drink] });

    test('a chosen article only counts that article, and works in a duplicated webshop', () => {
        const filters = getStatisticsFilterBuilders(webshop);
        const root = filters.builders[0].create() as GroupUIFilter;
        toggleItems(root, filters.items, filters.items.article, [{ id: show.id, name: show.name.toString() }]);
        const { scope, isGeneral, orders } = splitStatisticsFilter(root, filters);
        expect([scope!(show), scope!(drink), isGeneral, isEmptyFilter(orders)]).toEqual([true, false, true, true]);
        clearItems(root, filters.items);
        expect(splitStatisticsFilter(root, filters).scope).toBeNull();
    });

    test('a chosen price only counts that price', () => {
        const filters = getStatisticsFilterBuilders(webshop);
        const root = filters.builders[0].create() as GroupUIFilter;
        toggleItems(root, filters.items, filters.items.price!, [{ id: child.id, name: child.name.toString() }]);
        const { scope } = splitStatisticsFilter(root, filters);
        expect([scope!(show), scope!(show, child.id), scope!(show, adult.id), scope!(drink)]).toEqual([true, true, false, false]);
    });

    test('a payment status and a discount code choose whole orders', () => {
        const filters = getStatisticsFilterBuilders(webshop);
        const orders = [createOrder([createItem(show)], { discountCodes: [DiscountCode.create({ code: 'VROEG' })] }), createOrder([createItem(show)])];
        const count = (builder: typeof filters.discountCode, value: string) => {
            const root = filters.builders[0].create() as GroupUIFilter;
            toggleOption(root, builder, value);
            return orders.filter(compileToInMemoryFilter(splitStatisticsFilter(root, filters).orders!, getStatisticsFilterCompilers(filters.questions))).length;
        };
        filters.discountCode.multipleChoiceOptions = getAnswerFilterOptions([{ id: 'VROEG', name: 'VROEG' }]);
        expect(count(filters.discountCode, 'VROEG')).toBe(1);
        // Nothing is paid yet
        expect(count(filters.paymentStatus, OrderPaymentStatus.Unpaid)).toBe(2);
        expect(count(filters.paymentStatus, OrderPaymentStatus.Paid)).toBe(0);
    });
});

test('[Regression] finds a filter on the payment status inside a filter group', () => {
    const filters = getStatisticsFilterBuilders(PrivateWebshop.create({ products: [show] }));
    const [root, group] = [0, 1].map(() => filters.builders[0].create() as GroupUIFilter);
    root.filters.push(group);
    expect(containsFilter(root, filters.paymentStatus)).toBe(false);
    toggleOption(group, filters.paymentStatus, OrderPaymentStatus.Paid);
    expect(containsFilter(root, filters.paymentStatus)).toBe(true);
});

test('[Regression] the fingerprint also changes when an order is saved again in the same second', () => {
    const order = createOrder([createItem(show)]);
    const before = getFingerprint([order]);
    order.data.cart.items[0].amount = 2;
    expect(getFingerprint([order])).not.toBe(before);
});

test('the fingerprint only changes with an order or a scan', () => {
    const ticket = TicketPrivate.create({ secret: 'a', index: 1, total: 1 });
    const orders = [createOrder([createItem(show)], { tickets: [ticket] }), createOrder([createItem(show)])];
    const before = getFingerprint(orders);
    expect(getFingerprint([...orders].reverse())).toBe(before);
    ticket.scannedAt = new Date();
    expect(getFingerprint(orders)).not.toBe(before);
});

test('[Regression] orders the moments by day and time, whatever the time in the date of a slot', () => {
    const method = WebshopTakeoutMethod.create({ name: TranslatedString.create('Zaal'), address: Address.createDefault(Country.Belgium) });
    const createSlot = (date: string, startTime: number, endTime: number) => WebshopTimeSlot.create({ date: at(date), startTime: startTime * 60, endTime: endTime * 60 });
    const slots = [createSlot('2027-01-11 07:00', 9, 10), createSlot('2027-01-10 08:00', 12, 13), createSlot('2027-01-10 09:00', 10, 11), createSlot('2027-01-10 15:00', 10, 11), createSlot('2027-01-10 09:00', 10, 12)];
    const orders = slots.map(timeSlot => createOrder([createItem(show)], { checkoutMethod: method, timeSlot }));
    expect(getCheckoutMoments(orders, null).rows.map(row => [row.name.split(' ').slice(-5).join(' '), row.amount])).toEqual([
        ['10 januari, 10:00 - 11:00', 2],
        ['10 januari, 10:00 - 12:00', 1],
        ['10 januari, 12:00 - 13:00', 1],
        ['11 januari, 9:00 - 10:00', 1],
    ]);
});

test('[Regression] a ticket for a whole order is no article that can be chosen', () => {
    const webshop = PrivateWebshop.create({ products: [show, drink], categories: [show, drink].map(product => Category.create({ name: product.name, productIds: [product.id] })) });
    const item = createItem(show);
    const tickets = [item.id, null].map((itemId, index) => TicketPrivate.create({ itemId, secret: String(index), index: 1, total: 1 }));
    const categories = getScansByCategory([createOrder([item], { tickets })], null, webshop, null);
    expect(categories.map(({ selectable, articles }) => [selectable, articles.map(({ name }) => name)])).toEqual([[true, ['Voorstelling']], [false, []]]);
});
