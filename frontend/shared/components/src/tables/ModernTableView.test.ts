import LongPressDirective from '#directives/LongPress.ts';
import PromiseView from '#containers/PromiseView.vue';
import { SimpleError } from '@stamhoofd/common-errors';
import { type CountFilteredRequest, isEmptyFilter, isEqualFilter, SortItemDirection, type StamhoofdFilter } from '@stamhoofd/structures';
import { AsyncTableAction, type TableAction, type TableActionSelection } from './classes/TableAction';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { GroupUIFilterBuilder } from '#filters/GroupUIFilter.ts';
import { StringFilterBuilder } from '#filters/StringUIFilter.ts';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { page } from 'vitest/browser';
import { defineComponent, nextTick, reactive } from 'vue';
import { Column } from './classes/Column';
import { TableObjectFetcher } from './classes/TableObjectFetcher';
import ColumnSelectorContextMenu from './ColumnSelectorContextMenu.vue';
import ModernTableView from './ModernTableView.vue';

type Item = { id: string; type?: string };

const defaultFilter = { type: { $eq: 'test' } };

afterEach(() => {
    vi.unstubAllGlobals();
});

async function useTestTable(width: number, items: Item[], { routed = false, ios = false, grouped = false, withPrefix = true, prefixIndex = 100, extraColumns = [] as Column<Item, string>[], actions = [] as TableAction<Item>[], columnConfigurationId = crypto.randomUUID(), first = items[0] as Item | null, filter = defaultFilter as StamhoofdFilter, matchesFilter = (item: Item) => (item.type ?? 'test') === defaultFilter.type.$eq } = {}) {
    await page.viewport(width, 800);
    const deviceWidth = useDeviceWidth();
    await expect.poll(() => deviceWidth.value).toBe(width);
    const typeFilter = new StringFilterBuilder({ key: 'type', name: 'Type' });
    const detail = defineComponent({ name: 'Detail' });
    const prefix = new Column<Item, string>({ name: 'Code', index: prefixIndex, getValue: item => item.id, getStyle: () => 'success' });
    const name = new Column<Item, string>({ name: 'Naam', getValue: item => 'Item ' + item.id });
    function matches({ search, filter: requestFilter }: Pick<CountFilteredRequest, 'search' | 'filter'>) {
        const filtered = isEqualFilter(requestFilter, filter);
        return items.filter(item => (!search || item.id === search) && (!filtered || matchesFilter(item)));
    }

    const tableObjectFetcher = reactive(new TableObjectFetcher<Item>({
        objectFetcher: {
            fetch: async (request) => {
                const results = matches(request);
                return { results: request.sort[0]?.order === SortItemDirection.DESC ? results.reverse() : results };
            },
            fetchCount: async request => matches(request).length,
        },
    })) as unknown as TableObjectFetcher<Item>;
    const present = vi.fn();
    const onClick = vi.fn();
    const result = render(ModernTableView<Item>, {
        props: {
            title: 'Items',
            actions,
            columnConfigurationId,
            allColumns: [name, prefix, ...extraColumns],
            prefixColumn: withPrefix ? prefix : null,
            tableObjectFetcher,
            filterBuilders: [grouped ? new GroupUIFilterBuilder({ icon: 'category', builders: [typeFilter] }) : typeFilter],
            defaultFilter: filter,
            ...(routed ? { route: { component: async () => detail, objectKey: 'item' } } : { onClick }),
        },
        global: {
            provide: {
                reactive_navigation_present: present,
                navigation_currentComponent: new ComponentWithProperties(ModernTableView<Item>, {}),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: ios } as any },
            directives: { 'tooltip': {}, 'long-press': LongPressDirective },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });

    const table = document.querySelector<HTMLElement>('.table-with-columns')!;
    if (first) {
        await expect.poll(() => table.querySelector('.table-row')?.textContent).toContain('Item ' + first.id);
    }
    function openActions(): { actions: TableAction<Item>[]; selection: TableActionSelection<Item> } {
        document.querySelector<HTMLButtonElement>('[data-testid="more-button"]')!.click();
        return present.mock.calls.at(-1)![0].components[0].properties;
    }

    function sortDescending() {
        const { actions } = openActions();
        const menu = actions.find(action => action.childMenu?.properties.setSort)?.childMenu;
        expect(menu).toBeDefined();
        menu!.properties.setSort(menu!.properties.sortBy, SortItemDirection.DESC);
    }

    return { table, tableObjectFetcher, onClick, present, result, openActions, sortDescending };
}

test.each([1200, 390])('keeps column layout and row actions at %ipx', async (width) => {
    const mobile = width < 600;
    const items = ['A', 'B', 'C'].map(id => ({ id }));
    const { table, tableObjectFetcher, onClick, present, openActions, sortDescending } = await useTestTable(width, items);

    async function toggleAll(actionName: string) {
        if (mobile) {
            const { actions, selection } = openActions();
            const action = actions.find(action => action.name === actionName);
            expect(action).toBeDefined();
            await action!.handle(selection);
        } else {
            table.querySelector<HTMLInputElement>('.table-head input')!.click();
        }
        await nextTick();
    }

    expect(tableObjectFetcher.baseFilter).toEqual({ type: { $eq: 'test' } });
    const visibleRows = () => Array.from(table.querySelectorAll<HTMLElement>('.table-row')).filter(row => row.checkVisibility());
    const rows = visibleRows();
    expect(table.classList.contains('wrap')).toBe(mobile);
    expect(rows[0].querySelectorAll('.columns > div')).toHaveLength(mobile ? 1 : 2);
    expect(rows[0].querySelector('.prefix-column') !== null).toBe(mobile);
    expect(rows).toHaveLength(items.length);
    const successBackground = 'rgb(214, 247, 226)';
    table.style.setProperty('--color-success-background', successBackground);
    for (const [index, row] of rows.entries()) {
        const tag = row.querySelector(mobile ? '.prefix-column' : '.columns > div:nth-child(2)');
        expect(tag?.getAttribute('data-style')).toBe('success');
        expect(tag?.textContent).toBe(items[index].id);
        expect(getComputedStyle(tag!.querySelector('span')!).backgroundColor).toBe(successBackground);
    }
    expect(rows[1].style.transform).toBe(mobile ? 'translateY(48px)' : 'translateY(50px)');
    rows[0].click();
    expect(onClick).toHaveBeenCalledWith(items[0]);

    if (mobile) {
        expect(rows[0].querySelector('input')).toBeNull();
        rows[0].dispatchEvent(new MouseEvent('contextmenu'));
        await nextTick();
        expect(present).not.toHaveBeenCalled();
        rows[1].click();
    } else {
        rows[0].dispatchEvent(new MouseEvent('click', { ctrlKey: true }));
        rows[1].dispatchEvent(new MouseEvent('click', { shiftKey: true }));
    }
    await nextTick();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(rows.filter(row => row.querySelector('input:checked'))).toHaveLength(2);
    rows[1].dispatchEvent(new MouseEvent('contextmenu'));
    const menu = present.mock.calls[0][0].components[0].properties;
    expect([...menu.selection.markedRows.keys()]).toEqual(['A', 'B']);
    menu.onDismiss();
    await toggleAll($t('%eH'));
    expect(rows.filter(row => row.querySelector('input:checked'))).toHaveLength(3);
    const excluded = rows[2].querySelector<HTMLInputElement>('input')!;
    excluded.click();
    await nextTick();
    rows[0].dispatchEvent(new MouseEvent('contextmenu'));
    const inverted = present.mock.calls.at(-1)![0].components[0].properties;
    expect(inverted.selection.markedRowsAreSelected).toBe(false);
    expect([...inverted.selection.markedRows.keys()]).toEqual(['C']);
    inverted.onDismiss();
    excluded.click();
    await nextTick();

    await toggleAll($t('%126'));
    expect(rows.filter(row => row.querySelector('input:checked'))).toHaveLength(0);
    if (mobile) {
        sortDescending();
    } else {
        table.querySelector('button')!.dispatchEvent(new MouseEvent('mouseup'));
    }
    await nextTick();
    expect(tableObjectFetcher.sort).toEqual([{ key: 'Naam', order: 'DESC' }]);

    const search = document.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'C';
    search.dispatchEvent(new Event('input'));
    await expect.poll(() => visibleRows().map(row => row.querySelector('.columns span')?.textContent)).toEqual(['Item C']);
    visibleRows()[0].dispatchEvent(new MouseEvent('contextmenu'));
    const selection = present.mock.calls.at(-1)![0].components[0].properties.selection;
    expect([...selection.markedRows.keys()]).toEqual(['C']);
    expect(selection.filter.search).toBe('C');
});

test('retains selection across recycled rows and opens details in sorted order', async () => {
    vi.stubGlobal('PromiseComponent', PromiseView);
    const items = Array.from({ length: 80 }, (_, i) => ({ id: String(i).padStart(2, '0') }));
    const { table, present } = await useTestTable(1200, items, { routed: true });
    const main = table.closest('main')!;
    main.style.height = '500px';
    const findRow = (id: string) => Array.from(table.querySelectorAll<HTMLElement>('.table-row')).find(row => row.textContent?.includes('Item ' + id));

    table.querySelector('button')!.dispatchEvent(new MouseEvent('mouseup'));
    await expect.poll(() => findRow('78')).toBeDefined();
    findRow('78')!.dispatchEvent(new MouseEvent('click', { ctrlKey: true }));
    await nextTick();
    main.scrollTop = main.scrollHeight;
    await expect.poll(() => findRow('00')).toBeDefined();
    expect(findRow('78')).toBeUndefined();
    expect(table.querySelectorAll('.table-row input:checked')).toHaveLength(0);

    main.scrollTop = 0;
    await expect.poll(() => findRow('78')?.querySelector('input')?.checked).toBe(true);
    findRow('78')!.click();
    await expect.poll(() => present.mock.calls.length).toBe(1);
    const root = present.mock.calls[0][0].components[0].properties.root;
    const { properties } = await root.properties.promise();
    expect(properties.item).toEqual(items[78]);
    expect(properties.getPrevious(properties.item)).toEqual(items[79]);
    expect(properties.getNext(properties.item)).toEqual(items[77]);
});

test.each([1200, 390])('keeps the rows, count and selection at %ipx while the table loads again', async (width) => {
    const items = ['A', 'B', 'C'].map(id => ({ id }));
    const { table, tableObjectFetcher } = await useTestTable(width, items);
    const labels = () => [...table.querySelectorAll<HTMLElement>('.table-body .table-row')].filter(row => row.style.display !== 'none')
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map(row => row.querySelector('.placeholder-skeleton') ? 'loading' : row.textContent!.match(/Item (.)/)?.[1]);
    const count = () => document.querySelector('h1 .title-suffix')?.textContent?.trim();
    await expect.poll(labels).toEqual(['A', 'B', 'C']);
    await expect.poll(count).toBe('3');

    items.splice(0, 1);
    const fetch = tableObjectFetcher.objectFetcher.fetch;
    let release!: () => void;
    const ready = new Promise<void>(resolve => release = resolve);
    tableObjectFetcher.objectFetcher.fetch = async (...args) => {
        await ready;
        return fetch(...args);
    };
    const seen = new Set<string>();
    const observer = new MutationObserver(() => seen.add(labels().join() + ' ' + count()));
    observer.observe(document.querySelector('[data-testid=table]')!, { childList: true, subtree: true, characterData: true, attributes: true });
    onTestFinished(() => observer.disconnect());
    tableObjectFetcher.reset(true, true);
    await nextTick();
    expect(labels()).toEqual(['A', 'B', 'C']);
    expect(count()).toBe('3');
    release();
    await expect.poll(labels).toEqual(['B', 'C']);
    await expect.poll(count).toBe('2');
    expect([...seen].filter(state => state.includes('loading'))).toEqual([]);
});

test.each([1200, 390])('sorts on the first column by default at %ipx, also when a phone shows it as the prefix', async (width) => {
    const { table, tableObjectFetcher } = await useTestTable(width, [{ id: 'A' }], { prefixIndex: 0 });
    expect(table.querySelector('.prefix-column') !== null).toBe(width < 600);
    expect(tableObjectFetcher.sort).toEqual([{ key: 'Code', order: 'ASC' }]);

    await page.viewport(width < 600 ? 1200 : 390, 800);
    await expect.poll(() => table.querySelector('.prefix-column') !== null).toBe(width >= 600);
    expect(tableObjectFetcher.sort).toEqual([{ key: 'Code', order: 'ASC' }]);
});

test('restores sorting set through the actions menu after reopening the table', async () => {
    const items = [{ id: 'A' }, { id: 'B' }];
    const columnConfigurationId = crypto.randomUUID();
    const { result, sortDescending } = await useTestTable(1200, items, { columnConfigurationId });
    sortDescending();
    await result.unmount();

    const { tableObjectFetcher } = await useTestTable(1200, items, { columnConfigurationId, first: items[1] });
    expect(tableObjectFetcher.sort).toEqual([{ key: 'Naam', order: 'DESC' }]);
});

test('opens the column selector at the header click and updates the rendered columns', async () => {
    const { table, present } = await useTestTable(1200, [{ id: 'A' }]);
    const header = table.querySelector('.table-head')!;
    const event = new MouseEvent('contextmenu', { clientX: 130, clientY: 210, cancelable: true });
    header.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    const menu = present.mock.calls[0][0].components[0];
    expect(menu.component).toBe(ColumnSelectorContextMenu);
    expect(menu.properties).toMatchObject({ x: 130, y: 210 });
    expect(header.querySelectorAll('.columns > div')).toHaveLength(2);
    menu.properties.columns[1].enabled = false;
    await nextTick();
    expect(header.querySelectorAll('.columns > div')).toHaveLength(1);
    expect(table.querySelector('.table-row .columns')?.textContent).toBe('Item A');
});

test('without results, names the filters and clears only the filters, also when there is a search', async () => {
    const items = [{ id: 'A', type: 'test' }, { id: 'B', type: 'other' }];
    const { table, tableObjectFetcher } = await useTestTable(1200, items);
    expect(tableObjectFetcher.totalFilteredCount).toBe(1);
    expect(table.textContent).not.toContain('Item B');

    const search = document.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'B';
    search.dispatchEvent(new Event('input'));
    const message = () => document.querySelector<HTMLElement>('main > .info-box');
    const clear = () => document.querySelector<HTMLButtonElement>('.info-box.with-button button');
    await expect.poll(clear).not.toBeNull();
    expect(tableObjectFetcher.totalFilteredCount).toBe(0);
    expect(message()!.textContent).toContain('Geen resultaten met deze filter');
    expect(clear()!.textContent!.trim()).toBe('Filter wissen');
    clear()!.click();

    await expect.poll(() => table.textContent).toContain('Item B');
    expect(table.textContent).not.toContain('Item A');
    expect(tableObjectFetcher.totalFilteredCount).toBe(1);
    expect(search.value).toBe('B');
    expect(isEmptyFilter(tableObjectFetcher.baseFilter)).toBe(true);

    // Without filters, a search without results has nothing to clear here
    search.value = 'C';
    search.dispatchEvent(new Event('input'));
    await expect.poll(() => tableObjectFetcher.totalFilteredCount).toBe(0);
    await expect.poll(() => message()?.textContent?.trim()).toBe('Er zijn geen resultaten gevonden.');
    expect(clear()).toBeNull();
});

test('names more than one filter in plural and clears them all', async () => {
    const twoFilters = { $and: [{ type: { $eq: 'test' } }, { type: { $eq: 'other' } }] };
    const { table, tableObjectFetcher } = await useTestTable(1200, [{ id: 'A' }], { grouped: true, filter: twoFilters, matchesFilter: () => false, first: null });
    const clear = () => document.querySelector<HTMLButtonElement>('.info-box.with-button button');
    await expect.poll(clear).not.toBeNull();
    expect(document.querySelector('main > .info-box')!.textContent).toContain('Geen resultaten met deze filters');
    expect(clear()!.textContent!.trim()).toBe('Filters wissen');

    // The button that had the focus is gone, so the focus goes to the filter button instead of the page
    clear()!.focus();
    clear()!.click();
    await expect.poll(() => table.textContent).toContain('Item A');
    expect(isEmptyFilter(tableObjectFetcher.baseFilter)).toBe(true);
    await expect.poll(() => document.activeElement?.getAttribute('aria-label')).toBe('Filter');
});

test('an error with a filter it does not know offers to clear the filters instead of trying again', async () => {
    const unknownFilter: StamhoofdFilter = { $and: [{ type: { $eq: 'test' } }, { unknownField: { $eq: 'x' } }] };
    const { table, tableObjectFetcher } = await useTestTable(1200, [{ id: 'A' }], {
        grouped: true,
        filter: unknownFilter,
        matchesFilter: () => {
            throw new Error('Unknown filter field unknownField');
        },
        first: null,
    });
    const errorButton = () => document.querySelector<HTMLButtonElement>('main > .error-box button');
    await expect.poll(errorButton).not.toBeNull();
    expect(errorButton()!.textContent!.trim()).toBe('Filters wissen');

    errorButton()!.click();
    await expect.poll(() => table.textContent).toContain('Item A');
    expect(isEmptyFilter(tableObjectFetcher.baseFilter)).toBe(true);
    expect(errorButton()).toBeNull();
});

test('an error that refuses a known filter offers to clear the filters, and shows no count as if it were the result', async () => {
    const { table, tableObjectFetcher } = await useTestTable(1200, [{ id: 'A' }], {
        matchesFilter: () => {
            throw new SimpleError({ code: 'permission_denied', message: 'You do not have access to this group', human: 'Je hebt geen toegang tot leden uit Kapoenen' });
        },
        first: null,
    });
    const errorBox = () => document.querySelector<HTMLElement>('main > .error-box');
    await expect.poll(() => errorBox()?.textContent).toContain('Je hebt geen toegang tot leden uit Kapoenen');
    expect(errorBox()!.querySelector('button')!.textContent!.trim()).toBe('Filter wissen');
    expect(tableObjectFetcher.totalCount).toBe(1);
    expect(document.querySelector('.title-suffix')).toBeNull();

    errorBox()!.querySelector('button')!.click();
    await expect.poll(() => table.textContent).toContain('Item A');
    expect(isEmptyFilter(tableObjectFetcher.baseFilter)).toBe(true);
    expect(document.querySelector('.title-suffix')?.textContent?.trim()).toBe('1');
});

test('an error with known filters offers to try again', async () => {
    let fail = true;
    const { table } = await useTestTable(1200, [{ id: 'A', type: 'test' }], {
        matchesFilter: () => {
            if (fail) {
                throw new Error('Server error');
            }
            return true;
        },
        first: null,
    });
    const errorButton = () => document.querySelector<HTMLButtonElement>('main > .error-box button');
    await expect.poll(errorButton).not.toBeNull();
    expect(errorButton()!.textContent!.trim()).toBe('Opnieuw');

    fail = false;
    errorButton()!.click();
    await expect.poll(() => table.textContent).toContain('Item A');
});

test('explains on a phone that no checked row matches the search', async () => {
    const handler = vi.fn();
    const actions = [new AsyncTableAction<Item>({ name: 'Test', handler })];
    const { table, openActions } = await useTestTable(390, [{ id: 'A' }, { id: 'B' }], { ios: true, actions });
    const menu = openActions();
    await menu.actions.find(action => action.name === $t('%jc'))!.handle(menu.selection);
    await nextTick();
    const button = () => document.querySelector<HTMLButtonElement>('.st-button-toolbar button.selected')!;
    expect(button().disabled).toBe(true);
    table.querySelectorAll<HTMLElement>('.table-row')[1].click();
    await nextTick();
    expect(button().disabled).toBe(false);

    await page.getByRole('searchbox').fill('A');
    await expect.poll(() => table.textContent).not.toContain('Item B');
    const titles: string[] = [];
    CenteredMessage.addListener(titles, message => titles.push(message.title));
    onTestFinished(() => CenteredMessage.removeListener(titles));
    expect(button().disabled).toBe(false);
    button().click();
    await expect.poll(() => titles).toEqual([$t('%aK5')]);
    expect(handler).not.toHaveBeenCalled();
});

test('opens the iOS row menu on long press and exposes the selected item in the toolbar', async () => {
    const handler = vi.fn();
    const actions = [new AsyncTableAction<Item>({ name: 'Test', handler })];
    const { table, present, onClick } = await useTestTable(390, [{ id: 'A' }, { id: 'B' }], { ios: true, actions });
    const row = table.querySelectorAll<HTMLElement>('.table-row')[1];
    const touch = new Touch({ identifier: 1, target: row, clientX: 45, clientY: 200 });
    expect(document.querySelector('.st-button-toolbar')).toBeNull();
    row.dispatchEvent(new TouchEvent('touchstart', { touches: [touch], changedTouches: [touch] }));
    await expect.poll(() => present.mock.calls.length).toBe(1);
    row.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [touch] }));

    const menu = present.mock.calls[0][0].components[0].properties;
    expect([...menu.selection.markedRows.keys()]).toEqual(['B']);
    const select = menu.actions.find((action: TableAction<Item>) => action.name === $t('%jc'));
    await select.handle(menu.selection);
    menu.onDismiss();
    await nextTick();
    expect(row.querySelector('input')?.checked).toBe(true);
    document.querySelector<HTMLButtonElement>('.st-button-toolbar button.selected')!.click();
    expect([...handler.mock.calls[0][0].markedRows.keys()]).toEqual(['B']);
    expect(onClick).not.toHaveBeenCalled();
});

test.each([true, false])('stacks two mobile columns with the correct height (prefix enabled: %s)', async (withPrefix) => {
    const extraColumns = withPrefix ? [new Column<Item, string>({ name: 'Detail', getValue: item => 'Detail ' + item.id })] : [];
    const { table } = await useTestTable(390, [{ id: 'A' }, { id: 'B' }], { withPrefix, extraColumns });
    const rows = table.querySelectorAll<HTMLElement>('.table-row');
    expect(rows[0].querySelector('.prefix-column')?.textContent).toBe(withPrefix ? 'A' : undefined);
    expect(Array.from(rows[0].querySelectorAll('.columns > div'), cell => cell.textContent)).toEqual(['Item A', withPrefix ? 'Detail A' : 'A']);
    expect(rows[1].style.transform).toBe('translateY(68px)');
});

test('an action that stops because the table was closed shows no error, other errors do', async () => {
    const show = vi.spyOn(Toast.prototype, 'show').mockReturnThis();
    onTestFinished(() => show.mockRestore());
    const handler = vi.fn()
        .mockRejectedValueOnce(new DOMException('Closed', 'AbortError'))
        .mockRejectedValueOnce(new SimpleError({ code: 'failed', message: 'Failed' }));
    const action = new AsyncTableAction<Item>({ name: 'Test', icon: 'copy', needsSelection: false, handler });
    await useTestTable(1200, [{ id: 'A' }], { actions: [action] });
    const button = document.querySelector<HTMLButtonElement>('nav button.copy')!;
    button.click();
    await expect.poll(() => handler.mock.settledResults[0]?.type).toBe('rejected');
    button.click();
    await expect.poll(() => show.mock.contexts.length).toBe(1);
    expect((show.mock.contexts[0] as Toast).message).toBe('Failed');
});

test('switches between a filter dot and pills and remeasures the table when the header changes', async () => {
    const { table, present, tableObjectFetcher } = await useTestTable(800, [{ id: 'A' }], { grouped: true });
    const header = document.querySelector<HTMLElement>('.table-view main > .container')!;
    const pill = () => header.querySelector('[data-testid="filter-pill"]');
    expect(header.querySelector('.icon.dot')).not.toBeNull();
    expect(pill()).toBeNull();

    await page.viewport(801, 800);
    await expect.poll(pill).not.toBeNull();
    expect(header.querySelector('.icon.dot')).toBeNull();
    expect(pill()?.textContent).toContain('test');
    header.querySelector<HTMLButtonElement>('.list-filter-pills .add button')!.click();
    await expect.poll(() => present.mock.calls.length).toBe(1);

    const body = table.querySelector<HTMLElement>('.table-body')!;
    const measure = vi.spyOn(body, 'getBoundingClientRect');
    header.querySelector<HTMLButtonElement>('.list-filter-pills .clear button')!.click();
    await expect.poll(pill).toBeNull();
    expect(isEmptyFilter(tableObjectFetcher.baseFilter)).toBe(true);
    await expect.poll(() => measure.mock.calls.length).toBeGreaterThan(0);
    measure.mockRestore();
});
