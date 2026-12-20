import { Address, BalanceItemWithPrivatePayments, CartItem, OrderData, OrderStatus, PrivateOrderWithTickets, Product, RecordSettings, RecordTextAnswer, RecordType, TranslatedString, WebshopTakeoutMethod, WebshopTimeSlot } from '@stamhoofd/structures';
import STTableRowFooter from '@stamhoofd/ui/layout/STTableRowFooter.vue';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import { Formatter } from '@stamhoofd/utility';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { Column } from '#tables/classes/Column';
import { getOrderListFields } from './getOrderListFields';
import { getOrderRecordColumn } from './getOrderRecordColumn';
import OrderListRow from './OrderListRow.vue';

enableAutoUnmount(afterEach);

function createOrder(pricePaid = 0) {
    const order = PrivateOrderWithTickets.create({
        number: 1047,
        status: OrderStatus.Created,
        data: OrderData.create({ administrationFee: 460000 }),
        balanceItems: [BalanceItemWithPrivatePayments.create({ pricePaid })],
    });
    order.data.customer.firstName = 'Lotte';
    return order;
}

test.each([
    [0, 'Niet betaald'],
    [410000, 'Nog '],
    [460000, ''],
    [470000, ''],
] as const)('shows a warning only for unpaid amounts when paid %i', (paid, prefix) => {
    const warning = paid === 410000 ? prefix + Formatter.price(50000) : prefix;
    const order = createOrder(paid);
    const wrapper = mount(OrderListRow, { props: { order, columns: getOrderListFields([]) } });
    const title = wrapper.getComponent(STTableRowTitle);
    expect(title.props()).toMatchObject({ title: 'Lotte', suffix: '#1047', value: Formatter.price(460000) });
    expect(wrapper.findAllComponents(STSecondaryText)).toHaveLength(warning ? 1 : 0);
    if (warning) {
        expect(title.getComponent(STSecondaryText).props()).toMatchObject({ icon: 'warning', variant: 'warning', label: warning });
    }
});

test.each([390, 834])('updates selected fields immediately at %i px', async (width) => {
    await page.viewport(width, 800);
    const order = createOrder();
    order.data.comments = 'Graag de saus apart verpakken. '.repeat(12).trim();
    order.data.cart.items = ['Pasta', 'Soep', 'IJs', 'Brood', 'Fruit'].map((name) => {
        const product = Product.create({ name });
        return CartItem.create({ product, productPrice: product.prices[0], amount: 2 });
    });
    order.data.timeSlot = WebshopTimeSlot.create({ date: new Date(2026, 11, 14) });
    order.data.checkoutMethod = WebshopTakeoutMethod.create({ name: 'Sporthal', address: Address.create({}) });
    const columns = getOrderListFields([
        new Column({ name: 'name', getValue: () => 'Lotte' }),
        new Column({ name: 'number', getValue: () => 1047 }),
        new Column({ name: 'Kleur', getValue: () => 'Blauw' }),
        new Column({ name: 'status', getValue: () => 'Nieuw' }),
    ]);
    const wrapper = mount(OrderListRow, { props: { order, columns } });
    expect(wrapper.findAllComponents(STSecondaryText).map(text => text.props('label'))).toEqual([
        'Niet betaald', '2x Pasta\n2x Soep\n2x IJs\n+ 2 andere artikels', order.data.comments,
    ]);
    expect(wrapper.findAllComponents(STTag).map(tag => tag.props('label'))).toEqual([
        'Nieuw', order.data.timeSlot.toString(), order.data.checkoutMethod.typeName + ' · Sporthal', 'Kleur: Blauw',
    ]);
    await wrapper.setProps({ columns: [] });
    expect(wrapper.text()).toBe('Lotte');
    expect(wrapper.findComponent(STTableRowFooter).exists()).toBe(false);
    await wrapper.setProps({ columns: columns.filter(field => field.id === 'comments') });
    expect(wrapper.getComponent(STSecondaryText).props()).toMatchObject({ icon: 'feedback-line', label: order.data.comments });
    expect(wrapper.getComponent(STTableRowTitle).text()).toBe('Lotte');
});

test('omits empty details and the fallback date of the table column', () => {
    const order = createOrder(460000);
    order.number = null;
    order.data.customer.firstName = '';
    order.data.comments = '  ';
    const columns = getOrderListFields([new Column({ name: 'validAt', getValue: () => '1990' })]);
    const wrapper = mount(OrderListRow, { props: { order, columns } });
    expect(wrapper.getComponent(STTableRowTitle).props()).toMatchObject({ title: 'Bestelling', suffix: '', value: Formatter.price(460000) });
    expect(wrapper.findComponent(STSecondaryText).exists()).toBe(false);
    expect(wrapper.findComponent(STTableRowFooter).exists()).toBe(false);
});

test('keeps question IDs independent of built-in fields and duplicate names', async () => {
    const order = createOrder(460000);
    order.data.comments = 'Apart verpakken';
    const questions = ['comments', 'name', 'Kleur', 'Kleur'].map((name, index) => {
        const settings = RecordSettings.create({ id: 'id-' + index, name: TranslatedString.create(name), type: RecordType.Textarea });
        order.data.recordAnswers.set(settings.id, RecordTextAnswer.create({ settings, value: 'Antwoord ' + index }));
        return getOrderRecordColumn(settings);
    });
    const columns = getOrderListFields(questions);
    const wrapper = mount(OrderListRow, { props: { order, columns } });
    expect(wrapper.getComponent(STSecondaryText).props('label')).toBe(order.data.comments);
    expect(wrapper.findAllComponents(STTag).map(tag => tag.props('label'))).toEqual([
        'comments: Antwoord 0', 'name: Antwoord 1', 'Kleur: Antwoord 2', 'Kleur: Antwoord 3',
    ]);
    expect(questions.map(column => column.legacyId)).toEqual(['comments', 'name', 'Kleur', 'Kleur']);
    expect(columns.filter(column => !column.enabled).map(column => column.id)).toEqual([
        'record:id-0', 'record:id-1', 'record:id-2', 'record:id-3',
    ]);
    await wrapper.setProps({ columns: columns.filter(field => field.id === 'record:id-3') });
    expect(wrapper.text()).toContain('Kleur: Antwoord 3');
    expect(wrapper.findAllComponents(STTag)).toHaveLength(1);
    expect(wrapper.findComponent(STSecondaryText).exists()).toBe(false);
});
