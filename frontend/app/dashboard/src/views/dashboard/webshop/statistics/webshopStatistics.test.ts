import { OrderPaymentStatus } from '@stamhoofd/components/filters/filter-builders/orders.ts';
import type { GroupUIFilter } from '@stamhoofd/components/filters/GroupUIFilter.ts';
import type { RecordAnswer } from '@stamhoofd/structures';
import { Cart, CartItem, CartItemOption, CartItemPrice, Category, compileToInMemoryFilter, DiscountCode, isEmptyFilter, Option, OptionMenu, OrderData, OrderStatus, PrivateOrderWithTickets, PrivateWebshop, Product, ProductPrice, ProductType, RecordCategory, RecordChoice, RecordChooseOneAnswer, RecordSettings, RecordTextAnswer, RecordType, TicketPrivate, TranslatedString, WebshopMetaData } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test } from 'vitest';
import { clearItems, getStatisticsFilterBuilders, splitStatisticsFilter, toggleItems, toggleOption } from './getStatisticsFilterBuilders';
import { getFingerprint } from './loadStatisticsOrders';
import { getAnswerFilterOptions, getAnswerOptions, getAnswerRows, getStatisticsFilterCompilers, getStatisticsQuestions } from './statisticsQuestions';
import { formatPart, formatShare, getCheckoutMoments, getCountedProducts, getDiscountCodes, getOptionMenus, getProductsByCategory, getScansByCategory, getSeries, getTotalCapacity, getTotals, hasSeveralCategories, shiftDate, StatisticsInterval, StatisticsMetric } from './webshopStatistics';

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

const adult = ProductPrice.create({ name: 'Volwassene', price: 10_0000 });
const child = ProductPrice.create({ name: 'Kind', price: 5_0000 });
const show = Product.create({ name: 'Voorstelling', type: ProductType.Ticket, prices: [adult, child], stock: 100, usedStock: 60 });
const drink = Product.create({ name: 'Drankkaart', type: ProductType.Voucher, prices: [ProductPrice.create({ price: 20_0000 })] });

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

    test('puts orders of another period on the same days', () => {
        const earlier = orders.map(order => createOrder(order.data.cart.items, { createdAt: shiftDate(order.createdAt, -365) }));
        expect(getSeries(earlier, { ...options, shiftDays: 365 }).values).toEqual(getSeries(orders, options).values);
    });

    test('has no average for a day without orders', () => {
        expect(getSeries(orders, { ...options, metric: StatisticsMetric.Average }).values).toEqual([10_0000, 10_0000, 10_0000, null]);
    });
});

test('shiftDate keeps the time when the clock changes in between', () => {
    // The clock moves forward on 28 March 2027 and back on 31 October 2027
    for (const [from, days, to] of [['2027-03-27 20:15', 1, '2027-03-28 20:15'], ['2027-03-27 20:45', 1, '2027-03-28 20:45'], ['2027-10-30 20:15', 2, '2027-11-01 20:15'], ['2027-04-01 08:00', -10, '2027-03-22 08:00']] as const) {
        expect(shiftDate(at(from), days)).toEqual(at(to));
    }
});

test('shares are only rounded to 100% when they are complete', () => {
    expect([0, 0.004, 0.915, 0.999, 1].map(formatShare)).toEqual(['0%', '< 1%', '91%', '99%', '100%']);
    expect([0, 0.004, 0.915, 0.999].map(formatPart)).toEqual(['0%', '< 1%', '92%', '100%']);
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
        const disabled = Product.create({ name: 'Afgelast', enabled: false, stock: 100 });
        const stopped = Product.create({ name: 'Stopgezet', enabled: false, stock: 10, usedStock: 10 });
        const shop = PrivateWebshop.create({ products: [show, disabled, stopped] });
        expect(getTotalCapacity(getCountedProducts(shop, [createOrder([createItem(stopped)])]), shop, null)).toEqual({ total: 110, remaining: 40 });
    });

    test('[Regression] a single price only has its own stock, not that of the whole article', () => {
        const limited = ProductPrice.create({ name: 'Vroege vogel', stock: 20, usedStock: 15 });
        const concert = Product.create({ name: 'Concert', prices: [adult, limited], stock: 100, usedStock: 60 });
        expect(getTotalCapacity([concert], webshop, (_, priceId) => priceId === undefined || priceId === adult.id)).toBeNull();
        expect(getTotalCapacity([concert], webshop, (_, priceId) => priceId === undefined || priceId === limited.id)).toEqual({ total: 20, remaining: 5 });
    });
});

describe('getProductsByCategory', () => {
    const unsold = Product.create({ name: 'Workshop' });
    const hidden = Product.create({ name: 'Verborgen', hidden: true });
    const webshop = PrivateWebshop.create({
        products: [show, unsold, hidden, drink],
        categories: [Category.create({ name: 'Tickets', productIds: [show.id, unsold.id, hidden.id] }), Category.create({ name: 'Extra', productIds: [drink.id] })],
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
    const createMenu = (name: string, options = ['Worst', 'Ribbetjes']) => OptionMenu.create({ name, options: options.map(name => Option.create({ name })) });
    const [first, second] = [createMenu('Eerste stuk vlees'), createMenu('Tweede stuk vlees')];
    const choose = (menu: OptionMenu, index: number) => CartItemOption.create({ optionMenu: menu, option: menu.options[index] });
    const barbecue = Product.create({ name: 'Barbecue', optionMenus: [first, second] });

    test('[Regression] the same plate is one combination, in whatever order it was chosen', () => {
        const orders = [createOrder([createItem(barbecue, { options: [choose(first, 0), choose(second, 1)] }), createItem(barbecue, { amount: 2, options: [choose(first, 1), choose(second, 0)] }), createItem(barbecue, { options: [choose(first, 0), choose(second, 0)] })])];
        const [row] = getProductsByCategory(orders, null, null)[0].rows;
        expect(row.children?.map(({ name, amount }) => [name, amount])).toEqual([['Worst + Ribbetjes', 3], ['Worst + Worst', 1]]);
        expect(getOptionMenus(orders, null)).toMatchObject([{ rows: [{ name: 'Worst', amount: 5 }, { name: 'Ribbetjes', amount: 3 }] }]);
    });

    test('keeps two different questions with the same options apart', () => {
        const [vegetarian, parking] = [createMenu('Vegetarisch', ['Ja', 'Nee']), createMenu('Parking', ['Ja', 'Nee'])];
        const product = Product.create({ name: 'Menu', optionMenus: [vegetarian, parking] });
        const orders = [createOrder([createItem(product, { options: [choose(vegetarian, 0), choose(parking, 1)] }), createItem(product, { options: [choose(vegetarian, 1), choose(parking, 0)] })])];
        expect(getOptionMenus(orders, null).map(({ name }) => name)).toEqual(['Vegetarisch', 'Parking']);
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
        toggleItems(root, filters.items, filters.items.article, [show]);
        const { scope, isGeneral, orders } = splitStatisticsFilter(root, filters);
        expect([scope!(show), scope!(drink), isGeneral, isEmptyFilter(orders)]).toEqual([true, false, true, true]);
        clearItems(root, filters.items);
        expect(splitStatisticsFilter(root, filters).scope).toBeNull();
    });

    test('a chosen price only counts that price', () => {
        const filters = getStatisticsFilterBuilders(webshop);
        const root = filters.builders[0].create() as GroupUIFilter;
        toggleItems(root, filters.items, filters.items.price!, [child]);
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

test('the fingerprint only changes with an order or a scan', () => {
    const ticket = TicketPrivate.create({ secret: 'a', index: 1, total: 1 });
    const orders = [createOrder([createItem(show)], { tickets: [ticket] }), createOrder([createItem(show)])];
    const before = getFingerprint(orders);
    expect(getFingerprint([...orders].reverse())).toBe(before);
    ticket.scannedAt = new Date();
    expect(getFingerprint(orders)).not.toBe(before);
});
