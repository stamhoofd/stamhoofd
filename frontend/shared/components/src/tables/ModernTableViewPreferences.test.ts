import '@stamhoofd/scss/base/reset.scss';
import '@stamhoofd/scss/base/responsive-helpers.scss';
import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/inputs.scss';
import '@stamhoofd/scss/layout/st-view.scss';
import 'virtual:vite-svg-2-webfont.css';
import PromiseView from '#containers/PromiseView.vue';
import { GroupUIFilterBuilder } from '#filters/GroupUIFilter.ts';
import { StringFilterBuilder } from '#filters/StringUIFilter.ts';
import type { UIFilterBuilders } from '#filters/UIFilter.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { Column } from '#tables/classes/Column';
import type { ListRow } from '#tables/classes/ListRow';
import { InMemoryTableAction, type TableAction } from '#tables/classes/TableAction';
import ColumnSelectorContextMenu from '#tables/ColumnSelectorContextMenu.vue';
import ColumnSortingContextMenu from '#tables/ColumnSortingContextMenu.vue';
import { TableObjectFetcher } from '#tables/classes/TableObjectFetcher';
import { useTableSelection, VisibleRow } from '#tables/useTableSelection';
import { type TableViewMode, useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import ModernTableView from '#tables/ModernTableView.vue';
import TableActionsContextMenu from '#tables/TableActionsContextMenu.vue';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { compileToInMemoryFilter, LimitedFilteredRequest, mergeFilters, privateOrderWithTicketsFilterCompilers, SortItemDirection, type StamhoofdFilter, Version } from '@stamhoofd/structures';
import { flushPromises } from '@vue/test-utils';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, reactive, ref, shallowReactive, toRaw } from 'vue';

vi.mock('#tables/hooks/useTableViewPreferences', { spy: true });
vi.mock('#tables/useTableSelection', { spy: true });

type Item = { id: string; status?: string; name?: string };
const id = 'view-preferences-integration';
const legacyKey = 'column-configuration-' + id;
const modeKey = 'table-view-mode-' + id;
const visibilityKey = 'table-list-columns-' + id;

afterEach(async () => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    await Promise.all([modeKey, visibilityKey, legacyKey].map(key => Storage.keyValue.removeItem(key)));
});

const itemListRow: ListRow<Item> = {
    getTitle: item => item.id,
    titleFields: ['name'],
    isDefaultField: column => column.enabled,
    getContent: () => ({}),
};

async function useTable(hasListRow: boolean, { context = true, initialWidth = 1000, enabled = false, filterBuilders = null as UIFilterBuilders | null, routed = false, dynamicFields = false, items = [{ id: 'existing row' }], actions = [] as TableAction<Item>[], listRow = hasListRow ? itemListRow : undefined, defaultView = undefined as TableViewMode | undefined } = {}) {
    await page.viewport(initialWidth, 800);
    const width = useDeviceWidth();
    await expect.poll(() => width.value).toBe(initialWidth);
    const flags = reactive<string[]>(enabled ? ['table-list-view'] : []);
    const present = vi.fn();
    const focused = ref(true);
    const open = vi.fn();
    function matching(filter: StamhoofdFilter | null) {
        const matches = compileToInMemoryFilter(filter, privateOrderWithTicketsFilterCompilers);
        return items.filter(item => matches(item));
    }
    const fetch = vi.fn(async (request: LimitedFilteredRequest) => {
        const results = matching(request.filter);
        return { results: request.sort[0]?.order === SortItemDirection.DESC ? results.reverse() : results };
    });
    const tableObjectFetcher = reactive(new TableObjectFetcher<Item>({
        objectFetcher: { fetch, fetchCount: async request => matching(request.filter).length },
    })) as unknown as TableObjectFetcher<Item>;
    const column = new Column<Item, string>({ name: 'name', getValue: item => item.id });
    const extra = new Column<Item, string>({
        name: 'extra', enabled: false, getValue: item => item.status ?? 'extra ' + item.id,
        compare: (a, b) => a.localeCompare(b),
        group: {
            sortKey: 'groupIndex',
            getName: key => 'Group ' + key,
            getFilter: (key): StamhoofdFilter => key.startsWith('extra ') ? { id: { $eq: key.slice('extra '.length) } } : { status: key },
        },
    });
    const listFields = shallowReactive([column, extra]);
    render(ModernTableView<Item>, {
        props: {
            title: 'Items',
            actions,
            ...(routed ? { route: { component: async () => defineComponent({ name: 'Detail' }), objectKey: 'item' } } : { onClick: open }),
            filterBuilders,
            allColumns: [column, extra],
            ...(dynamicFields ? { listFields } : {}),
            listRow,
            defaultView,
            columnConfigurationId: id,
            tableObjectFetcher,
        },
        global: {
            provide: {
                ...(context ? { $context: { platform: { config: { featureFlags: flags } }, organization: null } } : {}),
                navigation_currentComponent: new ComponentWithProperties(ModernTableView<Item>, {}),
                reactive_navigation_present: present,
                reactive_navigation_focused: focused,
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const table = () => document.querySelector<HTMLElement>('.table-with-columns')!;
    await expect.poll(() => document.querySelector('[data-testid=table-list]')?.textContent ?? table().querySelector('.table-row')?.textContent).toContain(items[0].id);

    const calls = fetch.mock.calls.length;
    function expectColumnBody(mobile: boolean) {
        expect(tableObjectFetcher.sort).toEqual([{ key: column.id, order: SortItemDirection.ASC }]);
        expect(tableObjectFetcher.searchQuery).toBe('');
        expect(tableObjectFetcher.baseFilter).toBeNull();
        expect(fetch).toHaveBeenCalledTimes(calls);
        expect(table().classList.contains('wrap')).toBe(mobile);
        expect(table().querySelector('.table-head .columns')?.textContent?.trim()).toBe('name');
        expect(table().querySelector('.table-row .columns')?.textContent?.trim()).toBe('existing row');
        document.querySelector<HTMLButtonElement>('[data-testid="more-button"]')!.click();
        const actions: TableAction<Item>[] = present.mock.calls.at(-1)![0].components[0].properties.actions;
        expect(actions.map(action => [action.priority, action.childMenu?.component])).toEqual([
            ...(initialWidth < 600 ? [[10, undefined]] : []),
            [9, undefined],
            [8, ColumnSelectorContextMenu],
            [7, ColumnSortingContextMenu],
        ]);
        present.mockClear();
        expect(document.querySelector('[data-testid="table-list"]')).toBeNull();
    }

    return { flags, table, column, extra, listFields, expectColumnBody, open, present, focused, tableObjectFetcher, fetch };
}

function mountedPreferences() {
    expect(useTableViewPreferences).toHaveBeenCalledOnce();
    return vi.mocked(useTableViewPreferences).mock.results[0].value;
}

test.each([[1000, false], [390, true]])('opens a table with columns as its default view at %i px with a list: %s', async (initialWidth, hasList) => {
    await useTable(true, { enabled: true, initialWidth, defaultView: 'columns' });
    expect(document.querySelector('[data-testid=table-list]') !== null).toBe(hasList);
    expect(page.getByRole('button', { name: 'Weergave' }).query()).not.toBeNull();
});

test.each([320, 390, 510, 800, 2561])('aligns the full list and spaces the search actions at %i px', async (initialWidth) => {
    const number = new StringFilterBuilder({ key: 'id', name: 'Nummer' });
    const filterBuilders = [new GroupUIFilterBuilder({ icon: 'category', builders: [number] })];
    const { present } = await useTable(true, { enabled: true, initialWidth, filterBuilders });
    const bar = document.querySelector<HTMLElement>('[data-testid=table] .input-with-buttons')!;
    const search = bar.querySelector('input')!.getBoundingClientRect();
    const buttons = [...bar.querySelectorAll('button')];
    const [filter, display] = buttons.map(button => button.getBoundingClientRect());
    for (const button of buttons) {
        expect.soft(button.querySelector('.st-icon')!.getBoundingClientRect().width).toBe(20);
        expect.soft(button.classList.contains('small')).toBe(false);
    }
    const row = document.querySelector<HTMLElement>('[data-testid=table-list] [data-testid=table-row]')!;
    const bounds = bar.getBoundingClientRect();
    const content = row.querySelector('.st-table-row-title')!.getBoundingClientRect();
    expect.soft(row.getBoundingClientRect().top - search.bottom).toBeGreaterThanOrEqual(10);
    expect.soft(content.right).toBeCloseTo(bounds.right);
    const main = bar.closest('main')!;
    expect.soft(main.scrollWidth).toBe(main.clientWidth);
    expect.soft(filter.left - search.right).toBeCloseTo(10);
    expect.soft(display.left - filter.right).toBeCloseTo(10);
    const middle = filter.top + filter.height / 2;
    const buttonsAt = (x: number) => document.elementsFromPoint(x, middle).filter(element => element instanceof HTMLButtonElement);
    expect.soft(buttonsAt(filter.right + 4)).toEqual([buttons[0]]);
    expect.soft(buttonsAt(display.left - 4)).toEqual([buttons[1]]);
    expect(display.right).toBeLessThanOrEqual(bounds.right + 1);
    expect(search.width).toBeGreaterThan(100);

    await page.getByRole('button', { name: 'Filter' }).click();
    // The filter sheet opens once its view loaded
    await expect.poll(() => present.mock.calls.length).toBe(1);
    expect(present.mock.calls[0][0].modalDisplayStyle).toBe(initialWidth <= 800 ? 'bottom-sheet' : 'popup');

    if (initialWidth < 600) {
        expect.soft(content.left).toBeCloseTo(search.left);
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    }
    const checkbox = page.getByTestId('table-row').getByRole('checkbox');
    await expect.element(checkbox).toBeVisible();
    expect(checkbox.element().getBoundingClientRect().left).toBeCloseTo(search.left);
    const indicator = row.querySelector('[data-testid=checkbox] input + div > div:first-child')!;
    expect(indicator.getBoundingClientRect().left).toBeCloseTo(search.left);
});

test.each([320, 800, 801])('only offers display settings beside search for an empty filter list at %i px', async (initialWidth) => {
    const { present } = await useTable(true, { enabled: true, initialWidth, filterBuilders: [] });
    const display = page.getByRole('button', { name: 'Weergave' });
    await expect.element(display).toBeVisible();
    expect(page.getByRole('button', { name: 'Filter' }).query()).toBeNull();
    const search = page.getByTestId('search-input').element();
    const width = search.getBoundingClientRect().width;
    await display.click();
    // The sheet opens once its view loaded
    await expect.poll(() => present.mock.calls.length).toBe(1);
    expect(present.mock.calls[0][0].modalDisplayStyle).toBe(initialWidth <= 800 ? 'bottom-sheet' : 'popup');
    expect(search.getBoundingClientRect().width).toBe(width);
});

test.each([390, 1000])('only offers the column chooser in column mode at %i px', async (initialWidth) => {
    const { present, flags, expectColumnBody } = await useTable(true, { enabled: true, initialWidth });
    await page.getByTestId('more-button').click();
    const actions: TableAction<Item>[] = present.mock.calls.at(-1)![0].components[0].properties.actions;
    expect(actions.some(action => action.childMenu?.component === ColumnSelectorContextMenu)).toBe(false);
    expect(actions.some(action => action.childMenu?.component === ColumnSortingContextMenu)).toBe(true);
    flags.pop();
    await flushPromises();
    expectColumnBody(initialWidth < 600);
});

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
    expect(document.querySelector('[data-testid=table-list]')?.textContent).toContain('existing row');
    preferences.setMode('columns');
    await expect.poll(() => table().querySelector('.table-row .columns')?.textContent?.trim()).toBe('extra existing row');
});

test.each([true, false])('uses the list only for opted-in tables (slot %s)', async (slot) => {
    await Storage.keyValue.setItem(visibilityKey, JSON.stringify(['extra']));
    const { flags, column, extra, expectColumnBody } = await useTable(slot);
    const preferences = mountedPreferences();
    expect(preferences.mode.value).toBeNull();
    expectColumnBody(false);
    flags.push('table-list-view');
    await flushPromises();
    expect(preferences.mode.value).toBe(slot ? 'list' : 'columns');
    expect(preferences.listColumns.value).toEqual([extra]);
    expect(column.enabled).toBe(true);
    expect(extra.enabled).toBe(false);
    expect(!!document.querySelector('[data-testid=table-list]')).toBe(slot);
    preferences.setMode('columns');
    await page.viewport(390, 800);
    await expect.poll(() => preferences.mode.value).toBe('list');
    expect(!!document.querySelector('[data-testid=table-list]')).toBe(slot);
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
});

test('shows the thumbnail of a list row while its field is chosen', async () => {
    const { extra } = await useTable(false, {
        enabled: true,
        listRow: {
            getTitle: item => item.id,
            thumbnail: { field: 'extra', get: () => ({ icon: 'card', label: 'Kaart' }) },
            isDefaultField: column => column.id === 'extra',
            getContent: () => ({}),
        },
    });
    const { mode, listColumns, setListColumns } = mountedPreferences();
    expect(mode.value).toBe('list');
    expect(listColumns.value).toEqual([extra]);
    const row = page.getByTestId('table-row');
    await expect.element(row.getByRole('img', { name: 'Kaart' })).toBeVisible();
    await expect.element(row).toHaveTextContent(/^existing row$/);
    setListColumns([]);
    await expect.element(row.getByRole('img', { name: 'Kaart' })).not.toBeInTheDocument();
});

test('keeps standalone tables usable without a session provider', async () => {
    const { expectColumnBody } = await useTable(false, { context: false });
    expectColumnBody(false);
    expect(useTableViewPreferences).not.toHaveBeenCalled();
});

test('starts on mobile with list preferences and the existing unselected table', async () => {
    await Storage.keyValue.setItem(modeKey, JSON.stringify('columns'));
    const { flags, table, expectColumnBody } = await useTable(true, { initialWidth: 390, enabled: true });
    const preferences = mountedPreferences();
    await expect.poll(() => preferences.mode.value).toBe('list');
    expect(table().style.display).toBe('none');
    expect(document.querySelector('[data-testid=table-list] input')).toBeNull();
    flags.pop();
    await flushPromises();
    expect(preferences.mode.value).toBeNull();
    expectColumnBody(true);
    expect(await Storage.keyValue.getItem(modeKey)).toBe(JSON.stringify('columns'));
});

test('uses the table action and selection handlers in list mode', async () => {
    const { present, open, flags } = await useTable(true);
    flags.push('table-list-view');
    await flushPromises();
    const list = document.querySelector<HTMLElement>('[data-testid=table-list]')!;
    const action = list.querySelector('button')!;
    action.click();
    expect(open).toHaveBeenCalledExactlyOnceWith({ id: 'existing row' });
    const checkbox = list.querySelector('input')!;
    expect(checkbox.checked).toBe(false);
    checkbox.click();
    await flushPromises();
    expect(open).toHaveBeenCalledOnce();
    expect(checkbox.checked).toBe(true);
    action.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 123, clientY: 87 }));
    const menu = present.mock.calls.at(-1)![0].components[0].properties;
    expect([menu.x, menu.y]).toEqual([123, 87]);
    expect([...menu.selection.markedRows.keys()]).toEqual(['existing row']);
});

test('reloads a single list result after sorting', async () => {
    const { flags, tableObjectFetcher, fetch, column } = await useTable(true);
    flags.push('table-list-view');
    await expect.poll(() => document.querySelector('[data-testid=table-list]')?.textContent).toContain('existing row');
    fetch.mockClear();
    tableObjectFetcher.setSort([{ key: column.id, order: SortItemDirection.DESC }]);
    await expect.poll(() => fetch.mock.calls.length).toBeGreaterThan(0);
    await expect.poll(() => document.querySelector('[data-testid=table-list]')?.textContent).toContain('existing row');
});

test('only tracks nested order changes for column widths while columns are visible', async () => {
    const { tableObjectFetcher, table } = await useTable(true, { enabled: true });
    const readDetails = vi.fn(() => 'details');
    const order = {
        id: 'new order',
        get details() {
            return readDetails();
        },
    };
    tableObjectFetcher.objects = [order];
    await flushPromises();
    expect(document.querySelector('[data-testid=table-list]')?.textContent).toContain('new order');
    expect(readDetails).not.toHaveBeenCalled();

    mountedPreferences().setMode('columns');
    await expect.poll(() => table().querySelector('.table-row')?.textContent).toContain('new order');
    expect(readDetails).toHaveBeenCalled();
});

test.each([true, false])('leaves a field out of the rows while the heading of its group replaces it (%s)', async (replacesField) => {
    const { listFields } = await useTable(true, { enabled: true, dynamicFields: true });
    const status = new Column<Item, string>({
        id: 'status', name: 'status', getValue: () => 'Voltooid',
        compare: (a, b) => a.localeCompare(b),
        group: { replacesField, getName: key => key, getFilter: key => ({ status: key }) },
    });
    listFields.push(status);
    const preferences = mountedPreferences();
    const row = page.getByTestId('table-row');
    await expect.element(row).toHaveTextContent('Voltooid');
    preferences.setGrouping({ column: status, direction: SortItemDirection.ASC });
    await expect.element(page.getByTestId('table-list').getByRole('button', { name: 'Voltooid' })).toBeVisible();
    if (replacesField) {
        await expect.element(row).not.toHaveTextContent('Voltooid');
    } else {
        await expect.element(row).toHaveTextContent('Voltooid');
    }
    preferences.setGrouping(null);
    await expect.element(row).toHaveTextContent('Voltooid');
});

test('groups by a hidden field and removes the group sort outside the active list', async () => {
    const { flags, tableObjectFetcher, column, extra } = await useTable(true, { enabled: true });
    const rowSort = [{ key: 'name', order: SortItemDirection.ASC }];
    const groupSort = [{ key: 'groupIndex', order: SortItemDirection.DESC }, ...rowSort];
    const preferences = mountedPreferences();
    preferences.setGrouping({ column: extra, direction: SortItemDirection.DESC });
    await expect.poll(() => tableObjectFetcher.sort).toEqual(groupSort);
    const header = page.getByRole('button', { name: 'Group extra existing row' });
    await expect.element(header).toBeVisible();
    const search = page.getByTestId('search-input').element().getBoundingClientRect();
    expect(header.element().getBoundingClientRect().top - search.bottom).toBeGreaterThanOrEqual(10);
    expect(preferences.listColumns.value).toEqual([column]);
    preferences.setMode('columns');
    await expect.poll(() => tableObjectFetcher.sort).toEqual(rowSort);
    expect(header.query()).toBeNull();
    preferences.setMode('list');
    await expect.poll(() => tableObjectFetcher.sort).toEqual(groupSort);
    flags.pop();
    await expect.poll(() => tableObjectFetcher.sort).toEqual(rowSort);
    expect(header.query()).toBeNull();
    flags.push('table-list-view');
    await expect.element(header).toBeVisible();
    expect(tableObjectFetcher.sort).toEqual(groupSort);
});

test('keeps the Shift range when a different grouping field becomes available', async () => {
    const items = ['A', 'B', 'C'].map(id => ({ id, status: 'New' }));
    const { extra, listFields } = await useTable(true, { enabled: true, dynamicFields: true, items });
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    await expect.element(page.getByRole('button', { name: 'Group New' })).toBeVisible();
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid=table-list] [data-testid=table-row]')];
    rows()[0].querySelector('input')!.click();
    listFields.push(new Column<Item, string>({
        name: 'paymentMethod', enabled: false, getValue: () => 'cash',
        compare: (a, b) => a.localeCompare(b),
        group: { sortKey: 'paymentMethod', getName: key => key, getFilter: key => ({ paymentMethod: key }) },
    }));
    await flushPromises();
    rows()[2].querySelector('button')!.dispatchEvent(new MouseEvent('click', { shiftKey: true }));
    await expect.poll(() => rows().filter(row => row.querySelector('input')?.checked).map(row => row.textContent)).toEqual(['A', 'B', 'C']);
});

test.each([false, true])('keeps earlier exclusions after reversing ungrouped rows during a Shift range (columns: %s)', async (columns) => {
    if (columns) {
        await Storage.keyValue.setItem(modeKey, JSON.stringify('columns'));
    }
    const items = ['A', 'B', 'C', 'D', 'E'].map(id => ({ id }));
    const handler = vi.fn();
    const action = new InMemoryTableAction<Item>({ name: 'Wijzigen', needsSelection: true, handler });
    const { tableObjectFetcher: table, column, present } = await useTable(true, { enabled: true, items, actions: [action] });
    const more = page.getByTestId('more-button');
    await more.click();
    const all = present.mock.calls.at(-1)![0].components[0].properties;
    await all.actions.find((item: TableAction<Item>) => item.name === $t('%eH')).handle(all.selection);
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid=table-row]')].filter(row => row.checkVisibility());
    const selected = () => rows().filter(row => row.querySelector('input')?.checked).map(row => row.textContent?.trim());
    const shiftClick = (index: number) => {
        rows()[index].querySelector(columns ? '.columns' : 'button')!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    };
    await expect.poll(selected).toEqual(['A', 'B', 'C', 'D', 'E']);
    rows()[3].querySelector('input')!.click();
    rows()[0].querySelector('input')!.click();
    shiftClick(1);
    await expect.poll(selected).toEqual(['C', 'E']);
    const sorting = all.actions.find((item: TableAction<Item>) => item.name === $t('%129')).childMenu.properties;
    sorting.setSort(column, SortItemDirection.DESC);
    await expect.poll(() => table.objects.map(item => item.id)).toEqual(['E', 'D', 'C', 'B', 'A']);
    await expect.poll(selected).toEqual(['E', 'C']);
    shiftClick(0);
    await expect.poll(selected).toEqual(['C']);
    await more.click();
    const menu = present.mock.calls.at(-1)![0].components[0].properties;
    await action.handle(menu.selection);
    expect(handler.mock.calls[0][0]).toEqual([items[2]]);
});

test('starts a new Shift range after reversing groups and keeps the selected IDs', async () => {
    const items = ['A', 'B', 'C', 'D', 'E'].map(id => ({ id }));
    const { extra } = await useTable(true, { enabled: true, items });
    const preferences = mountedPreferences();
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid=table-list] [data-testid=table-row]')];
    const selected = () => rows().filter(row => row.querySelector('input')?.checked).map(row => row.textContent);
    function shiftClick(index: number) {
        rows()[index].querySelector('button')!.dispatchEvent(new MouseEvent('click', { shiftKey: true }));
    }

    preferences.setGrouping({ column: extra, direction: SortItemDirection.ASC });
    await expect.element(page.getByRole('button', { name: 'Group extra A' })).toBeVisible();
    rows()[0].querySelector('input')!.click();
    shiftClick(1);
    await expect.poll(selected).toEqual(['A', 'B']);

    preferences.setGrouping({ column: extra, direction: SortItemDirection.DESC });
    await expect.poll(() => rows()[0]?.textContent).toBe('E');
    await expect.poll(selected).toEqual(['B', 'A']);
    shiftClick(2);
    await expect.poll(selected).toEqual(['C', 'B', 'A']);
});

test.each([false, true, 'first page'])('refreshes the first page when an export discovers an earlier group (exclusion: %s)', async (exclude) => {
    vi.stubGlobal('PromiseComponent', PromiseView);
    const items = Array.from({ length: 121 }, (_, i) => ({ id: String(i), status: 'Prepared' }));
    const { extra, present, tableObjectFetcher: table, fetch } = await useTable(true, { enabled: true, routed: true, items });
    table.objectFetcher.getBulkSort = sort => sort[0]?.key === 'groupIndex' ? sort : undefined;
    let stored = items;
    table.objectFetcher.fetchCount = async (request, options) => {
        const matches = stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers));
        for (const row of matches) {
            options?.onMatch?.(row.id);
        }
        return matches.length;
    };
    const firstPage = { isCurrent: async () => stored === items, results: items.slice(0, 100), next: new LimitedFilteredRequest({ limit: 100 }) };
    fetch.mockResolvedValueOnce(firstPage);
    fetch.mockImplementation(async request => ({
        results: stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)),
    }));
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    await expect.element(page.getByRole('button', { name: /Group Prepared/ })).toHaveAttribute('aria-expanded', 'true');
    expect(table.objects).toHaveLength(100);
    expect(table.totalFilteredCount).toBe(121);
    const more = document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!;
    if (exclude) {
        more.click();
        const all = present.mock.calls.at(-1)![0].components[0].properties;
        await all.actions.find((action: TableAction<Item>) => action.name === $t('%eH')).handle(all.selection);
        const first = document.querySelector<HTMLInputElement>('[data-testid=table-row] input')!;
        await expect.poll(() => first.checked).toBe(true);
        if (exclude === 'first page') {
            const state = vi.mocked(useTableSelection).mock.results.at(-1)!.value;
            for (const [index, item] of table.objects.entries()) {
                const row = new VisibleRow<Item>();
                row.currentIndex = index;
                row.value = item;
                state.toggleRow(row, false);
            }
            await expect.poll(() => state.getExpectedSelectionLength()).toBe(21);
        } else {
            first.click();
            await expect.poll(() => first.checked).toBe(false);
        }
    }
    stored = [{ id: 'early', status: 'Created' }, ...items];
    present.mockClear();
    more.click();
    await expect.poll(() => present.mock.calls.length).toBe(1);
    const { selection } = present.mock.calls[0][0].components[0].properties;
    present.mockClear();
    const handler = vi.fn();
    await new InMemoryTableAction<Item>({ handler }).handle(selection);
    const excluded = new Set(items.slice(0, exclude === 'first page' ? 100 : Number(exclude)).map(item => item.id));
    expect(handler).toHaveBeenCalledExactlyOnceWith(stored.filter(row => !excluded.has(row.id)), true);
    await expect.element(page.getByRole('button', { name: /Group Created/ })).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => table.totalFilteredCount).toBe(122);
    await expectDetailNavigation(present, stored);
});

test.each([false, true])('removes a group scanned in another tab during export (explicit selection: %s)', async (explicit) => {
    const items = [{ id: 'A', status: 'New' }, { id: 'B', status: 'Completed' }];
    const { extra, present, tableObjectFetcher: table } = await useTable(true, { enabled: true, items });
    table.objectFetcher.getBulkSort = sort => sort[0]?.key === 'groupIndex' ? sort : undefined;
    table.objectFetcher.getSortValue = (item, key) => key === 'groupIndex' ? item.status : item.id;
    table.objectFetcher.requiredFilter = { ticketScanStatus: { $in: ['none'] } };
    let scanned = false;
    table.objectFetcher.fetchCount = async () => scanned ? 1 : 2;
    table.objectFetcher.fetch = async (request, options) => {
        if (!options?.bulk) {
            const version = scanned;
            return { results: scanned ? [items[0]] : items, isCurrent: async () => version === scanned };
        }
        if (!request.pageFilter) {
            return { results: [items[0]], next: new LimitedFilteredRequest({ limit: 1, pageFilter: { id: 'A' } }) };
        }
        scanned = true;
        return { results: [{ ...items[1], name: 'Scanned' }] };
    };
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    const completed = page.getByRole('button', { name: 'Group Completed' });
    await expect.element(completed).toBeVisible();
    if (explicit) {
        const rows = document.querySelectorAll<HTMLInputElement>('[data-testid=table-row] input');
        rows[0].click();
        rows[1].click();
    }
    document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!.click();
    const { selection } = present.mock.calls.at(-1)![0].components[0].properties;
    const handler = vi.fn();
    await new InMemoryTableAction<Item>({ handler }).handle(selection);
    expect(handler.mock.calls[0][0].map((item: Item) => item.id)).toEqual(['A', 'B']);
    await expect.element(completed).not.toBeInTheDocument();
    await expect.poll(() => table.objects.map(item => item.id)).toEqual(['A']);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
});

test('keeps headings unique while a grouped export waits for its second page', async () => {
    const items = ['A', 'B', 'C', 'D'].map(id => ({ id, status: id === 'D' ? 'Completed' : 'New' }));
    const { extra, present, tableObjectFetcher: table } = await useTable(true, { enabled: true, items });
    table.objectFetcher.getBulkSort = sort => sort[0]?.key === 'groupIndex' ? sort : undefined;
    table.objectFetcher.getSortValue = (item, key) => key === 'groupIndex' ? item.status : item.id;
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    const headings = () => [...document.querySelectorAll('[data-testid=table-list] button[aria-expanded] .label')].map(label => label.textContent);
    const expected = ['Group New', 'Group Completed'];
    await expect.poll(headings).toEqual(expected);

    const [a, b, c, d] = items;
    const updated = [a, c, { ...b, status: 'Completed' }, d];
    let release!: () => void;
    const waiting = new Promise<void>(resolve => release = resolve);
    const secondPage = vi.fn();
    table.objectFetcher.fetch = async (request, options) => {
        if (!options?.bulk) {
            return { results: updated };
        }
        if (!request.pageFilter) {
            return { results: updated.slice(0, 3), next: new LimitedFilteredRequest({ limit: 3, pageFilter: { id: 'B' } }) };
        }
        secondPage();
        await waiting;
        return { results: [d] };
    };
    document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!.click();
    const { selection } = present.mock.calls.at(-1)![0].components[0].properties;
    const handler = vi.fn();
    const action = new InMemoryTableAction<Item>({ handler }).handle(selection);
    try {
        await expect.poll(() => secondPage.mock.calls.length).toBe(1);
        await flushPromises();
        await expect.poll(headings).toEqual(expected);
        expect(handler).not.toHaveBeenCalled();
    } finally {
        release();
        await action;
    }
    expect(handler).toHaveBeenCalledExactlyOnceWith(updated, true);
});

test.each(['group', 'row', 'unchanged', 'added'])('keeps grouped headings and navigation in sync after export (%s sort key)', async (change) => {
    vi.stubGlobal('PromiseComponent', PromiseView);
    const items = ['A', 'B', 'C', 'D'].map(id => ({ id, name: id, status: id === 'D' ? 'Completed' : 'New' }));
    const { extra, present, tableObjectFetcher: table, fetch } = await useTable(true, { enabled: true, routed: true, items });
    table.objectFetcher.getBulkSort = sort => sort[0]?.key === 'groupIndex' ? sort : undefined;
    table.objectFetcher.getSortValue = (item, key) => key === 'groupIndex' ? item.status : item.name;
    let stored = items;
    fetch.mockImplementation(async () => ({ results: stored.map(item => ({ ...item })) }));
    table.objectFetcher.fetchCount = async request => stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)).length;
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    const headings = () => [...document.querySelectorAll('[data-testid=table-list] button[aria-expanded]')].map(header => [
        header.querySelector('.label')?.textContent,
        header.querySelector('.count')?.textContent,
    ]);
    await expect.poll(headings).toEqual([['Group New', '3'], ['Group Completed', '1']]);

    const [a, b, c, d] = items;
    if (change === 'added') {
        stored = [...items, { id: 'E', name: 'E', status: 'Shipped' }];
    } else if (change === 'group') {
        stored = [a, c, { ...b, status: 'Completed' }, d];
    } else if (change === 'row') {
        stored = [a, c, { ...b, name: 'Z' }, d];
    }
    fetch.mockClear();
    document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!.click();
    const { selection } = present.mock.calls.at(-1)![0].components[0].properties;
    present.mockClear();
    const handler = vi.fn();
    await new InMemoryTableAction<Item>({ handler }).handle(selection);
    expect(handler).toHaveBeenCalledWith(stored, true);
    const expected = change === 'group'
        ? [['Group New', '2'], ['Group Completed', '2']]
        : [['Group New', '3'], ['Group Completed', '1']];
    if (change === 'added') {
        expected.push(['Group Shipped', '1']);
    }
    await expect.poll(headings).toEqual(expected);
    await expect.poll(() => table.totalFilteredCount).toBe(stored.length);
    await expect.poll(() => table.objects).toEqual(stored);
    expect(fetch).toHaveBeenCalledTimes(change === 'unchanged' ? 1 : 2);
    await expectDetailNavigation(present, stored);
});

test.each([
    { change: 'deleted', columns: false },
    { change: 'filtered out', columns: false },
    { change: 'unchanged', columns: false },
    { change: 'deleted', columns: true },
    { change: 'moved', columns: true },
])('refreshes grouped rows and navigation when a requested order is $change (columns: $columns)', async ({ change, columns }) => {
    vi.stubGlobal('PromiseComponent', PromiseView);
    const items = [{ id: 'A', status: 'Created', name: 'A' }, { id: 'B', status: 'Prepared', name: 'B' }, { id: 'C', status: 'Completed', name: 'C' }];
    const { extra, present, tableObjectFetcher: table, fetch } = await useTable(true, { enabled: true, routed: true, items });
    table.objectFetcher.getBulkSort = sort => sort[0]?.key === 'groupIndex' ? sort : undefined;
    table.objectFetcher.getSortValue = (item, key) => key === 'groupIndex' ? item.status : item.name;
    table.objectFetcher.requiredFilter = { $not: { status: 'Canceled' } };
    let stored = items;
    fetch.mockImplementation(async (request) => {
        const matches = compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers);
        return { results: stored.filter(order => matches(order)).map(order => ({ ...order })) };
    });
    table.objectFetcher.fetchCount = async request => stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)).length;
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid=table-row]')].filter(row => row.checkVisibility());
    await expect.element(page.getByRole('button', { name: /Group Prepared/ })).toBeVisible();
    const [a, b, c] = items;
    if (change === 'filtered out') {
        stored = [a, { ...b, status: 'Canceled' }, c];
    } else {
        rows()[1].querySelector('input')!.click();
        if (columns) {
            mountedPreferences().setMode('columns');
            await expect.poll(() => document.querySelector('.table-row input:checked')?.closest('.table-row')?.textContent?.trim()).toBe('B');
        }
        if (change === 'deleted') {
            stored = [a, c];
        } else if (change === 'moved') {
            stored = [a, c, { ...b, name: 'Z' }];
        }
    }

    fetch.mockClear();
    document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!.click();
    const { selection } = present.mock.calls.at(-1)![0].components[0].properties;
    present.mockClear();
    const handler = vi.fn();
    await new InMemoryTableAction<Item>({ handler }).handle(selection);
    if (change === 'deleted') {
        expect(handler).not.toHaveBeenCalled();
    } else {
        expect(handler).toHaveBeenCalledExactlyOnceWith(change === 'filtered out' ? [a, c] : stored.filter(item => item.id === b.id), true);
    }
    const expected = stored.filter(order => order.status !== 'Canceled');
    await expect.poll(() => rows().map(row => row.textContent?.trim())).toEqual(expected.map(order => order.id));
    if (!columns) {
        expect([...document.querySelectorAll('[data-testid=table-list] button[aria-expanded] .label')].map(label => label.textContent)).toEqual(expected.map(order => 'Group ' + order.status));
    }
    expect(fetch).toHaveBeenCalledTimes(change === 'unchanged' ? 1 : 2);
    await expectDetailNavigation(present, expected);
});

test.each(['count confirmed', 'row checked again'])('checks newly loaded column rows once delayed exclusions no longer block the selection (%s)', async (change) => {
    await Storage.keyValue.setItem(modeKey, JSON.stringify('columns'));
    const items = Array.from({ length: 239 }, (_, i) => ({ id: String(i), name: i === 0 || i >= 120 ? 'Kamp' : 'Weekend' }));
    const handler = vi.fn();
    const action = new InMemoryTableAction<Item>({ name: 'Wijzigen', needsSelection: true, handler });
    const { tableObjectFetcher: table, present, fetch } = await useTable(true, { enabled: true, items, actions: [action] });
    table.objectFetcher.preserveExplicitSelection = 'local';
    const rows = page.getByTestId('table-row');
    const viewport = document.querySelector<HTMLElement>('[data-testid=table] main')!;
    viewport.style.height = '500px';
    const more = page.getByTestId('more-button');
    await more.click();
    const all = present.mock.calls.at(-1)![0].components[0].properties;
    await all.actions.find((item: TableAction<Item>) => item.name === $t('%eH')).handle(all.selection);
    const cell = (id: string) => rows.getByText(id, { exact: true });
    const checked = (id: string) => cell(id).element().closest('.table-row')!.querySelector('input')!.checked;
    await expect.poll(() => checked('1')).toBe(true);
    cell('1').element().dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    viewport.scrollTop = viewport.scrollHeight * 165 / items.length;
    await expect.element(cell('169')).toBeVisible();
    cell('169').element().dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    viewport.scrollTop = 0;

    const matches = (filter: StamhoofdFilter | null, search: string | null) => items.filter(compileToInMemoryFilter(filter, privateOrderWithTicketsFilterCompilers))
        .filter(row => !search || row.name.includes(search));
    let release!: () => void;
    const delayed = new Promise<void>(resolve => release = resolve);
    const checking = vi.fn();
    let delayExclusions = false;
    table.objectFetcher.fetchCount = async (request, options) => {
        if (delayExclusions && request.filter && typeof request.filter === 'object' && '$not' in request.filter) {
            checking();
            await delayed;
        }
        const results = matches(request.filter, request.search);
        for (const row of results) {
            options?.onMatch?.(row.id);
        }
        return results.length;
    };
    fetch.mockImplementation(async (request) => {
        const results = matches(request.filter, request.search);
        const first = request.pageFilter ? results.findIndex(row => row.id === (request.pageFilter as { id: string }).id) + 1 : 0;
        const end = first + request.limit;
        const next = end < results.length ? new LimitedFilteredRequest({ ...request, pageFilter: { id: results[end - 1].id } }) : undefined;
        return { results: results.slice(first, end), next };
    });
    await page.getByRole('searchbox').fill('Kamp');
    await expect.poll(() => table.totalFilteredCount).toBe(120);
    await expect.element(cell('0')).toBeVisible();
    expect(table.objects.length).toBeLessThan(120);
    delayExclusions = true;
    cell('0').element().dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await expect.poll(() => checking.mock.calls.length).toBe(1);
    if (change === 'row checked again') {
        // Rows 120 to 169 are excluded, so they are at positions 1 to 50 of this search.
        viewport.scrollTop = viewport.scrollHeight * 47 / 120;
        await expect.element(cell('170')).toBeVisible();
        expect(checked('170')).toBe(false);
        cell('169').element().dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
        expect(checking).toHaveBeenCalledOnce();
        await expect.poll(() => checked('169')).toBe(true);
        await expect.poll(() => checked('170')).toBe(true);
        expect(checked('168')).toBe(false);
        release();
    } else {
        viewport.scrollTop = viewport.scrollHeight;
        await expect.element(cell('238')).toBeVisible();
        expect(checked('238')).toBe(false);
        release();
        await expect.poll(() => checked('238')).toBe(true);
    }
    present.mockClear();
    await more.click();
    await expect.poll(() => present.mock.calls.length).toBe(1);
    const menu = present.mock.calls[0][0].components[0].properties;
    await menu.actions.find((item: TableAction<Item>) => item.name === action.name).handle(menu.selection);
    expect(handler.mock.calls[0][0]).toEqual(items.slice(change === 'row checked again' ? 169 : 170));
});

test.each([false, true])('uses the marked rows in memory unless the list keeps explicit selections (grouped: %s)', async (grouped) => {
    const items = [{ id: 'A', status: 'New' }, { id: 'B', status: 'Completed' }];
    const { extra, present, fetch, tableObjectFetcher: table } = await useTable(true, { enabled: true, items });
    const required = { status: { $in: ['New', 'Completed'] } };
    table.objectFetcher.requiredFilter = required;
    if (grouped) {
        mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
        await expect.element(page.getByRole('button', { name: 'Group New' })).toBeVisible();
    }
    document.querySelector<HTMLInputElement>('[data-testid=table-row] input')!.click();
    document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!.click();
    const { selection } = present.mock.calls.at(-1)![0].components[0].properties;
    fetch.mockClear();
    const handler = vi.fn();
    await new InMemoryTableAction<Item>({ handler }).handle(selection);
    expect(fetch).not.toHaveBeenCalled();
    expect(handler).toHaveBeenCalledExactlyOnceWith([items[0]], false);
    // An export sends the sort of the group, which can require the filter of the table
    const marked = { id: { $in: ['A'] } };
    expect(selection.filter.filter).toEqual(grouped ? mergeFilters([marked, required]) : marked);
});

test('keeps excluded rows out of a selection while the grouped list still loads', async () => {
    const items = [{ id: 'A', status: 'New' }, { id: 'B', status: 'Completed' }];
    const { extra, present, fetch, tableObjectFetcher: table } = await useTable(true, { enabled: true, items });
    const more = document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!;
    more.click();
    const all = present.mock.calls.at(-1)![0].components[0].properties;
    await all.actions.find((action: TableAction<Item>) => action.name === $t('%eH')).handle(all.selection);
    const first = document.querySelector<HTMLInputElement>('[data-testid=table-row] input')!;
    await expect.poll(() => first.checked).toBe(true);
    first.click();

    fetch.mockImplementation(() => new Promise(() => {}));
    table.objectFetcher.fetchCount = () => new Promise(() => {});
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    await expect.poll(() => table.totalFilteredCount).toBeNull();
    more.click();
    const { selection } = present.mock.calls.at(-1)![0].components[0].properties;
    expect(selection.filter.filter).toEqual({ $not: { id: { $in: ['A'] } } });
});

test('applies the menu action only to 120 search matches of 500 explicit column selections without grouping', async () => {
    await Storage.keyValue.setItem(modeKey, JSON.stringify('columns'));
    const items = Array.from({ length: 501 }, (_, i) => ({ id: String(i), name: i >= 300 && i < 420 ? 'Kamp' : 'Weekend' }));
    const handler = vi.fn();
    const action = new InMemoryTableAction<Item>({ name: 'Wijzigen', needsSelection: true, handler });
    const { tableObjectFetcher: table, present, fetch } = await useTable(true, { enabled: true, items, actions: [action] });
    expect(mountedPreferences().mode.value).toBe('columns');
    expect(document.querySelector('[data-testid=table-list]')).toBeNull();
    table.objectFetcher.preserveExplicitSelection = 'local';
    const rows = page.getByTestId('table-row');
    const viewport = document.querySelector<HTMLElement>('[data-testid=table] main')!;
    viewport.style.height = '500px';
    rows.getByText('0', { exact: true }).element().dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    viewport.scrollTop = viewport.scrollHeight;
    const last = rows.getByText('499', { exact: true });
    await expect.element(last).toBeVisible();
    last.element().dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    viewport.scrollTop = 0;
    const matches = (filter: StamhoofdFilter | null, search: string | null) => items.filter(compileToInMemoryFilter(filter, privateOrderWithTicketsFilterCompilers))
        .filter(row => !search || row.name.includes(search));
    table.objectFetcher.fetchCount = async (request, options) => {
        const results = matches(request.filter, request.search);
        for (const row of results) {
            options?.onMatch?.(row.id);
        }
        return results.length;
    };
    const pages = new Map<LimitedFilteredRequest, number>();
    fetch.mockImplementation(async (request) => {
        const results = matches(request.filter, request.search);
        const first = pages.get(toRaw(request)) ?? 0;
        const end = first + Math.min(request.limit, 50);
        const next = end < results.length ? new LimitedFilteredRequest({ ...request, pageFilter: { id: results[end - 1].id } }) : undefined;
        if (next) {
            pages.set(next, end);
        }
        return { results: results.slice(first, end), next };
    });
    await page.getByRole('searchbox').fill('Kamp');
    await expect.poll(() => table.totalFilteredCount).toBe(120);
    await expect.element(rows.getByText('300', { exact: true })).toBeVisible();
    expect(table.objects.length).toBeLessThan(120);
    await page.getByTestId('more-button').click();
    await expect.poll(() => present.mock.calls.length).toBe(1);
    const menu = present.mock.calls.at(-1)![0].components[0].properties;
    expect(menu.selection.filter.search).toBe('Kamp');
    fetch.mockClear();
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    onTestFinished(() => {
        confirm.mockRestore();
    });
    await menu.actions.find((item: TableAction<Item>) => item.name === action.name).handle(menu.selection);
    expect(confirm.mock.calls[0][0].confirmText).toBe($t('%aPp', { count: '120' }));
    expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(fetch.mock.calls.every(([request]) => request.search === 'Kamp')).toBe(true);
    expect(handler).toHaveBeenCalledOnce();
    expect(handler.mock.calls[0][0]).toEqual(items.slice(300, 420));
});

async function selectAllGroupedOrders(count: number, actions: TableAction<Item>[]) {
    const items = Array.from({ length: count }, (_, i) => ({ id: String(i), status: 'New' }));
    const { extra, present, tableObjectFetcher: table, fetch } = await useTable(true, { enabled: true, items, actions });
    table.objectFetcher.getBulkSort = sort => sort[0]?.key === 'groupIndex' ? sort : undefined;
    const stored = [...items];
    table.objectFetcher.requiredFilter = { $not: { status: 'Canceled' } };
    table.objectFetcher.fetchCount = async request => stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)).length;
    fetch.mockImplementation(async request => ({
        results: stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)).map(item => ({ ...item })),
    }));
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    await expect.element(page.getByRole('button', { name: 'Group New' })).toBeVisible();
    const more = document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!;
    const menuProps = () => present.mock.calls.at(-1)![0].components[0].properties;
    more.click();
    const all = menuProps();
    await all.actions.find((action: TableAction<Item>) => action.name === $t('%eH')).handle(all.selection);
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid=table-row]')].filter(row => row.checkVisibility());
    await expect.poll(() => rows().filter(row => row.querySelector('input')?.checked).length).toBe(count);
    const renderMenu = () => render(TableActionsContextMenu, {
        props: menuProps(),
        global: {
            config: { globalProperties: { $t, STAMHOOFD } as any },
            provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
        },
    });
    return { table, stored, more, rows, menuProps, renderMenu };
}

test.each([
    { layout: 'columns', change: 'deleted' },
    { layout: 'columns', change: 'filtered' },
    { layout: 'list', change: 'deleted' },
    { layout: 'list', change: 'filtered' },
])('rechecks the last inverse selection in $layout when the order is $change', async ({ layout, change }) => {
    const handler = vi.fn();
    const edit = new InMemoryTableAction<Item>({ name: 'Bewerken', singleSelection: true, allowAutoSelectAll: false, handler });
    const { table, stored, more, rows, menuProps } = await selectAllGroupedOrders(11, [edit]);
    for (const row of rows().slice(0, 10)) {
        row.querySelector('input')!.click();
    }
    if (layout === 'columns') {
        mountedPreferences().setMode('columns');
        await expect.poll(() => document.querySelectorAll('.table-row input:checked').length).toBe(1);
    } else {
        mountedPreferences().setGrouping(null);
        await expect.poll(() => table.sort[0]?.key).toBe('name');
    }
    await expect.poll(() => rows().filter(row => row.querySelector('input')?.checked).length).toBe(1);
    more.click();
    const { singleSelection } = menuProps();
    expect([...singleSelection.markedRows.keys()]).toEqual(['10']);
    if (change === 'deleted') {
        stored.pop();
    } else {
        stored[10] = { ...stored[10], status: 'Canceled' };
    }
    await edit.handle(singleSelection);
    expect(handler).not.toHaveBeenCalled();
    await expect.poll(() => rows().length).toBe(10);
});

test('exports filtered orders after unchecking every grouped order individually', async () => {
    const exported = vi.fn();
    const actions = [
        new InMemoryTableAction<Item>({ name: 'Excel', handler: exported }),
        new InMemoryTableAction<Item>({ name: 'Annuleren', allowAutoSelectAll: false, destructive: true, handler: vi.fn() }),
    ];
    const { stored, more, rows, renderMenu } = await selectAllGroupedOrders(2, actions);
    await expect.poll(() => document.querySelector('[data-testid=table-list] button[aria-expanded] .count')?.textContent).toBe('2');
    for (const row of rows()) {
        row.querySelector('input')!.click();
    }
    stored.push({ id: 'hidden', status: 'Canceled' });
    more.click();
    const menu = renderMenu();
    await expect.element(page.getByRole('button', { name: 'Annuleren', exact: true })).toHaveClass('disabled');
    await page.getByRole('button', { name: 'Excel', exact: true }).click();
    await expect.poll(() => exported.mock.calls).toEqual([[stored.slice(0, 2), true]]);
    await menu.unmount();
});

test.each(['explicit', 'inverse'])('never expands a hidden %s selection to all matching orders', async (kind) => {
    const handler = vi.fn();
    const action = new InMemoryTableAction<Item>({ name: 'Excel', handler });
    const cancel = new InMemoryTableAction<Item>({ name: 'Annuleren', allowAutoSelectAll: false, destructive: true, handler });
    const { table, more, rows, menuProps, renderMenu } = await selectAllGroupedOrders(2, [action, cancel]);
    if (kind === 'explicit') {
        more.click();
        const { actions, selection } = menuProps();
        await actions.find((a: TableAction<Item>) => a.name === $t('%126')).handle(selection);
        rows()[1].querySelector('input')!.click();
    } else {
        rows()[0].querySelector('input')!.click();
    }
    await expect.poll(() => rows().map(row => row.querySelector('input')?.checked)).toEqual([false, true]);
    table.objectFetcher.requiredFilter = { id: '0' };
    table.reset(true, true);
    await expect.poll(() => table.objects.map(row => row.id)).toEqual(['0']);
    more.click();
    const menu = renderMenu();
    const item = page.getByRole('button', { name: 'Annuleren', exact: true });
    if (kind === 'explicit') {
        // The action explains that no checked order matches
        await expect.element(item).not.toHaveClass('disabled');
    } else {
        await expect.element(item).toHaveClass('disabled');
    }
    const show = vi.spyOn(CenteredMessage.prototype, 'show').mockReturnThis();
    onTestFinished(() => {
        show.mockRestore();
    });
    await action.handle(menuProps().selection);
    await cancel.handle(menuProps().selection);
    expect(show).toHaveBeenCalledTimes(kind === 'explicit' ? 2 : 0);
    expect(handler).not.toHaveBeenCalled();
    await menu.unmount();
});

test('blocks status changes for an empty grouped selection when another order arrives', async () => {
    const cancel = new InMemoryTableAction<Item>({
        name: 'Annuleren', allowAutoSelectAll: false, destructive: true,
        handler: (orders) => {
            for (const order of orders) {
                order.status = 'Canceled';
            }
        },
    });
    const add = vi.fn();
    const actions = [cancel, new InMemoryTableAction<Item>({ name: 'Toevoegen', needsSelection: false, handler: add })];
    const { stored, more, rows, menuProps, renderMenu } = await selectAllGroupedOrders(2, actions);
    for (const row of rows()) {
        row.querySelector('input')!.click();
    }
    await expect.poll(() => document.querySelectorAll('[data-testid=table-row] input:checked').length).toBe(0);
    more.click();
    const menu = renderMenu();
    const added = { id: 'C', status: 'New' };
    stored.push(added);
    await cancel.handle(menuProps().selection);
    expect(added.status).toBe('New');
    await expect.element(page.getByRole('button', { name: 'Annuleren', exact: true })).toHaveClass('disabled');
    await page.getByRole('button', { name: 'Toevoegen', exact: true }).click();
    await expect.poll(() => add.mock.calls.length).toBe(1);
    await menu.unmount();
});

test.each([
    { entry: 'general', layout: 'grouped' },
    { entry: 'general', layout: 'ungrouped' },
    { entry: 'general', layout: 'columns' },
    { entry: 'row', layout: 'grouped' },
    { entry: 'row', layout: 'ungrouped' },
    { entry: 'row', layout: 'columns' },
])('offers single-order actions in the $entry menu only for the last selected grouped order ($layout)', async ({ entry, layout }) => {
    const names = ['Open', 'Bewerken', 'Kopieer'];
    const handled = vi.fn();
    const actions = names.map(name => new InMemoryTableAction<Item>({
        name, singleSelection: true, allowAutoSelectAll: false,
        handler: orders => handled(name, orders.map(order => order.id)),
    }));
    const { table, more, rows, menuProps, renderMenu } = await selectAllGroupedOrders(11, actions);
    for (const row of rows().slice(0, 10)) {
        row.querySelector('input')!.click();
    }
    if (layout === 'columns') {
        mountedPreferences().setMode('columns');
        await expect.poll(() => document.querySelectorAll('.table-row input:checked').length).toBe(1);
    } else if (layout === 'ungrouped') {
        mountedPreferences().setGrouping(null);
        await expect.poll(() => table.sort[0]?.key).toBe('name');
    }

    for (const remaining of [1, 2]) {
        await expect.poll(() => rows().filter(row => row.querySelector('input')?.checked).length).toBe(remaining);
        if (entry === 'general') {
            more.click();
        } else {
            rows()[10].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        }
        const props = menuProps();
        expect(props.selection.markedRowsAreSelected).toBe(false);
        expect(props.selection.markedRows.size).toBe(11 - remaining);
        const menu = renderMenu();
        const titles = [...document.querySelectorAll<HTMLElement>('[data-testid=context-menu-item-title]')];
        expect(titles.map(title => title.textContent).filter(name => names.includes(name!))).toEqual(remaining === 1 ? names : []);
        if (remaining === 1) {
            await page.getByRole('button', { name: 'Open', exact: true }).click();
            await expect.poll(() => handled.mock.calls).toEqual([['Open', ['10']]]);
        }
        await menu.unmount();
        if (remaining === 1) {
            rows()[0].querySelector('input')!.click();
        }
    }
});

async function useSearchWithCollapsedSelection(query: string, inverse: boolean, delayedTotal?: Promise<void>, delayedPage?: Promise<void>, isCurrent?: () => Promise<boolean>) {
    const items = ['Order A', 'Order B1', 'Order B2'].map(id => ({ id }));
    const handler = vi.fn();
    const exportOrders = new InMemoryTableAction<Item>({ name: 'Excel', icon: 'download', handler });
    const mail = new InMemoryTableAction<Item>({ name: 'Mail', icon: 'email', childActions: [exportOrders], handler: vi.fn() });
    const { extra, present, focused, open, tableObjectFetcher: table, fetch } = await useTable(true, { enabled: true, items, actions: [exportOrders, mail] });
    table.objectFetcher.getBulkSort = sort => sort[0]?.key === 'groupIndex' ? sort : undefined;
    const matches = (filter: StamhoofdFilter | null, search: string | null) => items.filter(compileToInMemoryFilter(filter, privateOrderWithTicketsFilterCompilers))
        .filter(item => !search || item.id.includes(search));
    fetch.mockImplementation(async request => ({ results: matches(request.filter, request.search), isCurrent }));
    let finish!: () => void;
    const delayed = new Promise<void>(resolve => finish = resolve);
    const check = vi.fn(() => delayed);
    table.objectFetcher.fetchCount = async (request, options) => {
        const filter = request.filter;
        const excluded = filter && typeof filter === 'object' && '$not' in filter ? filter.$not : filter;
        const usesSelection = excluded && typeof excluded === 'object' && 'id' in excluded && JSON.stringify(excluded.id).includes('$in');
        // The export also counts these IDs for progress, without the table's abort signal.
        if (options?.signal && request.search && usesSelection) {
            await check();
        } else if (request.search && !filter && delayedTotal) {
            await delayedTotal;
        }
        const results = matches(filter, request.search);
        for (const row of results) {
            options?.onMatch?.(row.id);
        }
        return results.length;
    };
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    const group = page.getByRole('button', { name: 'Group extra Order B1' });
    await expect.element(group).toBeVisible();
    const more = document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!;
    const menuProps = () => present.mock.calls.at(-1)![0].components[0].properties;
    const boxes = document.querySelectorAll<HTMLInputElement>('[data-testid=table-row] input');
    if (inverse) {
        more.click();
        const { actions, selection } = menuProps();
        await actions.find((a: TableAction<Item>) => a.name === $t('%eH')).handle(selection);
        present.mockClear();
    } else {
        boxes[1].click();
    }
    boxes[0].click();
    await group.click();
    await expect.poll(() => table.objects.map(row => row.id)).toEqual(['Order A', 'Order B2']);
    const search = page.getByRole('searchbox');
    if (delayedPage) {
        fetch.mockImplementationOnce(async (request) => {
            await delayedPage;
            return { results: matches(request.filter, request.search), isCurrent: async () => true };
        });
    }
    await search.fill(query);
    if (!delayedTotal && !delayedPage) {
        await expect.poll(() => check.mock.calls.length).toBe(1);
    }
    if (delayedTotal) {
        await expect.poll(() => table.fetchingFilteredCount).toBe(true);
    } else {
        await expect.poll(() => table.totalFilteredCount).toBe(items.filter(item => item.id.includes(query)).length);
    }
    return { items, handler, present, more, menuProps, search, finish, check, focused, open, table, fetch, exportOrders };
}

test('refreshes the table and uses the current hidden rows for a toolbar action on a changed page', async () => {
    let current = true;
    const { items, handler, present, finish, table } = await useSearchWithCollapsedSelection('B1', true, undefined, undefined, async () => current);
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    await expect.poll(() => document.querySelector('[data-testid=table-list] button[aria-expanded=false] .count')?.textContent).toBe('1');
    const changed = vi.spyOn(table, 'reset');
    current = false;
    finish();
    await flushPromises();
    const button = document.querySelector<HTMLButtonElement>('nav button.download')!;
    expect(button.disabled).toBe(false);
    button.click();
    await expect.poll(() => handler.mock.calls).toEqual([[[items[1]], true]]);
    expect(changed).toHaveBeenCalled();
    expect(present).not.toHaveBeenCalled();
});

test('rechecks hidden matches when the exclusion count finishes before the first page', async () => {
    let release!: () => void;
    const delayedPage = new Promise<void>(resolve => release = resolve);
    onTestFinished(() => release());
    const { table, finish, more, menuProps, present } = await useSearchWithCollapsedSelection('B1', true, undefined, delayedPage);
    finish();
    await flushPromises();
    expect(table.fetchingData).toBe(true);
    expect(table.firstPageVersionCheck).toBeUndefined();
    release();
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.firstPageVersionCheck).toBeDefined();
    expect(table.objects).toEqual([]);
    more.click();
    await expect.poll(() => present.mock.calls.length).toBe(1);
    const names = menuProps().actions.map((action: TableAction<Item>) => action.name);
    expect(names).toContain($t('%126'));
    expect(names).not.toContain($t('%eH'));
});

test.each(['opening another order', 'losing focus'])('discards the delayed menu for a collapsed order after %s', async (change) => {
    const { items, present, more, finish, focused, open, fetch, table } = await useSearchWithCollapsedSelection('Order', true);
    finish();
    await expect.poll(() => table.objects.map(row => row.id)).toEqual(['Order A', 'Order B2']);
    document.querySelectorAll<HTMLInputElement>('[data-testid=table-row] input')[1].click();
    await flushPromises();
    let release!: () => void;
    const lookup = new Promise<void>(resolve => release = resolve);
    fetch.mockClear().mockImplementationOnce(async () => {
        await lookup;
        return { results: [items[1]] };
    });
    more.click();
    await expect.poll(() => fetch.mock.calls.length).toBe(1);
    expect(present).not.toHaveBeenCalled();
    if (change === 'opening another order') {
        document.querySelector<HTMLButtonElement>('[data-testid=table-row] button')!.click();
        expect(open).toHaveBeenCalledExactlyOnceWith(items[0]);
    } else {
        focused.value = false;
        focused.value = true;
    }
    release();
    await flushPromises();
    expect(present).not.toHaveBeenCalled();
});

test('opens one menu for a double click while the hidden orders are read', async () => {
    const { present, more, finish, menuProps } = await useSearchWithCollapsedSelection('Order', true);
    more.click();
    more.click();
    document.querySelectorAll<HTMLElement>('[data-testid=table-row]')[1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await flushPromises();
    expect(present).not.toHaveBeenCalled();
    finish();
    await expect.poll(() => present.mock.calls.length).toBe(1);
    await flushPromises();
    expect(present).toHaveBeenCalledOnce();
    expect([...menuProps().selection.markedRows.keys()]).toEqual(['Order A']);
});

test('keeps the highlight of a second right-click while the first menu is still reading', async () => {
    const { present, finish } = await useSearchWithCollapsedSelection('Order', true);
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid=table-row]')];
    const rightClick = (row: HTMLElement) => row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    // The second row is selected, the first one was excluded.
    rightClick(rows()[1]);
    rightClick(rows()[0]);
    await expect.poll(() => present.mock.calls.length).toBe(1);
    finish();
    await flushPromises();
    const selection = vi.mocked(useTableSelection).mock.results.at(-1)!.value;
    const row = new VisibleRow<Item>();
    row.value = { id: 'Order A' };
    expect(selection.isRowFocused(row)).toBe(true);
    expect(present).toHaveBeenCalledOnce();
});

test('runs an action without a selection while the hidden orders are read', async () => {
    const { finish, exportOrders, handler, more, present } = await useSearchWithCollapsedSelection('Order', true);
    exportOrders.needsSelection = false;
    more.click();
    document.querySelector<HTMLButtonElement>('nav button.download')!.click();
    await flushPromises();
    await expect.poll(() => handler.mock.calls.length).toBe(1);
    finish();
    await new Promise(resolve => setTimeout(resolve, 100));
    // The button replaced the menu that was still opening.
    expect(present).not.toHaveBeenCalled();
});

test.each(['total', 'exclusions'])('waits for both counts before exporting a collapsed order (%s first)', async (first) => {
    let finishTotal!: () => void;
    const total = new Promise<void>(resolve => finishTotal = resolve);
    const { items, handler, finish, table, check } = await useSearchWithCollapsedSelection('B1', true, total);
    if (first === 'total') {
        finishTotal();
        await expect.poll(() => table.totalFilteredCount).toBe(1);
    } else {
        finish();
        await flushPromises();
        expect(table.totalFilteredCount).toBeNull();
    }
    document.querySelector<HTMLButtonElement>('nav button.download')!.click();
    await flushPromises();
    if (first === 'total') {
        expect(handler).not.toHaveBeenCalled();
    }
    finish();
    finishTotal();
    await expect.poll(() => handler.mock.calls).toEqual([[[items[1]], true]]);
    expect(check).toHaveBeenCalledTimes(2);
});

test.each(['download', 'email', 'changed search'])('waits for collapsed choices before running a toolbar action (%s)', async (entry) => {
    const { items, handler, present, menuProps, search, finish, check } = await useSearchWithCollapsedSelection('Order', false);
    document.querySelector<HTMLButtonElement>(entry === 'email' ? 'nav button.email' : 'nav button.download')!.click();
    await flushPromises();
    expect(handler).not.toHaveBeenCalled();
    expect(present).not.toHaveBeenCalled();
    if (entry === 'changed search') {
        await search.fill('B2');
    }
    finish();
    await flushPromises();
    if (entry === 'changed search') {
        expect(handler).not.toHaveBeenCalled();
        return;
    }
    if (entry === 'email') {
        await expect.poll(() => present.mock.calls.length).toBe(1);
        const { actions, selection } = menuProps();
        await actions[0].handle(selection);
    }
    await expect.poll(() => handler.mock.calls).toEqual([[items.slice(0, 2), true]]);
    // Once for the checkboxes and once when the action starts.
    expect(check).toHaveBeenCalledTimes(2);
});

test.each(['B1', 'B', 'changed search'])('builds the menu after checking collapsed exclusions (%s)', async (query) => {
    const { items, handler, present, more, menuProps, search, finish } = await useSearchWithCollapsedSelection(query === 'changed search' ? 'B1' : query, true);
    more.click();
    await flushPromises();
    expect(present).not.toHaveBeenCalled();
    if (query === 'changed search') {
        await search.fill('A');
    }
    finish();
    await flushPromises();
    if (query === 'changed search') {
        expect(present).not.toHaveBeenCalled();
        return;
    }
    await expect.poll(() => present.mock.calls.length).toBe(1);
    const { actions, selection } = menuProps();
    expect(selection.markedRowsAreSelected).toBe(false);
    expect([...selection.markedRows.keys()]).toEqual(['Order A']);
    const names = actions.map((action: TableAction<Item>) => action.name);
    expect(names).toContain($t('%126'));
    expect(names).not.toContain($t('%eH'));
    await actions.find((action: TableAction<Item>) => action.name === 'Excel').handle(selection);
    expect(handler).toHaveBeenCalledExactlyOnceWith(items.filter(item => item.id.includes(query)), true);
});

test.each([false, true])('offers deselect all when filtering hides the only exclusion (columns: %s)', async (columns) => {
    const items = ['A', 'B', 'C'].map(id => ({ id }));
    const { extra, present, tableObjectFetcher: table, fetch } = await useTable(true, { enabled: true, items });
    table.objectFetcher.getBulkSort = sort => sort[0]?.key === 'groupIndex' ? sort : undefined;
    const preferences = mountedPreferences();
    preferences.setGrouping({ column: extra, direction: SortItemDirection.ASC });
    await expect.element(page.getByRole('button', { name: /Group extra C/ })).toBeVisible();
    async function toggleAll(name: string) {
        document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!.click();
        const { actions, selection } = present.mock.calls.at(-1)![0].components[0].properties;
        const toggle = actions.find((action: TableAction<Item>) => action.name === name);
        expect(toggle).toBeDefined();
        await toggle.handle(selection);
    }
    await toggleAll($t('%eH'));
    document.querySelectorAll<HTMLInputElement>('[data-testid=table-row] input')[2].click();
    const checked = () => document.querySelectorAll('[data-testid=table-row] input:checked').length;
    await expect.poll(checked).toBe(2);
    table.objectFetcher.requiredFilter = { id: { $in: ['A', 'B'] } };
    fetch.mockResolvedValue({ results: items.slice(0, 2) });
    table.objectFetcher.fetchCount = async () => 2;
    table.reset(true, true);
    await expect.poll(() => table.objects.map(item => item.id)).toEqual(['A', 'B']);
    await expect.poll(checked).toBe(2);
    if (columns) {
        preferences.setMode('columns');
        await expect.poll(() => document.querySelectorAll('.table-row input:checked').length).toBe(2);
    }
    await toggleAll($t('%126'));
    await expect.poll(checked).toBe(0);
});

test.each(['overlapping', 'short'])('restores grouped navigation after a sync produces a %s page', async (scenario) => {
    vi.stubGlobal('PromiseComponent', PromiseView);
    const items = ['A', 'B', 'C', 'D'].map(id => ({ id }));
    const { extra, present, tableObjectFetcher: table } = await useTable(true, { enabled: true, routed: true, items });
    table.limit = 2;
    table.minimumLimit = 2;
    table.fetchMargin = 4;
    const [a, b, c, d] = items;
    const overlap = scenario === 'overlapping';
    const expected = overlap ? [b, c, d, a] : [c, a, b, d];
    const pages = [[a, b], overlap ? [d, a] : [d], expected.slice(0, 2), expected.slice(2)];
    table.objectFetcher.fetch = async () => {
        const results = pages.shift()!;
        return { results, next: pages.length % 2 ? new LimitedFilteredRequest({ limit: 2 }) : undefined };
    };
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    await expect.poll(() => table.objects.map(item => item.id)).toEqual(expected.map(item => item.id));
    await expectDetailNavigation(present, expected);
});

async function expectDetailNavigation(present: ReturnType<typeof vi.fn>, expected: Item[]) {
    document.querySelector<HTMLElement>('[data-testid=table-list] [data-testid=table-row] button, .table-row')!.click();
    await expect.poll(() => present.mock.calls.length).toBe(1);
    const root = present.mock.calls[0][0].components[0].properties.root;
    const { properties } = await root.properties.promise();
    expect(properties.item).toEqual(expected[0]);
    for (const [index, item] of expected.entries()) {
        expect(properties.getPrevious(item)).toEqual(expected[index - 1] ?? null);
        expect(properties.getNext(item)).toEqual(expected[index + 1] ?? null);
    }
}

test('navigates through grouped orders in both directions without opening headings', async () => {
    vi.stubGlobal('PromiseComponent', PromiseView);
    const items = [{ id: 'A' }, { id: 'B' }];
    const { extra, present } = await useTable(true, { enabled: true, routed: true, items });
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.DESC });
    await expect.poll(() => document.querySelectorAll('[data-testid=table-list] button[aria-expanded]').length).toBe(2);
    document.querySelector<HTMLButtonElement>('[data-testid=table-list] [data-testid=table-row] button')!.click();
    await expect.poll(() => present.mock.calls.length).toBe(1);
    const root = present.mock.calls[0][0].components[0].properties.root;
    const { properties } = await root.properties.promise();
    expect(properties.item).toEqual(items[1]);
    expect(properties.getPrevious(properties.item)).toBeNull();
    const next = properties.getNext(properties.item);
    expect(next).toEqual(items[0]);
    expect(properties.getPrevious(next)).toEqual(items[1]);
    expect(properties.getNext(next)).toBeNull();
});

test('keeps the heading at row 10,000 in place and only loads the rows of an opened group', async () => {
    const items = [{ id: '00000' }];
    const { extra, tableObjectFetcher: table } = await useTable(true, { enabled: true, items });
    const list = document.querySelector<HTMLElement>('[data-testid=table-list]')!;
    const viewport = list.parentElement!;
    viewport.style.height = '500px';
    const prefix = 10000;
    const tail = 20;
    for (let i = 1; i < prefix + tail; i++) {
        items.push({ id: String(i).padStart(5, '0') });
    }

    let ready = Promise.resolve();
    const pages: { after?: string; results: Item[] }[] = [];
    // Like the orders fetcher, associate the stored sort key with the exact request.
    const cursors = new WeakMap<LimitedFilteredRequest, string>();
    table.objectFetcher.fetch = async (request) => {
        const after = cursors.get(toRaw(request));
        const matches = compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers);
        const results = items.filter(item => (!after || item.id > after) && matches(item)).slice(0, request.limit);
        pages.push({ after, results });
        await ready;
        if (results.length < request.limit) {
            return { results };
        }
        const last = results.at(-1)!.id;
        const next = new LimitedFilteredRequest({ limit: request.limit, pageFilter: { id: { $gt: last } } });
        cursors.set(next, last);
        return { results, next };
    };
    table.limit = 497; // The group starts inside a page.
    table.fetchMargin = items.length;
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    table.reset(true, true);
    await expect.poll(() => table.objects.length, { timeout: 10000 }).toBe(items.length);
    table.fetchMargin = 0;
    expect(pages.length).toBeGreaterThan(20);
    const first = table.objects[0];
    const heading = () => list.querySelector('[title="Group extra 10000"]')?.closest('button');
    const top = () => (heading()?.getBoundingClientRect().top ?? NaN) - viewport.getBoundingClientRect().top;
    const estimatedGroupHeight = 34 + 100;
    viewport.scrollTop = list.getBoundingClientRect().bottom - viewport.getBoundingClientRect().top - tail * estimatedGroupHeight - 90;
    await expect.poll(top).toBeGreaterThan(0);
    const afterPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await afterPaint();
    const originalTop = top();
    table.limit = 5;
    table.minimumLimit = 5;
    table.fetchMargin = tail;

    pages.length = 0;
    heading()!.click();
    await afterPaint();
    expect(top()).toBe(originalTop);
    expect(heading()?.getAttribute('aria-expanded')).toBe('false');
    expect(table.objects.slice(prefix)).toEqual(items.slice(prefix + 1));
    expect(pages).toEqual([]);

    let release!: () => void;
    ready = new Promise<void>((resolve) => {
        release = resolve;
    });
    heading()!.click();
    await expect.poll(() => pages.length).toBe(1);
    await afterPaint();
    expect(top()).toBe(originalTop);
    expect(heading()?.getAttribute('aria-expanded')).toBe('true');
    expect(table.objects.slice(prefix)).toEqual(items.slice(prefix + 1));
    release();
    await expect.poll(() => table.objects.slice(prefix)).toEqual(items.slice(prefix));
    expect(table.objects[0]).toBe(first);
    expect(pages.flatMap(p => p.results)).toEqual([items[prefix]]);
    await afterPaint();
    expect(top()).toBe(originalTop);
});

test('keeps collapsed groups ordered, including the last and only groups, across reloads and filters', async () => {
    const items = ['A', 'B', 'C'].map(id => ({ id }));
    const { extra, flags, tableObjectFetcher } = await useTable(true, { enabled: true, items });
    const preferences = mountedPreferences();
    preferences.setGrouping({ column: extra, direction: SortItemDirection.ASC });
    const header = (name: string) => page.getByRole('button', { name: 'Group extra ' + name });
    const order = () => [...document.querySelectorAll('[data-testid=table-list] .label')].map(element => element.textContent);
    const rows = () => tableObjectFetcher.objects.map(item => item.id);
    const asc = ['Group extra A', 'Group extra B', 'Group extra C'];
    await expect.poll(order).toEqual(asc);
    await header('C').click();
    await expect.poll(rows).toEqual(['A', 'B']);
    await expect.element(header('C')).toHaveAttribute('aria-expanded', 'false');
    await expect.element(header('C')).toHaveTextContent('1');
    await header('A').click();
    await expect.poll(rows).toEqual(['B']);
    await expect.poll(order).toEqual(asc);
    preferences.setGrouping({ column: extra, direction: SortItemDirection.DESC });
    await expect.poll(order).toEqual([...asc].reverse());
    await header('B').click();
    await expect.poll(() => tableObjectFetcher.visibleCount).toBe(0);
    expect(tableObjectFetcher.totalFilteredCount).toBe(3);
    await expect.poll(order).toEqual([...asc].reverse());

    tableObjectFetcher.objectFetcher.requiredFilter = { id: { $eq: 'B' } };
    tableObjectFetcher.reset(true, true);
    await expect.poll(order).toEqual(['Group extra B']);
    await expect.element(header('B')).toHaveTextContent('1');
    expect(tableObjectFetcher.totalFilteredCount).toBe(1);
    tableObjectFetcher.objectFetcher.requiredFilter = null;
    tableObjectFetcher.reset(true, true);
    await expect.element(header('B')).toHaveTextContent('1');
    await expect.poll(order).toEqual([...asc].reverse());
    await header('B').click();
    await expect.poll(rows).toEqual(['B']);
    flags.pop();
    await expect.poll(rows).toEqual(['A', 'B', 'C']);
    expect(header('B').query()).toBeNull();
    flags.push('table-list-view');
    await expect.poll(rows).toEqual(['B']);
    expect(tableObjectFetcher.filter).toBeNull();
});
