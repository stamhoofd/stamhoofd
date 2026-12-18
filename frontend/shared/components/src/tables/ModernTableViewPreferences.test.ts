import { useDeviceWidth } from '#hooks/useDeviceWidth';
import { Column } from '#tables/classes/Column';
import { TableObjectFetcher } from '#tables/classes/TableObjectFetcher';
import { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import ModernTableView from '#tables/ModernTableView.vue';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { flushPromises } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';

vi.mock('#tables/hooks/useTableViewPreferences', { spy: true });

type Item = { id: string };
const id = 'view-preferences-integration';
const modeKey = 'table-view-mode-' + id;
const visibilityKey = 'table-list-columns-' + id;

afterEach(async () => {
    vi.clearAllMocks();
    await Promise.all([modeKey, visibilityKey, 'column-configuration-' + id].map(key => Storage.keyValue.removeItem(key)));
});

async function useTable(hasSlot: boolean, context = true) {
    await page.viewport(1000, 800);
    const width = useDeviceWidth();
    await expect.poll(() => width.value).toBe(1000);
    const flags = reactive<string[]>([]);
    const row = vi.fn(() => []);
    const fetch = vi.fn(async () => ({ results: [{ id: 'existing row' }] }));
    const tableObjectFetcher = reactive(new TableObjectFetcher<Item>({
        objectFetcher: { fetch, fetchCount: async () => 1 },
    })) as unknown as TableObjectFetcher<Item>;
    const column = new Column<Item, string>({ name: 'name', getValue: item => item.id });
    const extra = new Column<Item, string>({ name: 'extra', enabled: false, getValue: item => item.id });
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
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: true },
        },
    });
    const table = document.querySelector<HTMLElement>('.table-with-columns')!;
    await expect.poll(() => table.querySelector('.table-row')?.textContent).toContain('existing row');
    return { flags, row, fetch, table, column, extra, tableObjectFetcher };
}

test.each([true, false])('connects preferences without changing the table body (slot %s)', async (slot) => {
    await Storage.keyValue.setItem(visibilityKey, JSON.stringify(['extra']));
    const { flags, row, fetch, table, column, extra, tableObjectFetcher } = await useTable(slot);
    expect(useTableViewPreferences).toHaveBeenCalledOnce();
    const preferences = vi.mocked(useTableViewPreferences).mock.results[0].value;
    const calls = fetch.mock.calls.length;
    const sort = [...tableObjectFetcher.sort];
    expect(preferences.mode.value).toBeNull();
    flags.push('table-list-view');
    await flushPromises();
    expect(preferences.mode.value).toBe(slot ? 'list' : 'columns');
    expect(preferences.listColumns.value).toEqual([extra]);
    expect(column.enabled).toBe(true);
    expect(extra.enabled).toBe(false);
    expect(table.classList.contains('wrap')).toBe(false);
    preferences.setMode('columns');
    await page.viewport(390, 800);
    await expect.poll(() => table.classList.contains('wrap')).toBe(true);
    expect(preferences.mode.value).toBe('list');
    preferences.setMode('list');
    flags.pop();
    await flushPromises();
    expect(preferences.mode.value).toBeNull();
    expect(table.classList.contains('wrap')).toBe(true);
    expect(await Storage.keyValue.getItem(modeKey)).toBe(slot ? JSON.stringify('columns') : null);
    expect(row).not.toHaveBeenCalled();
    expect(tableObjectFetcher.sort).toEqual(sort);
    expect(fetch).toHaveBeenCalledTimes(calls);
});

test('keeps standalone tables usable without a session provider', async () => {
    const { table } = await useTable(false, false);
    expect(table.classList.contains('wrap')).toBe(false);
    expect(useTableViewPreferences).not.toHaveBeenCalled();
});
