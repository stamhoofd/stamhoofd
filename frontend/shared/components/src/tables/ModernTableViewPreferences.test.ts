import { useDeviceWidth } from '#hooks/useDeviceWidth';
import { Column } from '#tables/classes/Column';
import type { TableAction } from '#tables/classes/TableAction';
import ColumnSelectorContextMenu from '#tables/ColumnSelectorContextMenu.vue';
import ColumnSortingContextMenu from '#tables/ColumnSortingContextMenu.vue';
import { TableObjectFetcher } from '#tables/classes/TableObjectFetcher';
import { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import ModernTableView from '#tables/ModernTableView.vue';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { Version } from '@stamhoofd/structures';
import { flushPromises } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';

vi.mock('#tables/hooks/useTableViewPreferences', { spy: true });

type Item = { id: string };
const id = 'view-preferences-integration';
const legacyKey = 'column-configuration-' + id;
const modeKey = 'table-view-mode-' + id;
const visibilityKey = 'table-list-columns-' + id;

afterEach(async () => {
    vi.clearAllMocks();
    await Promise.all([modeKey, visibilityKey, legacyKey].map(key => Storage.keyValue.removeItem(key)));
});

async function useTable(hasSlot: boolean, context = true) {
    await page.viewport(1000, 800);
    const width = useDeviceWidth();
    await expect.poll(() => width.value).toBe(1000);
    const flags = reactive<string[]>([]);
    const present = vi.fn();
    const row = vi.fn(() => []);
    const fetch = vi.fn(async () => ({ results: [{ id: 'existing row' }] }));
    const tableObjectFetcher = reactive(new TableObjectFetcher<Item>({
        objectFetcher: { fetch, fetchCount: async () => 1 },
    })) as unknown as TableObjectFetcher<Item>;
    const column = new Column<Item, string>({ name: 'name', getValue: item => item.id });
    const extra = new Column<Item, string>({ name: 'extra', enabled: false, getValue: item => 'extra ' + item.id });
    render(ModernTableView<Item>, {
        props: {
            title: 'Items',
            allColumns: [column, extra],
            columnConfigurationId: id,
            tableObjectFetcher,
        },
        slots: hasSlot ? { 'list-row': row } : {},
        global: {
            provide: {
                ...(context ? { $context: { platform: { config: { featureFlags: flags } }, organization: null } } : {}),
                navigation_currentComponent: new ComponentWithProperties(ModernTableView<Item>, {}),
                reactive_navigation_present: present,
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const table = () => document.querySelector<HTMLElement>('.table-with-columns')!;
    await expect.poll(() => table().querySelector('.table-row')?.textContent).toContain('existing row');

    function expectColumnBody(mobile: boolean) {
        expect(table().classList.contains('wrap')).toBe(mobile);
        expect(table().querySelector('.table-head .columns')?.textContent?.trim()).toBe('name');
        expect(table().querySelector('.table-row .columns')?.textContent?.trim()).toBe('existing row');
        document.querySelector<HTMLButtonElement>('[data-testid="more-button"]')!.click();
        const actions: TableAction<Item>[] = present.mock.calls.at(-1)![0].components[0].properties.actions;
        expect(actions.map(action => action.childMenu?.component)).toEqual(expect.arrayContaining([ColumnSelectorContextMenu, ColumnSortingContextMenu]));
        present.mockClear();
        expect(row).not.toHaveBeenCalled();
    }

    return { flags, fetch, table, column, extra, tableObjectFetcher, expectColumnBody };
}

function mountedPreferences() {
    expect(useTableViewPreferences).toHaveBeenCalledOnce();
    return vi.mocked(useTableViewPreferences).mock.results[0].value;
}

test('captures list defaults before restoring a different desktop selection', async () => {
    await Storage.keyValue.setItem(legacyKey, JSON.stringify({
        version: Version,
        data: { columns: [{ id: 'extra', width: 230 }] },
    }));
    const { flags, table, column } = await useTable(true);
    await expect.poll(() => table().querySelector('.table-head .columns')?.textContent?.trim()).toBe('extra');
    expect(column.enabled).toBe(false);
    flags.push('table-list-view');
    await flushPromises();
    const preferences = mountedPreferences();
    expect(preferences.mode.value).toBe('list');
    expect(preferences.listColumns.value).toEqual([column]);
    expect(table().querySelector('.table-row .columns')?.textContent?.trim()).toBe('extra existing row');
});

test.each([true, false])('connects preferences without changing the table body (slot %s)', async (slot) => {
    await Storage.keyValue.setItem(visibilityKey, JSON.stringify(['extra']));
    const { flags, fetch, column, extra, tableObjectFetcher, expectColumnBody } = await useTable(slot);
    const preferences = mountedPreferences();
    const calls = fetch.mock.calls.length;
    const sort = [...tableObjectFetcher.sort];
    expect(preferences.mode.value).toBeNull();
    expectColumnBody(false);
    flags.push('table-list-view');
    await flushPromises();
    expect(preferences.mode.value).toBe(slot ? 'list' : 'columns');
    expect(preferences.listColumns.value).toEqual([extra]);
    expect(column.enabled).toBe(true);
    expect(extra.enabled).toBe(false);
    expectColumnBody(false);
    preferences.setMode('columns');
    await page.viewport(390, 800);
    await expect.poll(() => preferences.mode.value).toBe('list');
    expectColumnBody(true);
    preferences.setMode('list');
    flags.pop();
    await flushPromises();
    expect(preferences.mode.value).toBeNull();
    expectColumnBody(true);
    await page.viewport(1000, 800);
    const width = useDeviceWidth();
    await expect.poll(() => width.value).toBe(1000);
    expectColumnBody(false);
    expect(await Storage.keyValue.getItem(modeKey)).toBe(slot ? JSON.stringify('columns') : null);
    expect(tableObjectFetcher.sort).toEqual(sort);
    expect(fetch).toHaveBeenCalledTimes(calls);
});

test('keeps standalone tables usable without a session provider', async () => {
    const { expectColumnBody } = await useTable(false, false);
    expectColumnBody(false);
    expect(useTableViewPreferences).not.toHaveBeenCalled();
});
