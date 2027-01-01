import { Address, BalanceItemWithPrivatePayments, CartItem, type CheckoutMethod, OrderData, OrderStatus, OrderStatusHelper, PrivateOrderWithTickets, Product, RecordSettings, RecordTextAnswer, RecordType, TranslatedString, WebshopDeliveryMethod, WebshopTakeoutMethod, WebshopTimeSlot, WebshopTimeSlots } from '@stamhoofd/structures';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import { Formatter } from '@stamhoofd/utility';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { shallowRef } from 'vue';
import { Column } from '#tables/classes/Column';
import { ListRowFields } from '#tables/classes/ListRow';
import TableListRow from '#tables/TableListRow.vue';
import { getOrderListFields } from './getOrderListFields';
import { getOrderRecordColumn } from './getOrderRecordColumn';
import { orderListRow } from './orderListRow';

enableAutoUnmount(afterEach);

const total = 46_0000;
const statusColumn = new Column<PrivateOrderWithTickets, OrderStatus>({ id: 'status', name: 'Status', getValue: order => order.status, format: OrderStatusHelper.getName });

function createOrder({ paid = total, status = OrderStatus.Created } = {}) {
    const order = PrivateOrderWithTickets.create({
        number: 1047,
        status,
        data: OrderData.create({ administrationFee: total }),
        balanceItems: [BalanceItemWithPrivatePayments.create({ pricePaid: paid })],
    });
    order.data.customer.firstName = 'Lotte';
    return order;
}

/** What the row shows, by default with the fields that show until the user changes them. */
function getContent(order: PrivateOrderWithTickets, columns = getOrderListFields([statusColumn]).filter(orderListRow.isDefaultField)) {
    const fields = new ListRowFields(order, columns);
    const { suffix, value, details = [], pills = [] } = orderListRow.getContent(order, fields);
    return {
        suffix,
        value,
        details: details.map(detail => detail.label).filter(Boolean),
        pills: pills.filter(pill => !!pill),
        rest: fields.rest().filter(fact => fact.value),
    };
}

test.each([
    { status: OrderStatus.Created, paid: 0, label: Formatter.price(total) + ' te betalen' },
    { status: OrderStatus.Created, paid: 41_0000, label: Formatter.price(5_0000) + ' te betalen' },
    { status: OrderStatus.Created, paid: total, label: undefined },
    { status: OrderStatus.Created, paid: 47_0000, label: Formatter.price(1_0000) + ' terug te betalen' },
    { status: OrderStatus.Canceled, paid: total, label: Formatter.price(total) + ' terug te betalen' },
    { status: OrderStatus.Canceled, paid: 0, label: undefined },
])('a $status order with $paid paid asks for: $label', ({ status, paid, label }) => {
    expect(getContent(createOrder({ status, paid }), getOrderListFields([])).pills).toEqual(label ? [{ label, icon: 'warning', variant: 'warning' }] : []);
});

test.each([
    [OrderStatus.Created, undefined],
    [OrderStatus.Prepared, { icon: 'clock', variant: undefined }],
    [OrderStatus.Collect, { icon: 'box', variant: undefined }],
    [OrderStatus.Completed, { icon: 'success', variant: undefined }],
    [OrderStatus.Canceled, { icon: 'canceled', variant: 'error' }],
    [OrderStatus.Deleted, { icon: 'trash', variant: 'error' }],
])('shows the status %s unless it is new', (status, pill) => {
    expect(getContent(createOrder({ status }), [statusColumn]).pills).toEqual(pill ? [{ label: OrderStatusHelper.getName(status), ...pill }] : []);
    expect(getContent(createOrder({ status }), []).pills).toEqual([]);
});

const slot = (date: string, startTime: number, endTime: number) => WebshopTimeSlot.create({ date: new Date(date), startTime, endTime });

test('tells the method with the icon of the first pill about the pick-up or delivery', () => {
    const order = createOrder();
    const columns = getOrderListFields([]);
    const getPills = (checkoutMethod: CheckoutMethod | null, timeSlot: WebshopTimeSlot | null, fields = columns) => {
        order.data.checkoutMethod = checkoutMethod;
        order.data.timeSlot = timeSlot;
        return getContent(order, fields).pills;
    };
    const address = Address.create({ street: 'Kerkstraat', number: '4', city: 'Gent' });
    const takeout = WebshopTakeoutMethod.create({ name: TranslatedString.create('Sporthal'), address });
    const delivery = WebshopDeliveryMethod.create({ name: TranslatedString.create('Levering aan huis') });
    const time = slot('2027-02-24T11:00:00Z', 14 * 60, 16 * 60);

    expect(getPills(takeout, time)).toMatchObject([{ icon: 'bag', iconLabel: takeout.typeName }, { icon: 'location', label: 'Sporthal' }]);
    expect(getPills(takeout, null)).toEqual([{ icon: 'bag', iconLabel: takeout.typeName, label: 'Sporthal' }]);
    expect(getPills(WebshopTakeoutMethod.create({ address }), null)).toEqual([{ icon: 'bag', label: takeout.typeName }]);
    expect(getPills(delivery, null)).toEqual([{ icon: 'truck', label: delivery.typeName }]);
    expect(getPills(null, null)).toEqual([]);

    expect(getPills(takeout, time, columns.filter(column => column.id !== 'checkoutMethod'))).toMatchObject([{ icon: 'date-time' }]);
    expect(getPills(takeout, time, columns.filter(column => column.id !== 'timeSlot'))).toMatchObject([{ icon: 'bag', label: 'Sporthal' }]);
});

test('shows a short date, with the hours only while a day has more than one time range', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T12:00:00Z') });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    const morning = slot('2027-02-24T11:00:00Z', 10 * 60 + 30, 12 * 60 + 30);
    const afternoon = slot('2027-02-24T11:00:00Z', 14 * 60, 16 * 60);
    const nextDay = slot('2027-02-25T11:00:00Z', 14 * 60, 16 * 60);
    const methods = (...slots: WebshopTimeSlot[]) => slots.map(timeSlot => WebshopTakeoutMethod.create({ address: Address.create({}), timeSlots: WebshopTimeSlots.create({ timeSlots: [timeSlot] }) }));
    const checkoutMethods = shallowRef(methods(morning, afternoon));
    const order = createOrder();
    order.data.timeSlot = morning;
    order.validAt = new Date('2026-12-10T11:00:00Z');
    const orderedAt = new Column<PrivateOrderWithTickets, Date>({ id: 'validAt', name: 'Besteld op', getValue: () => order.validAt!, format: date => Formatter.dateWithDay(date) });
    const columns = getOrderListFields([orderedAt], () => checkoutMethods.value);
    await page.viewport(390, 800);
    const time = mount(TableListRow<PrivateOrderWithTickets>, { props: { row: order, columns, listRow: orderListRow }, attachTo: document.body }).getComponent(STTag).get('.text').element;
    expect(time.scrollWidth).toBe(time.clientWidth);
    expect(getContent(order, columns)).toMatchObject({ pills: [{ label: 'wo 24 feb, 10:30 - 12:30' }], rest: [{ label: 'Besteld op', value: 'do 10 dec' }] });
    checkoutMethods.value = methods(morning, nextDay);
    expect(getContent(order, columns).pills).toMatchObject([{ label: 'wo 24 feb' }]);
});

test('stacks the articles, and hides them and the comments with their field', () => {
    const order = createOrder();
    order.data.comments = 'Apart verpakken';
    order.data.cart.items = ['Pasta', 'Soep', 'IJs', 'Brood', 'Fruit'].map((name) => {
        const product = Product.create({ name: TranslatedString.create(name) });
        return CartItem.create({ product, productPrice: product.prices[0], amount: 2 });
    });
    expect(getContent(order).details).toEqual(['2x Pasta\n2x Soep\n2x IJs\n+ 2 andere artikels', 'Apart verpakken']);
    expect(getContent(order, []).details).toEqual([]);
});

test('shows the price only when chosen, and nothing for empty values', () => {
    const order = createOrder();
    const columns = getOrderListFields([new Column<PrivateOrderWithTickets, string>({ id: 'validAt', name: 'Besteld op', getValue: () => '1990' })]);
    expect(getContent(order)).toMatchObject({ suffix: '#1047', value: '' });
    expect(getContent(order, columns).value).toBe(Formatter.price(total));
    order.number = null;
    order.data.customer.firstName = '';
    expect(getContent(order, columns)).toEqual({ suffix: '', value: Formatter.price(total), details: [], pills: [], rest: [] });
    expect(orderListRow.getTitle(order)).toBe('Bestelling');
});

test('keeps question IDs independent of built-in fields and duplicate names', () => {
    const order = createOrder();
    order.data.comments = 'Apart verpakken';
    const questions = ['comments', 'name', 'Kleur', 'Kleur'].map((name, index) => {
        const settings = RecordSettings.create({ id: 'id-' + index, name: TranslatedString.create(name), type: RecordType.Textarea });
        order.data.recordAnswers.set(settings.id, RecordTextAnswer.create({ settings, value: 'Antwoord ' + index }));
        return getOrderRecordColumn(settings);
    });
    const columns = getOrderListFields(questions);
    expect(getContent(order, columns)).toMatchObject({
        details: ['Apart verpakken'],
        rest: ['comments', 'name', 'Kleur', 'Kleur'].map((label, index) => ({ label, value: 'Antwoord ' + index })),
    });
    expect(questions.map(column => column.legacyId)).toEqual(['comments', 'name', 'Kleur', 'Kleur']);
    expect(columns.filter(column => column.id.startsWith('record:') && orderListRow.isDefaultField(column))).toEqual([]);
    expect(getContent(order, columns.filter(column => column.id === 'record:id-3')).rest).toEqual([{ label: 'Kleur', value: 'Antwoord 3' }]);
});
