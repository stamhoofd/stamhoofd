import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { PrivateOrderWithTickets, RecordSettings, RecordTextAnswer, RecordType, SortItemDirection, TranslatedString, Version } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import { Column } from '#tables/classes/Column';
import { TableObjectFetcher } from '#tables/classes/TableObjectFetcher';
import ModernTableView from '#tables/ModernTableView.vue';
import { getOrderRecordColumn } from './getOrderRecordColumn';

const id = 'order-record-preferences';
const key = 'column-configuration-' + id;

afterEach(async () => {
    await Storage.keyValue.removeItem(key);
});

async function openOrders(questionName = 'Kleur') {
    const order = PrivateOrderWithTickets.create({});
    const columns = reactive([new Column<PrivateOrderWithTickets, string>({ name: 'name', getValue: () => 'Lotte' })]) as Column<PrivateOrderWithTickets, any>[];
    for (const [recordId, value] of [['first', 'Blauw'], ['second', 'Rood']]) {
        const settings = RecordSettings.create({ id: recordId, name: TranslatedString.create(questionName), type: RecordType.Textarea });
        order.data.recordAnswers.set(recordId, RecordTextAnswer.create({ settings, value }));
        columns.push(getOrderRecordColumn(settings));
    }
    const tableObjectFetcher = reactive(new TableObjectFetcher<PrivateOrderWithTickets>({
        objectFetcher: { fetch: async () => ({ results: [order] }), fetchCount: async () => 1 },
    })) as unknown as TableObjectFetcher<PrivateOrderWithTickets>;
    const table = render(ModernTableView<PrivateOrderWithTickets>, {
        props: { title: 'Bestellingen', allColumns: columns, columnConfigurationId: id, tableObjectFetcher, onClick: vi.fn() },
        global: {
            provide: {
                navigation_currentComponent: new ComponentWithProperties(ModernTableView<PrivateOrderWithTickets>, {}),
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: true },
        },
    });
    const row = () => document.querySelector('.table-row .columns')?.textContent;
    await expect.poll(row).toContain('Lotte');
    return { table, columns, row, tableObjectFetcher };
}

test('remount restores only the second of two questions named Kleur', async () => {
    const first = await openOrders();
    first.columns[2].enabled = true;
    await expect.poll(first.row).toContain('Rood');
    await expect.poll(async () => (await Storage.keyValue.getItem(key)) ?? '').toContain(first.columns[2].id);
    await first.table.unmount();
    const reopened = await openOrders();
    await expect.poll(reopened.row).toContain('Rood');
    expect(reopened.row()).not.toContain('Blauw');
    expect(reopened.columns.map(column => column.enabled)).toEqual([true, false, true]);
});

test('legacy question names restore in order without losing the saved sort', async () => {
    await Storage.keyValue.setItem(key, JSON.stringify({
        version: Version,
        data: { columns: [{ id: 'Kleur', width: 150 }, { id: 'name', width: 200 }], sortColumnId: 'name', sortDirection: SortItemDirection.DESC },
    }));
    const { row, tableObjectFetcher } = await openOrders();
    await expect.poll(row).toContain('Blauw');
    expect(row()).not.toContain('Rood');
    expect(row()!.indexOf('Blauw')).toBeLessThan(row()!.indexOf('Lotte'));
    expect(tableObjectFetcher.sort).toEqual([{ key: 'name', order: SortItemDirection.DESC }]);
});

test('restores a legacy question sharing the built-in name ID after remount', async () => {
    await Storage.keyValue.setItem(key, JSON.stringify({
        version: Version,
        data: { columns: [{ id: 'name', width: 200 }, { id: 'name', width: 150 }] },
    }));
    const first = await openOrders('name');
    expect(first.columns.map(column => column.enabled)).toEqual([true, true, false]);
    await expect.poll(async () => (await Storage.keyValue.getItem(key)) ?? '').toContain('record:first');
    await first.table.unmount();

    const reopened = await openOrders('name');
    await expect.poll(reopened.row).toContain('Blauw');
    expect(reopened.row()!.indexOf('Lotte')).toBeLessThan(reopened.row()!.indexOf('Blauw'));
    expect(reopened.row()).not.toContain('Rood');
});
