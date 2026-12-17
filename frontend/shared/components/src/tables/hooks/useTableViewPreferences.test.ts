import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { SortItemDirection } from '@stamhoofd/structures';
import { flushPromises } from '@vue/test-utils';
import { afterAll, afterEach, expect, test } from 'vitest';
import { createApp, effectScope, reactive, ref } from 'vue';
import { Column } from '../classes/Column';
import { useTableViewPreferences } from './useTableViewPreferences';

type Row = { status: number };

const status = new Column<Row, number>({
    name: 'status',
    icon: 'clock',
    getValue: row => row.status,
    compare: (a, b) => b - a,
    group: {
        getName: key => String(key),
        getFilter: key => ({ status: { $eq: key } }),
        getStyle: key => ({ icon: key === 1 ? 'new' : 'clock', color: 'success' }),
    },
});
const hidden = new Column<Row, number>({ name: 'hidden', enabled: false, getValue: row => row.status });
const flag = 'table-list-view';
const scope = effectScope();
afterAll(() => scope.stop());
const keys = ['table-view-preferences-test-a', 'table-view-preferences-test-b', 'column-configuration-test-a'];

afterEach(async () => {
    await Promise.all(keys.map(key => Storage.keyValue.removeItem(key)));
});

function setup(hasSlot = true, id = 'test-a') {
    const mobile = ref(false);
    const flags = reactive<string[]>([]);
    const app = createApp({});
    app.provide('$context', { platform: { config: { featureFlags: flags } }, organization: null });
    const view = scope.run(() => app.runWithContext(() => useTableViewPreferences(id, [status, hidden], mobile, hasSlot ? { 'list-row': () => [] } : {})))!;
    return { ...view, mobile, flags };
}

test('group keys use the same ordering as rows', () => {
    const key = status.group!.getKey({ status: 1 });
    expect(status.icon).toBe('clock');
    expect(status.compare!(key, 2)).toBe(status.doCompare({ status: 1 }, { status: 2 }));
    expect(status.group!.getName(key)).toBe('1');
    expect(status.group!.getFilter(key)).toEqual({ status: { $eq: 1 } });
    expect(status.group!.getStyle!(key)).toEqual({ icon: 'new', color: 'success' });
});

test.each([true, false])('desktop with list slot %s and forced mobile list', async (slot) => {
    const view = setup(slot);
    expect(view.mode.value).toBeNull();
    view.flags.push(flag);
    await flushPromises();
    expect(view.mode.value).toBe(slot ? 'list' : 'columns');
    view.setMode('columns');
    view.mobile.value = true;
    expect(view.mode.value).toBe('list');
    view.setMode('list');
    view.setGrouping({ column: status, direction: SortItemDirection.ASC });
    expect(view.grouping.value?.column).toBe(status);
    view.flags.pop();
    expect(view.mode.value).toBeNull();
    expect(view.grouping.value).toBeNull();
    view.flags.push(flag);
    expect(view.mode.value).toBe('list');
    view.mobile.value = false;
    expect(view.mode.value).toBe('columns');
    expect(view.grouping.value).toBeNull();
});

test('list choices survive remounts independently of legacy column settings and other tables', async () => {
    const legacy = JSON.stringify({ columns: [{ id: hidden.id, width: 230 }, { id: status.id, width: 142 }] });
    await Storage.keyValue.setItem(keys[2], legacy);
    const view = setup();
    view.setMode('columns');
    view.setListColumns([]);
    expect(await Storage.keyValue.getItem(keys[0])).toBeNull();
    view.flags.push(flag);
    await flushPromises();
    expect(view.mode.value).toBe('list');
    expect(view.listColumns.value).toEqual([status]);
    view.setListColumns([hidden]);
    view.setMode('columns');
    view.flags.pop();
    view.setMode('list');
    const restored = setup();
    const other = setup(true, 'test-b');
    restored.flags.push(flag);
    other.flags.push(flag);
    await flushPromises();
    expect(restored.mode.value).toBe('columns');
    restored.setMode('list');
    expect(restored.listColumns.value).toEqual([hidden]);
    expect(other.mode.value).toBe('list');
    expect(other.listColumns.value).toEqual([status]);
    expect(hidden.enabled).toBe(false);
    expect(status.enabled).toBe(true);
    expect(await Storage.keyValue.getItem(keys[2])).toBe(legacy);
});
