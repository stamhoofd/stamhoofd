import { Column } from '@stamhoofd/components/tables/classes/Column';
import { getTableSort } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { getOrderListFields } from '@stamhoofd/components/webshops/getOrderListFields';
import { orderStatusGroup } from '@stamhoofd/components/webshops/orderListMetadata';
import { Address, OrderStatus, PaymentMethod, PrivateOrderWithTickets, SortItemDirection, TranslatedString, WebshopOnSiteMethod, WebshopTakeoutMethod, WebshopTimeSlot, compileToInMemoryFilter, privateOrderWithTicketsFilterCompilers } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { compareIndexKeys, getOrderIndexKey, groupedOrderKey, OrderIndexedDBIndex, ordersIndexedDBSorters, splitIndexFilter } from './ordersIndexedDBSorters';

function fields() {
    const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: order => order.status });
    const payment = new Column<PrivateOrderWithTickets, string>({ name: 'paymentMethod', enabled: false, icon: 'card', getValue: () => 'Bancontact, iDEAL' });
    const method = new Column<PrivateOrderWithTickets, string>({ name: 'checkoutMethod', enabled: false, getValue: () => '' });
    const time = new Column<PrivateOrderWithTickets, string>({ name: 'timeSlotTime', enabled: false, getValue: () => '' });
    return { status, payment, list: getOrderListFields([status, payment, method, time]) };
}

function orders() {
    return Object.values(OrderStatus).map((status, i) => {
        const order = PrivateOrderWithTickets.create({ status, number: i + 1 });
        if (i !== 0) {
            const address = Address.create({});
            order.data.checkoutMethod = i === 1 ? WebshopOnSiteMethod.create({ address }) : WebshopTakeoutMethod.create({ address, name: TranslatedString.create('Locatie ' + i) });
            order.data.timeSlot = WebshopTimeSlot.create({
                date: new Date(2026, 11, 20 - i),
                startTime: i === 1 ? 480 : 540,
                endTime: i === 2 ? 600 : 660,
            });
            order.data.paymentMethod = i === 2 ? PaymentMethod.iDEAL : PaymentMethod.Transfer;
        }
        return order;
    });
}

test.each([
    ['status', OrderIndexedDBIndex.Status],
    ['checkoutMethod', OrderIndexedDBIndex.CheckoutMethod],
    ['timeSlot', OrderIndexedDBIndex.TimeSlotTime],
    ['paymentMethod', OrderIndexedDBIndex.PaymentMethod],
] as const)('groups %s in query order and filters exactly the group or its complement', (id, index) => {
    const column = fields().list.find(field => field.id === id)!;
    const group = column.group!;
    const rows = orders();
    const stored = (order: PrivateOrderWithTickets) => groupedOrderKey(index, getOrderIndexKey(order, index) ?? undefined);
    for (const direction of [SortItemDirection.ASC, SortItemDirection.DESC]) {
        const sort = getTableSort([{ key: 'number', order: SortItemDirection.ASC }], { column, direction });
        expect(sort[0]).toEqual({ key: index, order: direction });
        const sign = direction === SortItemDirection.ASC ? 1 : -1;
        const actual = [...rows].sort((a, b) => sign * column.compare!(group.getKey(a), group.getKey(b)));
        const expected = [...rows].sort((a, b) => sign * compareIndexKeys(stored(a), stored(b)));
        expect(actual.map(order => order.id)).toEqual(expected.map(order => order.id));
    }
    for (const order of rows) {
        const key = group.getKey(order);
        expect(key).toBe(ordersIndexedDBSorters.get(index)!.getValue(order) ?? null);
        expect(group.getName(key)).toBeTruthy();
        const filter = group.getFilter(key);
        const matches = compileToInMemoryFilter(filter, privateOrderWithTicketsFilterCompilers);
        const excluded = compileToInMemoryFilter({ $not: filter }, privateOrderWithTicketsFilterCompilers);
        for (const other of rows) {
            const same = compareIndexKeys(stored(order), stored(other)) === 0;
            expect(matches(other)).toBe(same);
            expect(excluded(other)).toBe(!same);
        }
        if (id === 'status') {
            expect(group.getStyle!(key)).toEqual(orderStatusGroup.getStyle(order.status));
            expect(splitIndexFilter({ $not: filter }, null).coversFilter).toBe(true);
        }
    }
});

test('keeps row fields available without offering unavailable grouping options', () => {
    const [, first] = orders();
    for (const id of ['timeSlot', 'checkoutMethod']) {
        const field = getOrderListFields([]).find(column => column.id === id)!;
        expect(field.group).toBeUndefined();
        expect(field.getListField(first)).toEqual(fields().list.find(column => column.id === id)!.getListField(first));
    }
});

test('does not group two pickup locations as distinct checkout methods', () => {
    const address = Address.create({});
    const methods = ['A', 'B'].map(name => WebshopTakeoutMethod.create({ address, name: TranslatedString.create(name) }));
    const column = new Column<PrivateOrderWithTickets, string>({ name: 'checkoutMethod', getValue: () => '' });
    const field = getOrderListFields([column], () => methods).find(item => item.id === 'checkoutMethod')!;
    expect(field.group).toBeUndefined();
    const mixed = [methods[0], WebshopOnSiteMethod.create({ address })];
    expect(getOrderListFields([column], () => mixed).find(item => item.id === 'checkoutMethod')?.group).toBeDefined();
});

test('preserves row details and visibility independently of the group key', () => {
    const { status, payment, list } = fields();
    expect(status.group).toBeUndefined();
    expect(payment.group).toBeUndefined();
    expect(getOrderListFields([status]).some(field => field.id === 'paymentMethod')).toBe(false);
    const [empty, , , first, second] = orders();
    const time = list.find(field => field.id === 'timeSlot')!;
    const method = list.find(field => field.id === 'checkoutMethod')!;
    const paid = list.find(field => field.id === 'paymentMethod')!;
    expect(list.find(field => field.id === 'status')!.group!.getDirectionLabels?.()).toEqual({ ASC: 'Nieuw eerst', DESC: 'Geannuleerd eerst' });
    for (const field of [paid, method]) {
        expect(field.group!.getDirectionLabels?.()).toEqual({ ASC: 'A tot Z', DESC: 'Z tot A' });
    }
    expect(paid.enabled).toBe(false);
    first.data.paymentMethod = PaymentMethod.Transfer;
    expect(paid.group!.getKey(first)).toBe(PaymentMethod.Transfer);
    expect(paid.group!.menuLabel).toBe('Oorspronkelijke betaalmethode');
    expect(paid.getFormattedValue(first)).toBe('Bancontact, iDEAL');
    expect(time.getListField(empty)).toBeUndefined();
    expect(method.getListField(empty)).toBeUndefined();
    expect(time.group!.getName(time.group!.getKey(first))).toBe(first.data.timeSlot!.timeRangeString());
    expect(time.doCompare(first, second)).toBe(0);
    expect(time.getFormattedValue(first)).not.toBe(time.getFormattedValue(second));
});

test('sorts method groups by their visible names instead of enum keys', () => {
    const { list } = fields();
    const [, onsite, takeout] = orders();
    onsite.data.paymentMethod = PaymentMethod.PointOfSale;
    takeout.data.paymentMethod = PaymentMethod.Transfer;
    for (const id of ['checkoutMethod', 'paymentMethod']) {
        const column = list.find(field => field.id === id)!;
        const group = column.group!;
        expect(group.getName(group.getKey(takeout))).toBe(id === 'checkoutMethod' ? 'Afhalen' : 'Overschrijving');
        expect(group.getName(group.getKey(onsite))).toMatch(/^Ter plaatse/);
        expect(column.doCompare(takeout, onsite)).toBeLessThan(0);
    }
});
