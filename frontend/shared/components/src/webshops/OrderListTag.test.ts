import { OrderStatus, OrderStatusHelper, PrivateOrderWithTickets } from '@stamhoofd/structures';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, test } from 'vitest';
import { nextTick, reactive } from 'vue';
import { Column } from '#tables/classes/Column';
import OrderListTag from './OrderListTag.vue';
import { orderStatusGroup } from './orderListMetadata';

enableAutoUnmount(afterEach);

function mountTag<T>(column: Column<PrivateOrderWithTickets, T>, status = OrderStatus.Created, flags = ['table-list-view']) {
    return mount(OrderListTag, {
        props: { column, order: PrivateOrderWithTickets.create({ status }) },
        global: { provide: { $context: { platform: { config: { featureFlags: flags } }, organization: null } } },
    });
}

test('row and group use the same icons in status order and preserve column colors', () => {
    const column = new Column<PrivateOrderWithTickets, OrderStatus>({
        name: 'status',
        getValue: order => order.status,
        getStyle: OrderStatusHelper.getColor,
        format: OrderStatusHelper.getName,
    });
    const statuses = Object.values(OrderStatus).filter(status => status !== OrderStatus.Deleted);
    expect(statuses.map((status) => {
        const wrapper = mountTag(column, status);
        const { name, variant } = wrapper.getComponent(STIcon).props();
        expect(wrapper.text()).toBe(orderStatusGroup.getName(status));
        expect(orderStatusGroup.getStyle(status)).toEqual({ icon: name, color: variant });
        return [status, name, variant, column.getStyleFor(wrapper.props('order'))];
    })).toEqual([
        [OrderStatus.Created, 'new', 'primary', 'info'],
        [OrderStatus.Prepared, 'clock', 'secondary', 'secundary'],
        [OrderStatus.Collect, 'box', 'tertiary', 'tertiary'],
        [OrderStatus.Completed, 'success', 'success', 'success'],
        [OrderStatus.Canceled, 'canceled', 'error', 'error'],
    ]);
    expect(mountTag(column, OrderStatus.Deleted).findComponent(STIcon).exists()).toBe(false);
});

test('long metadata stays neutral and follows the flag in both directions', async () => {
    const flags = reactive<string[]>([]);
    const label = 'Afhalen aan de hoofdingang van het ontmoetingscentrum';
    const column = new Column<PrivateOrderWithTickets, string>({ name: 'checkoutMethod', icon: 'location', getValue: () => label });
    const wrapper = mountTag(column, OrderStatus.Created, flags);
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
    const column = new Column<PrivateOrderWithTickets, number>({ name: 'openBalance', icon: 'warning', getValue: () => balance });
    const wrapper = mountTag(column);
    if (balance > 0) {
        expect(wrapper.getComponent(STIcon).props()).toMatchObject({ name: 'warning', variant: 'warning' });
    } else {
        expect(wrapper.findComponent(STIcon).exists()).toBe(false);
    }
});
