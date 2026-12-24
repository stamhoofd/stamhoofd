import { BalanceItemWithPrivatePayments, CheckoutMethodType, CheckoutMethodTypeHelper, OrderData, OrderStatus, OrderStatusHelper, PaymentMethod, PaymentMethodHelper, PrivateOrderWithTickets } from '@stamhoofd/structures';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { Column } from '#tables/classes/Column';
import OrderListTag from './OrderListTag.vue';
import { compareCheckoutMethods, comparePaymentMethods, orderStatusGroup } from './orderListMetadata';

enableAutoUnmount(afterEach);

function mountTag<T>(column: Column<PrivateOrderWithTickets, T>, order = PrivateOrderWithTickets.create({ status: OrderStatus.Created }), flags = ['table-list-view']) {
    return mount(OrderListTag, {
        props: { column, order },
        global: { provide: { $context: { platform: { config: { featureFlags: flags } }, organization: null } } },
    });
}

const statuses = [
    [OrderStatus.Created, 'new', 'primary', 'info'],
    [OrderStatus.Prepared, 'clock', 'secondary', 'secundary'],
    [OrderStatus.Collect, 'box', 'tertiary', 'tertiary'],
    [OrderStatus.Completed, 'success', 'success', 'success'],
    [OrderStatus.Canceled, 'canceled', 'error', 'error'],
    [OrderStatus.Deleted, 'trash', 'error', 'error'],
] as const;

test('skips translations for identical checkout and payment method keys', () => {
    const checkout = vi.spyOn(CheckoutMethodTypeHelper, 'getName');
    const payment = vi.spyOn(PaymentMethodHelper, 'getNameCapitalized');
    onTestFinished(() => {
        checkout.mockRestore();
        payment.mockRestore();
    });
    expect(compareCheckoutMethods(CheckoutMethodType.Delivery, CheckoutMethodType.Delivery)).toBe(0);
    expect(comparePaymentMethods(PaymentMethod.Transfer, PaymentMethod.Transfer)).toBe(0);
    expect.soft(checkout).not.toHaveBeenCalled();
    expect(payment).not.toHaveBeenCalled();
});

test('covers all statuses in order', () => {
    expect(statuses.map(([status]) => status)).toEqual(Object.values(OrderStatus));
});

test.each(statuses)('shares the %s icon with the group and preserves column colors when toggling the flag', async (status, icon, color, columnColor) => {
    const column = new Column<PrivateOrderWithTickets, OrderStatus>({
        name: 'status',
        getValue: order => order.status,
        getStyle: OrderStatusHelper.getColor,
        format: OrderStatusHelper.getName,
    });
    const flags = reactive<string[]>([]);
    const order = PrivateOrderWithTickets.create({ status });
    const wrapper = mountTag(column, order, flags);
    expect(wrapper.findComponent(STIcon).exists()).toBe(false);
    expect(column.getStyleFor(order)).toBe(columnColor);

    flags.push('table-list-view');
    await nextTick();
    expect(wrapper.getComponent(STIcon).props()).toMatchObject({ name: icon, variant: color });
    expect(wrapper.text()).toBe(orderStatusGroup.getName(status));
    expect(orderStatusGroup.getStyle(status)).toEqual({ icon, color });
    expect(column.getStyleFor(order)).toBe(columnColor);

    flags.pop();
    await nextTick();
    expect(wrapper.findComponent(STIcon).exists()).toBe(false);
    expect(column.getStyleFor(order)).toBe(columnColor);
});

test('long metadata stays neutral and follows the flag in both directions', async () => {
    const flags = reactive<string[]>([]);
    const label = 'Afhalen aan de hoofdingang van het ontmoetingscentrum';
    const column = new Column<PrivateOrderWithTickets, string>({ name: 'checkoutMethod', icon: 'location', getValue: () => label });
    const wrapper = mountTag(column, undefined, flags);
    expect(wrapper.text()).toBe('');
    flags.push('table-list-view');
    await nextTick();
    expect(wrapper.text()).toBe(label);
    expect(wrapper.getComponent(STIcon).props()).toMatchObject({ name: 'location', variant: undefined });
    flags.pop();
    await nextTick();
    expect(wrapper.text()).toBe('');
});

test.each([-100, 0, 100])('only warns about positive open balances (%i)', (balance) => {
    const column = new Column<PrivateOrderWithTickets, number>({ name: 'openBalance', icon: 'warning', getValue: order => order.openBalance });
    const order = PrivateOrderWithTickets.create({
        status: OrderStatus.Created,
        data: OrderData.create({ administrationFee: 100 }),
        balanceItems: [BalanceItemWithPrivatePayments.create({ pricePaid: 100 - balance })],
    });
    expect(order.openBalance).toBe(balance);
    const wrapper = mountTag(column, order);
    if (balance > 0) {
        expect(wrapper.getComponent(STIcon).props()).toMatchObject({ name: 'warning', variant: 'warning' });
    } else {
        expect(wrapper.findComponent(STIcon).exists()).toBe(false);
    }
});
