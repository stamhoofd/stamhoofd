import { getMemberListConfigurationId } from '#members/helpers/getMemberListConfigurationId';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { SortItemDirection } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { flushPromises } from '@vue/test-utils';
import { afterAll, afterEach, expect, test, vi } from 'vitest';
import { createApp, effectScope, reactive, ref, shallowReactive } from 'vue';
import { Column } from '#tables/classes/Column';
import { type TableViewMode, useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';

type Row = { status: number };

const status = new Column<Row, number>({
    name: 'status',
    icon: 'clock',
    getValue: row => row.status,
    compare: (a, b) => b - a,
    group: {
        isValidKey: key => typeof key === 'number',
        getName: key => String(key),
        getFilter: key => ({ status: { $eq: key } }),
        getStyle: key => ({ icon: key === 1 ? 'new' : 'clock', color: 'success' }),
    },
});
const hidden = new Column<Row, number>({ name: 'hidden', enabled: false, getValue: row => row.status });
const flag = 'table-list-view';
const scope = effectScope();
afterAll(() => scope.stop());
const modeKey = 'table-view-mode-test-a';
const columnsKey = 'table-list-columns-test-a';
const legacyKey = 'column-configuration-test-a';
const collapsedKey = 'table-collapsed-' + JSON.stringify(['test-a', 'status']);
const keys = [collapsedKey, 'table-collapsed-' + JSON.stringify(['test-a', 'other']), modeKey, columnsKey, legacyKey, 'table-view-mode-test-b', 'table-list-columns-test-b'];

afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(keys.map(key => Storage.keyValue.removeItem(key)));
});

function useTestTableView(hasListRow = true, id = 'test-a', initiallyEnabled = false, columns = [status, hidden], listConfigurationId?: string, defaultMode?: TableViewMode, appType = 'dashboard') {
    const mobile = ref(false);
    const flags = reactive<string[]>(initiallyEnabled ? [flag] : []);
    const app = createApp({});
    app.provide('$context', { platform: { config: { featureFlags: flags } }, organization: null });
    app.provide('stamhoofd_app', appType);
    const view = scope.run(() => app.runWithContext(() => useTableViewPreferences(id, columns, mobile, hasListRow, listConfigurationId, undefined, defaultMode)))!;
    return { ...view, mobile, flags };
}

test.each([
    { platformName: 'stamhoofd', app: 'admin', mode: 'list' },
    { platformName: 'stamhoofd', app: 'dashboard', mode: null },
    { platformName: 'keeo', app: 'admin', mode: null },
    { platformName: 'ravot', app: 'admin', mode: null },
])('without the feature flag, the $app app of $platformName starts with $mode', async ({ platformName, app, mode }) => {
    TestUtils.setEnvironment('platformName', platformName);
    const view = useTestTableView(true, 'test-a', false, undefined, undefined, undefined, app);
    await flushPromises();
    expect(view.mode.value).toBe(mode);
});

test('the admin app of Stamhoofd keeps the columns in a table that asks for them, except on a phone', async () => {
    TestUtils.setEnvironment('platformName', 'stamhoofd');
    const view = useTestTableView(true, 'test-a', false, undefined, undefined, 'columns', 'admin');
    await flushPromises();
    expect(view.mode.value).toBe('columns');
    view.mobile.value = true;
    expect(view.mode.value).toBe('list');
});

test('starts with the columns in a table that asks for them, except on a phone, until the user chooses the list', async () => {
    const open = async () => {
        const view = useTestTableView(true, 'test-a', true, undefined, undefined, 'columns');
        await flushPromises();
        return view;
    };
    const view = await open();
    expect(view.mode.value).toBe('columns');
    view.mobile.value = true;
    expect(view.mode.value).toBe('list');
    view.mobile.value = false;
    view.setMode('list');
    await flushPromises();
    expect((await open()).mode.value).toBe('list');
});

test('clears unavailable grouping when refreshed fields no longer support it', async () => {
    const fields = shallowReactive([status, hidden]);
    const view = useTestTableView(true, 'test-a', true, fields);
    await flushPromises();
    view.setGrouping({ column: status, direction: SortItemDirection.DESC });
    expect(view.grouping.value?.column).toBe(status);
    const replacement = new Column<Row, number>({ name: 'status', getValue: row => row.status });
    fields.splice(0, 1, replacement);
    await flushPromises();
    expect(view.grouping.value).toBeNull();
    expect(view.listColumns.value[0]).toBe(replacement);
    fields.splice(0, 1, status);
    await flushPromises();
    expect(view.grouping.value).toBeNull();
    view.setGrouping({ column: status, direction: SortItemDirection.ASC });
    expect(view.grouping.value?.column).toBe(status);
});

test.each(['paymentMethod', 'checkoutMethod'])('restores collapsed keys when %s becomes groupable after a configuration refresh', async (id) => {
    const key = 'table-collapsed-' + JSON.stringify(['test-a', id]);
    await Storage.keyValue.setItem(key, '[1,1,"bad"]');
    try {
        const fields = shallowReactive([status, new Column<Row, number>({ name: id, getValue: row => row.status })]);
        const view = useTestTableView(true, 'test-a', true, fields);
        await flushPromises();
        const read = vi.spyOn(Storage.keyValue, 'getItem');
        const method = new Column<Row, number>({ name: id, getValue: row => row.status, group: status.group!, compare: status.compare! });
        fields.splice(1, 1, method);
        await flushPromises();
        view.setGrouping({ column: method, direction: SortItemDirection.ASC });
        expect(view.collapsedKeys.value).toEqual([1]);
        expect(read).toHaveBeenCalledExactlyOnceWith(key);
    } finally {
        await Storage.keyValue.removeItem(key);
    }
});

test('group keys use the same ordering as rows', () => {
    const key = status.group!.getKey({ status: 1 });
    expect(status.icon).toBe('clock');
    expect(status.compare!(key, 2)).toBe(status.doCompare({ status: 1 }, { status: 2 }));
    expect(status.group!.getName(key)).toBe('1');
    expect(status.group!.getFilter(key)).toEqual({ status: { $eq: 1 } });
    expect(status.group!.getStyle!(key)).toEqual({ icon: 'new', color: 'success' });
});

test.each([true, false])('desktop with list row %s and forced mobile list', async (slot) => {
    const view = useTestTableView(slot);
    expect(view.mode.value).toBeNull();
    view.flags.push(flag);
    await flushPromises();
    expect(view.mode.value).toBe(slot ? 'list' : 'columns');
    view.setMode('columns');
    view.mobile.value = true;
    expect(view.mode.value).toBe('list');
    view.setMode('list');
    await flushPromises();
    expect(await Storage.keyValue.getItem(modeKey)).toBe(slot ? JSON.stringify('columns') : null);
    view.setGrouping({ column: status, direction: SortItemDirection.ASC });
    expect(view.grouping.value?.column).toBe(status);
    view.flags.pop();
    expect(view.mode.value).toBeNull();
    expect(view.grouping.value).toBeNull();
    view.setGrouping(null);
    view.flags.push(flag);
    expect(view.mode.value).toBe('list');
    expect(view.grouping.value).toEqual({ column: status, direction: SortItemDirection.ASC });
    view.mobile.value = false;
    expect(view.mode.value).toBe('columns');
    expect(view.grouping.value).toBeNull();
});

test('list choices survive remounts independently of legacy column settings and other tables', async () => {
    const legacy = JSON.stringify({ columns: [{ id: hidden.id, width: 230 }, { id: status.id, width: 142 }] });
    await Storage.keyValue.setItem(legacyKey, legacy);
    const view = useTestTableView();
    view.setMode('columns');
    view.setListColumns([]);
    expect(await Storage.keyValue.getItem(columnsKey)).toBeNull();
    expect(await Storage.keyValue.getItem(modeKey)).toBeNull();
    view.flags.push(flag);
    await flushPromises();
    expect(view.mode.value).toBe('list');
    expect(view.listColumns.value).toEqual([status]);
    view.setListColumns([hidden]);
    await flushPromises();
    view.flags.pop();
    view.setListColumns([]);
    await flushPromises();
    expect(view.listColumns.value).toEqual([hidden]);
    expect(await Storage.keyValue.getItem(columnsKey)).toBe(JSON.stringify([hidden.id]));
    view.flags.push(flag);
    view.setMode('columns');
    view.flags.pop();
    view.setMode('list');
    const restored = useTestTableView();
    const other = useTestTableView(true, 'test-b');
    restored.flags.push(flag);
    other.flags.push(flag);
    await flushPromises();
    expect(restored.mode.value).toBe('columns');
    restored.setMode('list');
    expect(restored.mode.value).toBe('list');
    const reopened = useTestTableView();
    reopened.flags.push(flag);
    await flushPromises();
    expect(reopened.mode.value).toBe('list');
    expect(await Storage.keyValue.getItem(modeKey)).toBe(JSON.stringify('list'));
    expect(restored.listColumns.value).toEqual([hidden]);
    expect(other.mode.value).toBe('list');
    expect(other.listColumns.value).toEqual([status]);
    expect(hidden.enabled).toBe(false);
    expect(status.enabled).toBe(true);
    expect(await Storage.keyValue.getItem(legacyKey)).toBe(legacy);
});

test.each(['group', 'category'])('preserves a %s-specific field choice with shared column settings', async (kind) => {
    const key = (id: string) => getMemberListConfigurationId('test-a', { [kind]: { id } });
    keys.push('table-list-columns-' + key('a'), 'table-list-columns-' + key('b'));
    const first = useTestTableView(true, 'test-a', true, [status, hidden], key('a'));
    await flushPromises();
    first.setListColumns([hidden]);
    const second = useTestTableView(true, 'test-a', true, [status], key('b'));
    await flushPromises();
    second.setListColumns([status]);
    const restored = useTestTableView(true, 'test-a', true, [status, hidden], key('a'));
    await flushPromises();
    expect(restored.listColumns.value).toEqual([hidden]);
    expect(key('a')).not.toBe(getMemberListConfigurationId('test-a', {}));
    expect(key('a')).not.toBe(getMemberListConfigurationId('test-a', { [kind === 'group' ? 'category' : 'group']: { id: 'a' } }));
});

test('group methods retain their original receiver', () => {
    class StatusGroup {
        private readonly label = 'status';
        getName(key: number) {
            return this.label + key;
        }

        getFilter(key: number) {
            return { [this.label]: { $eq: key } };
        }

        getStyle() {
            return { icon: this.label };
        }
    }

    const column = new Column<Row, number>({
        name: 'status',
        getValue: row => row.status,
        compare: (a, b) => a - b,
        group: new StatusGroup(),
    });
    expect(column.group!.getName(1)).toBe('status1');
    expect(column.group!.getFilter(1)).toEqual({ status: { $eq: 1 } });
    expect(column.group!.getStyle!(1)).toEqual({ icon: 'status' });
});

test.each([
    { ids: ['removed'], expected: [status] },
    { ids: ['removed', hidden.id], expected: [hidden] },
    { ids: [], expected: [] },
])('restores valid list choices for $ids', async ({ ids, expected }) => {
    await Storage.keyValue.setItem(columnsKey, JSON.stringify(ids));
    const view = useTestTableView();
    view.flags.push(flag);
    await flushPromises();
    expect(view.listColumns.value).toEqual(expected);
});

test('rejects unsupported grouping and allows clearing an active group', async () => {
    const view = useTestTableView();
    view.flags.push(flag);
    await flushPromises();
    const group = { column: status, direction: SortItemDirection.DESC };
    view.setGrouping(group);
    view.setGrouping({ column: hidden, direction: SortItemDirection.ASC });
    expect(view.grouping.value).toEqual(group);
    const foreign = new Column<Row, number>({
        name: 'foreign',
        getValue: row => row.status,
        compare: (a, b) => a - b,
        group: status.group!,
    });
    view.setGrouping({ column: foreign, direction: SortItemDirection.DESC });
    expect(view.grouping.value).toEqual(group);
    view.setGrouping(null);
    expect(view.grouping.value).toBeNull();
});

test('ignores a pending read when the flag is turned off', async () => {
    const view = useTestTableView();
    await Storage.keyValue.setItem(modeKey, JSON.stringify('columns'));
    view.flags.push(flag);
    view.flags.pop();
    await flushPromises();
    expect(view.mode.value).toBeNull();
    await Storage.keyValue.removeItem(modeKey);
    view.flags.push(flag);
    await flushPromises();
    expect(view.mode.value).toBe('list');
});

test('invalid mode JSON preserves list visibility', async () => {
    await Storage.keyValue.setItem(columnsKey, JSON.stringify([hidden.id]));
    await Storage.keyValue.setItem(modeKey, '{');
    const view = useTestTableView();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    view.flags.push(flag);
    await flushPromises();
    expect(view.mode.value).toBe('list');
    expect(view.listColumns.value).toEqual([hidden]);
    view.setMode('columns');
    await flushPromises();
    expect(await Storage.keyValue.getItem(modeKey)).toBe(JSON.stringify('columns'));
});

test('group keys and row comparison use the same getter receiver', () => {
    const column = new Column<Row, number>({
        name: 'status',
        getValue(this: unknown, row) {
            expect(this).toBe(column);
            return row.status;
        },
        compare: (a, b) => a - b,
        group: {
            getName: String,
            getFilter: key => ({ status: { $eq: key } }),
        },
    });
    const first = { status: 1 };
    const second = { status: 2 };
    expect(column.group!.getKey(first)).toBe(1);
    expect(column.doCompare(first, second)).toBe(-1);
});

test.each(['throw', 'reject'])('retains choices when storage fails with %s', async (failure) => {
    const view = useTestTableView();
    view.flags.push(flag);
    await flushPromises();
    const error = new Error('Storage unavailable');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(Storage.keyValue, 'setItem').mockImplementation(() => {
        if (failure === 'throw') {
            throw error;
        }
        return Promise.reject(error);
    });
    view.setListColumns([hidden]);
    view.setMode('columns');
    await flushPromises();
    expect(view.mode.value).toBe('columns');
    expect(view.listColumns.value).toEqual([hidden]);
    expect(logged).toHaveBeenCalledWith(error);
});

test('list visibility does not reorder the row layout', async () => {
    const view = useTestTableView();
    view.flags.push(flag);
    await flushPromises();
    view.setListColumns([hidden, status]);
    expect(view.listColumns.value).toEqual([status, hidden]);
});

test('desktop without a list slot ignores list mode without saving it', async () => {
    const view = useTestTableView(false);
    view.flags.push(flag);
    await flushPromises();
    view.setMode('list');
    expect(view.mode.value).toBe('columns');
    expect(await Storage.keyValue.getItem(modeKey)).toBeNull();
});

test('two instances changing different preferences preserve both choices', async () => {
    const first = useTestTableView();
    const second = useTestTableView();
    first.flags.push(flag);
    second.flags.push(flag);
    await flushPromises();
    first.setListColumns([hidden]);
    second.setMode('columns');
    await flushPromises();
    const reopened = useTestTableView();
    reopened.flags.push(flag);
    await flushPromises();
    expect(reopened.mode.value).toBe('columns');
    expect(reopened.listColumns.value).toEqual([hidden]);
});

test.each(['{', JSON.stringify([hidden.id, 42])])('invalid visibility data %s preserves desktop mode', async (json) => {
    await Storage.keyValue.setItem(modeKey, JSON.stringify('columns'));
    await Storage.keyValue.setItem(columnsKey, json);
    const view = useTestTableView();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    view.flags.push(flag);
    await flushPromises();
    expect(view.mode.value).toBe('columns');
    expect(view.listColumns.value).toEqual([status]);
});

test('loads both saved choices when the flag is already enabled at setup', async () => {
    await Storage.keyValue.setItem(modeKey, JSON.stringify('columns'));
    await Storage.keyValue.setItem(columnsKey, JSON.stringify([hidden.id]));
    const view = useTestTableView(true, 'test-a', true);
    await flushPromises();
    expect(view.mode.value).toBe('columns');
    expect(view.listColumns.value).toEqual([hidden]);
});

test('only reads list preferences once the flag is enabled', async () => {
    const read = vi.spyOn(Storage.keyValue, 'getItem');
    const view = useTestTableView();
    await flushPromises();
    expect(read).not.toHaveBeenCalled();
    view.flags.push(flag);
    await flushPromises();
    expect(read).toHaveBeenCalledWith(modeKey);
    expect(read).toHaveBeenCalledWith(columnsKey);
    read.mockClear();
    view.flags.pop();
    await flushPromises();
    expect(read).not.toHaveBeenCalled();
});

test('row-only comparators work for ungrouped columns', () => {
    const settings = {
        name: 'status',
        getValue: (row: Row) => row.status,
        compareObjects: (a: Row, b: Row) => a.status - b.status,
    };
    const column = new Column<Row, number>(settings);
    expect(column.doCompare({ status: 1 }, { status: 2 })).toBe(-1);
    type Settings = ConstructorParameters<typeof Column<Row, number>>[0];
    const grouped = { ...settings, group: status.group! };
    expectTypeOf(grouped).not.toExtend<Settings>();
});

test('grouping keeps a snapshot of the validated choice', async () => {
    const view = useTestTableView(true, 'test-a', true);
    await flushPromises();
    const choice = { column: status, direction: SortItemDirection.ASC };
    view.setGrouping(choice);
    choice.column = hidden;
    choice.direction = SortItemDirection.DESC;
    expect(view.grouping.value?.column).toBe(status);
    expect(view.grouping.value?.direction).toBe(SortItemDirection.ASC);
    expect(Object.isFrozen(view.grouping.value)).toBe(true);
});

test('grouping accepts choices with prototype getters', async () => {
    class Choice {
        get column() {
            return status;
        }

        get direction() {
            return SortItemDirection.DESC;
        }
    }

    const view = useTestTableView(true, 'test-a', true);
    await flushPromises();
    view.setGrouping(new Choice());
    expect(view.grouping.value?.column).toBe(status);
    expect(view.grouping.value?.direction).toBe(SortItemDirection.DESC);
});

test('list defaults precede restoration of the desktop columns', async () => {
    const first = new Column<Row, number>({ name: 'first', getValue: row => row.status });
    const second = new Column<Row, number>({ name: 'second', enabled: false, getValue: row => row.status });
    const view = useTestTableView(true, 'test-a', true, [first, second]);
    first.enabled = false;
    second.enabled = true;
    await flushPromises();
    expect(view.listColumns.value).toEqual([first]);
});

test('a slow first write cannot overwrite a later choice', async () => {
    const view = useTestTableView(true, 'test-a', true);
    await flushPromises();
    const write = Storage.keyValue.setItem.bind(Storage.keyValue);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    vi.spyOn(Storage.keyValue, 'setItem').mockImplementationOnce(async (key, value) => {
        await pending;
        await write(key, value);
    });
    view.setMode('list');
    const reopened = useTestTableView(true, 'test-a', true);
    await flushPromises();
    view.setMode('columns');
    await flushPromises();
    expect(reopened.mode.value).toBeNull();
    release();
    await flushPromises();
    expect(reopened.mode.value).toBe('columns');
    expect(await Storage.keyValue.getItem(modeKey)).toBe(JSON.stringify('columns'));
});

test('a late read from a previous activation cannot replace newer choices', async () => {
    let release!: (value: string) => void;
    const pending = new Promise<string>((resolve) => {
        release = resolve;
    });
    const read = Storage.keyValue.getItem.bind(Storage.keyValue);
    let first = true;
    vi.spyOn(Storage.keyValue, 'getItem').mockImplementation((key) => {
        if (key === modeKey && first) {
            first = false;
            return pending;
        }
        return read(key);
    });
    const view = useTestTableView(true, 'test-a', true);
    await flushPromises();
    expect(view.mode.value).toBeNull();
    view.flags.pop();
    await Storage.keyValue.setItem(modeKey, JSON.stringify('columns'));
    view.flags.push(flag);
    await flushPromises();
    expect(view.mode.value).toBe('columns');
    release(JSON.stringify('list'));
    await flushPromises();
    expect(view.mode.value).toBe('columns');
});

test('restores validated collapsed keys per table and grouping, independent of direction and visibility', async () => {
    const other = new Column<Row, number>({ name: 'other', getValue: row => row.status, group: status.group!, compare: status.compare! });
    const view = useTestTableView(true, 'test-a', true, [status, other]);
    await flushPromises();
    view.setGrouping({ column: status, direction: SortItemDirection.ASC });
    view.setCollapsed(0, true);
    view.setCollapsed(1, true);
    view.setGrouping({ column: other, direction: SortItemDirection.ASC });
    expect(view.collapsedKeys.value).toEqual([]);
    view.setCollapsed(2, true);
    view.setMode('columns');
    expect(view.collapsedKeys.value).toEqual([]);
    view.setMode('list');
    expect(view.collapsedKeys.value).toEqual([2]);
    view.flags.pop();
    view.setCollapsed(2, false);
    expect(view.collapsedKeys.value).toEqual([]);
    view.flags.push(flag);
    expect(view.collapsedKeys.value).toEqual([2]);

    const restored = useTestTableView(true, 'test-a', true);
    const separate = useTestTableView(true, 'test-b', true);
    await flushPromises();
    for (const table of [restored, separate]) {
        table.setGrouping({ column: status, direction: SortItemDirection.DESC });
    }
    expect(separate.collapsedKeys.value).toEqual([]);
    expect(restored.collapsedKeys.value).toEqual([0, 1]);
    restored.setCollapsed(0, false);
    await flushPromises();
    expect(await Storage.keyValue.getItem(collapsedKey)).toBe('[1]');
});

test('rejects invalid and duplicate keys from old collapsed preferences', async () => {
    await Storage.keyValue.setItem(collapsedKey, '[1,1,"bad",null,{}]');
    const view = useTestTableView(true, 'test-a', true);
    await flushPromises();
    view.setGrouping({ column: status, direction: SortItemDirection.ASC });
    expect(view.collapsedKeys.value).toEqual([1]);
});

test('a table that always has the list can start grouped, without the feature flag', async () => {
    const app = createApp({});
    app.provide('$context', { platform: { config: { featureFlags: [] } }, organization: null });
    app.provide('stamhoofd_app', 'dashboard');
    const view = scope.run(() => app.runWithContext(() => useTableViewPreferences('test-a', [status, hidden], ref(false), true, undefined, undefined, undefined, { defaultGroupColumn: status, isListAlwaysAvailable: true })))!;
    await flushPromises();

    expect(view.mode.value).toBe('list');
    expect(view.grouping.value).toEqual({ column: status, direction: SortItemDirection.ASC });
    expect(view.isDefaultGrouping.value).toBe(true);
    view.setGrouping(null);
    expect(view.grouping.value).toBeNull();
    expect(view.isDefaultGrouping.value).toBe(false);
    // The columns are never grouped
    view.setMode('columns');
    expect(view.isDefaultGrouping.value).toBe(true);
});
