import '@stamhoofd/scss/base/responsive-helpers.scss';
import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/inputs.scss';
import '@stamhoofd/scss/layout/st-view.scss';
import PromiseView from '#containers/PromiseView.vue';
import { GroupUIFilterBuilder } from '#filters/GroupUIFilter.ts';
import { StringFilterBuilder } from '#filters/StringUIFilter.ts';
import type { UIFilterBuilders } from '#filters/UIFilter.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth';
import { Column } from '#tables/classes/Column';
import { InMemoryTableAction, type TableAction } from '#tables/classes/TableAction';
import ColumnSelectorContextMenu from '#tables/ColumnSelectorContextMenu.vue';
import ColumnSortingContextMenu from '#tables/ColumnSortingContextMenu.vue';
import { TableObjectFetcher } from '#tables/classes/TableObjectFetcher';
import { useTableSelection, VisibleRow } from '#tables/useTableSelection';
import { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import ModernTableView from '#tables/ModernTableView.vue';
import TableActionsContextMenu from '#tables/TableActionsContextMenu.vue';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { compileToInMemoryFilter, LimitedFilteredRequest, privateOrderWithTicketsFilterCompilers, SortItemDirection, type StamhoofdFilter, Version } from '@stamhoofd/structures';
import { flushPromises } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, reactive, shallowReactive } from 'vue';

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

async function useTable(hasSlot: boolean, { context = true, initialWidth = 1000, enabled = false, filterBuilders = null as UIFilterBuilders | null, routed = false, dynamicFields = false, items = [{ id: 'existing row' }], actions = [] as TableAction<Item>[] } = {}) {
    await page.viewport(initialWidth, 800);
    const width = useDeviceWidth();
    await expect.poll(() => width.value).toBe(initialWidth);
    const flags = reactive<string[]>(enabled ? ['table-list-view'] : []);
    const present = vi.fn();
    const row = vi.fn(({ row, columns }: { row: Item; columns: readonly Column<Item, any>[] }) => [h('span', columns.map(c => c.getFormattedValue(row)).join(', '))]);
    const open = vi.fn();
    const fetch = vi.fn(async (request: LimitedFilteredRequest) => ({
        results: request.sort[0]?.order === SortItemDirection.DESC ? [...items].reverse() : items,
    }));
    const tableObjectFetcher = reactive(new TableObjectFetcher<Item>({
        objectFetcher: { fetch, fetchCount: async () => items.length },
    })) as unknown as TableObjectFetcher<Item>;
    const column = new Column<Item, string>({ name: 'name', getValue: item => item.id });
    const extra = new Column<Item, string>({
        name: 'extra', enabled: false, getValue: item => item.status ?? 'extra ' + item.id,
        compare: (a, b) => a.localeCompare(b),
        group: {
            sortKey: 'groupIndex',
            getName: key => 'Group ' + key,
            getFilter: key => ({ status: key }),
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

    return { flags, table, column, extra, listFields, expectColumnBody, open, present, tableObjectFetcher, fetch };
}

function mountedPreferences() {
    expect(useTableViewPreferences).toHaveBeenCalledOnce();
    return vi.mocked(useTableViewPreferences).mock.results[0].value;
}

test.each([320, 390, 510, 2561])('aligns the full list and spaces the search actions at %i px', async (initialWidth) => {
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
    const content = row.querySelector('span')!.getBoundingClientRect();
    expect.soft(row.getBoundingClientRect().top - search.bottom).toBeGreaterThanOrEqual(10);
    expect.soft(content.right).toBeCloseTo(bounds.right);
    const main = bar.closest('main')!;
    expect.soft(main.scrollWidth).toBe(main.clientWidth);
    expect.soft(filter.left - search.right).toBeGreaterThanOrEqual(15);
    expect.soft(display.left - filter.right).toBeGreaterThanOrEqual(20);
    expect(display.right).toBeLessThanOrEqual(bounds.right + 1);
    expect(search.width).toBeGreaterThan(100);

    await page.getByRole('button', { name: 'Filter' }).click();
    // The filter sheet opens once its view loaded
    await expect.poll(() => present.mock.calls.length).toBe(1);
    expect(present.mock.calls[0][0].modalDisplayStyle).toBe(initialWidth < 800 ? 'bottom-sheet' : 'popup');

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

test.each([320, 1000])('only offers display settings beside search for an empty filter list at %i px', async (initialWidth) => {
    const { present } = await useTable(true, { enabled: true, initialWidth, filterBuilders: [] });
    const display = page.getByRole('button', { name: 'Weergave' });
    await expect.element(display).toBeVisible();
    expect(page.getByRole('button', { name: 'Filter' }).query()).toBeNull();
    const search = page.getByTestId('search-input').element();
    const width = search.getBoundingClientRect().width;
    await display.click();
    // The sheet opens once its view loaded
    await expect.poll(() => present.mock.calls.length).toBe(1);
    expect(present.mock.calls[0][0].modalDisplayStyle).toBe(initialWidth < 800 ? 'bottom-sheet' : 'popup');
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

test('groups by a hidden field and removes the group sort outside the active list', async () => {
    const { flags, tableObjectFetcher, column, extra } = await useTable(true, { enabled: true });
    const rowSort = [{ key: 'name', order: SortItemDirection.ASC }];
    const groupSort = [{ key: 'groupIndex', order: SortItemDirection.DESC }, ...rowSort];
    const preferences = mountedPreferences();
    preferences.setGrouping({ column: extra, direction: SortItemDirection.DESC });
    await expect.poll(() => tableObjectFetcher.sort).toEqual(groupSort);
    const header = page.getByRole('heading', { name: 'Group extra existing row' });
    await expect.element(header).toBeVisible();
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
    await expect.element(page.getByRole('heading', { name: 'Group New' })).toBeVisible();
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
    await expect.element(page.getByRole('heading', { name: 'Group extra A' })).toBeVisible();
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
    table.objectFetcher.fetchCount = async request => stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)).length;
    const firstPage = { isCurrent: async () => stored === items, results: items.slice(0, 100), next: new LimitedFilteredRequest({ limit: 100 }) };
    fetch.mockResolvedValueOnce(firstPage);
    fetch.mockImplementation(async request => ({
        results: stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)),
    }));
    mountedPreferences().setGrouping({ column: extra, direction: SortItemDirection.ASC });
    await expect.element(page.getByRole('heading', { name: 'Group Prepared' })).toBeVisible();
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
    more.click();
    const { selection } = present.mock.calls.at(-1)![0].components[0].properties;
    present.mockClear();
    const handler = vi.fn();
    await new InMemoryTableAction<Item>({ handler }).handle(selection);
    const excluded = new Set(items.slice(0, exclude === 'first page' ? 100 : Number(exclude)).map(item => item.id));
    expect(handler).toHaveBeenCalledExactlyOnceWith(stored.filter(row => !excluded.has(row.id)), true);
    await expect.element(page.getByRole('heading', { name: 'Group Created' })).toBeVisible();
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
    const completed = page.getByRole('heading', { name: 'Group Completed' });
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
    const headings = () => [...document.querySelectorAll('[data-testid=table-list] h2 .label')].map(label => label.textContent);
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
    const headings = () => [...document.querySelectorAll('[data-testid=table-list] h2')].map(header => [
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
    await expect.element(page.getByRole('heading', { name: 'Group Prepared' })).toBeVisible();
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
        expect([...document.querySelectorAll('[data-testid=table-list] h2 .label')].map(label => label.textContent)).toEqual(expected.map(order => 'Group ' + order.status));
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
    table.objectFetcher.fetchCount = async (request) => {
        if (delayExclusions && request.filter && typeof request.filter === 'object' && '$not' in request.filter) {
            checking();
            await delayed;
        }
        return matches(request.filter, request.search).length;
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
    await more.click();
    const menu = present.mock.calls.at(-1)![0].components[0].properties;
    await menu.actions.find((item: TableAction<Item>) => item.name === action.name).handle(menu.selection);
    expect(handler.mock.calls[0][0]).toEqual(items.slice(change === 'row checked again' ? 169 : 170));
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
    table.objectFetcher.fetchCount = async request => matches(request.filter, request.search).length;
    const pages = new Map<LimitedFilteredRequest, number>();
    fetch.mockImplementation(async (request) => {
        const results = matches(request.filter, request.search);
        const first = pages.get(request) ?? 0;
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
    await menu.actions.find((item: TableAction<Item>) => item.name === action.name).handle(menu.selection);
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
    await expect.element(page.getByRole('heading', { name: 'Group New' })).toBeVisible();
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
    await expect.poll(() => document.querySelector('[data-testid=table-list] h2 .count')?.textContent).toBe('2');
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
    await expect.element(page.getByRole('button', { name: 'Annuleren', exact: true })).toHaveClass('disabled');
    await action.handle(menuProps().selection);
    await cancel.handle(menuProps().selection);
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

test.each([false, true])('offers deselect all when filtering hides the only exclusion (columns: %s)', async (columns) => {
    const items = ['A', 'B', 'C'].map(id => ({ id }));
    const { extra, present, tableObjectFetcher: table, fetch } = await useTable(true, { enabled: true, items });
    table.objectFetcher.getBulkSort = sort => sort[0]?.key === 'groupIndex' ? sort : undefined;
    const preferences = mountedPreferences();
    preferences.setGrouping({ column: extra, direction: SortItemDirection.ASC });
    await expect.element(page.getByRole('heading', { name: 'Group extra C' })).toBeVisible();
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
    await expect.poll(() => document.querySelectorAll('[data-testid=table-list] h2').length).toBe(2);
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
