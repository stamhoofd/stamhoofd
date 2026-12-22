import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { baseInMemoryFilterCompilers, compileToInMemoryFilter, type CountFilteredRequest, createInMemoryFilterCompiler, isEqualFilter, LimitedFilteredRequest, privateOrderWithTicketsFilterCompilers, SortItemDirection, type StamhoofdFilter } from '@stamhoofd/structures';
import STNavigationBar from '@stamhoofd/ui/navigation/STNavigationBar.vue';
import { expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, type DirectiveBinding, h, nextTick, reactive, ref, shallowRef } from 'vue';
import { Column } from './classes/Column';
import type { TableGrouping } from './hooks/useTableViewPreferences';
import { InMemoryTableAction, type TableAction } from './classes/TableAction';
import { TableObjectFetcher } from './classes/TableObjectFetcher';
import ModernTableView from './ModernTableView.vue';
import TableActionsContextMenu from './TableActionsContextMenu.vue';
import TableListBody from './TableListBody.vue';
import { useTableSelection, VisibleRow } from './useTableSelection';

type Item = { id: string; status?: string; group?: number };

const groupColumn = new Column<Item, number>({
    id: 'group',
    name: 'Group',
    getValue: item => item.group ?? Math.floor(Number(item.id) / 2),
    compare: (a, b) => a - b,
    group: {
        getName: key => 'Group ' + key,
        getFilter: key => ({ group: { $eq: key } }),
        getStyle: key => key === 1 ? { color: 'success', icon: 'box' } : {},
    },
});

async function mountList(loaded = 10000, mobile = false, options: { groupingSupport?: 'enabled' | 'flag off' | 'unsupported'; navigation?: boolean; tabs?: boolean; native?: boolean; outerScroller?: boolean } = {}) {
    const items = Array.from({ length: 10000 }, (_, i) => ({ id: String(i) }));
    const fetcher = reactive(new TableObjectFetcher<Item>({
        objectFetcher: {
            preserveExplicitSelection: options.groupingSupport === 'enabled' ? 'local' : undefined,
            fetch: async () => ({ results: [] }),
            fetchCount: async () => items.length,
        },
    })) as unknown as TableObjectFetcher<Item>;
    fetcher.objects = items.slice(0, loaded);
    fetcher.totalFilteredCount = items.length;
    const setVisible = vi.spyOn(fetcher, 'setVisible').mockImplementation(() => {});
    const longPress = new WeakMap<HTMLElement, (event: TouchEvent) => void>();
    const retry = vi.fn();
    const open = vi.fn();
    const present = vi.fn();
    const actions: TableAction<Item>[] = [];
    const grouping = shallowRef<TableGrouping<Item> | null>(null);
    const collapsedKeys = shallowRef<readonly unknown[]>();
    const onCollapse = vi.fn();
    let selection!: ReturnType<typeof useTableSelection<Item>>;
    const heights = reactive(new Map<string, number>());
    const result = render(defineComponent({
        setup() {
            const supportsGrouping = !options.groupingSupport || options.groupingSupport === 'unsupported' ? undefined : ref(options.groupingSupport === 'enabled');
            selection = useTableSelection({ tableObjectFetcher: fetcher, actions }, ref(mobile), ref(true), open, supportsGrouping, (row) => {
                return !!collapsedKeys.value?.includes(groupColumn.group!.getKey(row));
            });
            const main = () => h('main', { style: 'height: 400px; width: 500px; overflow: auto' }, [
                h('header', { style: 'height: 50px' }),
                h(TableListBody<Item>, { fetcher, selection, grouping: grouping.value, collapsedKeys: collapsedKeys.value, onCollapse, name: (row: Item) => row.id }, {
                    default: ({ row }: { row: Item }) => h('div', { style: { height: (heights.get(row.id) ?? 74) + 'px' } }, row.id),
                }),
                fetcher.errorState && h('button', { style: 'height: 60px', onClick: retry }, 'Retry'),
            ]);
            if (options.outerScroller) {
                return () => h('div', { style: 'height: 280px; overflow: auto' }, [main()]);
            }
            if (options.tabs) {
                return () => h('div', { class: 'tab-bar-controller' }, [
                    h('div', { class: 'main showBottomBar' }, [main()]),
                    h('footer', { style: 'position: fixed; inset: auto 0 0; height: 80px' }),
                ]);
            }
            return options.navigation
                ? () => h('div', [h(STNavigationBar, {}, { right: () => 'Menu' }), main()])
                : main;
        },
    }), {
        global: {
            provide: { reactive_navigation_present: present },
            config: { globalProperties: { $t: (globalThis as any).$t, $isNative: options.native } as any },
            directives: {
                'long-press': {
                    beforeMount(element: HTMLElement, binding: DirectiveBinding<(event: TouchEvent) => void>) {
                        longPress.set(element, binding.value);
                    },
                },
            },
        },
    });
    const list = document.querySelector<HTMLElement>('[data-testid="table-list"]')!;
    const viewport = list.parentElement!;
    const rows = () => [...list.querySelectorAll<HTMLElement>('[data-testid="table-row"]')];
    const find = (id: string) => rows().find(row => row.textContent === id);
    const top = (id: string) => (find(id)?.getBoundingClientRect().top ?? NaN) - viewport.getBoundingClientRect().top;
    await expect.poll(() => top('0')).toBe(50);
    // Let the initial ResizeObserver delivery settle before simulating a user scroll.
    await afterScroll();
    return { list, viewport, items, collapsedKeys, onCollapse, fetcher, setVisible, rows, find, top, heights, open, present, longPress, retry, grouping, selection, actions, unmount: () => result.unmount() };
}

test('reuses a bounded window and requests the destination when jumping to unloaded rows', async () => {
    const { viewport, list, items, rows, setVisible, fetcher, find } = await mountList(20);
    const initial = rows();
    expect(initial.length).toBeLessThan(15);
    const left = initial[0]!.querySelector('.content')!.getBoundingClientRect().left;
    viewport.scrollTop = 1050;
    await expect.poll(() => find('10')).toBeDefined();
    expect(rows().some(row => initial.includes(row))).toBe(true);
    viewport.scrollTop = viewport.scrollHeight;
    await expect.poll(() => setVisible.mock.calls.at(-1)?.[1]).toBe(9999);
    expect(setVisible.mock.calls.at(-1)![0]).toBeGreaterThan(9985);
    expect(list.getAttribute('aria-busy')).toBe('true');
    expect(rows()).toHaveLength(0);
    expect(list.querySelector('.st-table-row-skeleton .content')!.getBoundingClientRect().left).toBe(left);
    fetcher.objects = items;
    await expect.poll(() => find('9999')?.getBoundingClientRect().bottom).toBe(viewport.getBoundingClientRect().bottom);
    expect(list.getAttribute('aria-busy')).toBe('false');
    expect(rows().length).toBeLessThan(15);
});

test('anchors by id across late measurements, resize, selection and a reload at a new index', async () => {
    const { viewport, fetcher, items, heights, find, top } = await mountList();
    viewport.scrollTop = 1070;
    await expect.poll(() => top('10')).toBe(-20);
    heights.set('9', 134);
    await expect.poll(() => viewport.scrollTop).toBe(1130);
    expect(top('10')).toBe(-20);
    viewport.style.height = '320px';
    viewport.style.width = '300px';
    heights.set('9', 44);
    heights.set('11', 114);
    find('10')!.querySelector('input')!.click();
    await expect.poll(() => top('12')).toBe(220);
    expect(top('10')).toBe(-20);
    expect(find('10')!.querySelector('input')!.checked).toBe(true);
    fetcher.objects = [];
    await nextTick();
    fetcher.objects = [items.at(-1)!, ...items.slice(0, -1)];
    await expect.poll(() => find('10')?.dataset.index).toBe('11');
    await expect.poll(() => top('10')).toBe(-20);
    expect(find('10')!.querySelector('input')!.checked).toBe(true);
});

test('selects the current mobile row on long press after recycling its element', async () => {
    const { viewport, rows, find, longPress, open, present } = await mountList(10000, true);
    const initial = rows();
    viewport.scrollTop = 5050;
    await expect.poll(() => find('50')).toBeDefined();
    const row = rows().find(element => initial.includes(element))!;
    expect(row.querySelector('input')).toBeNull();
    const action = row.querySelector('button')!;
    const name = row.textContent;
    expect(action.getAttribute('aria-label')).toBe('Open ' + name);
    longPress.get(row)!({ currentTarget: row } as unknown as TouchEvent);
    await nextTick();
    expect(row.querySelector('input')!.checked).toBe(true);
    expect(open).not.toHaveBeenCalled();
    expect(present).not.toHaveBeenCalled();
    expect(action.getAttribute('aria-label')).toBe('Deselecteer ' + name);
    action.click();
    await nextTick();
    expect(action.getAttribute('aria-label')).toBe('Selecteer ' + name);
    expect(open).not.toHaveBeenCalled();
});

test.each(['label', 'button'])('uses the original shift click on the %s to select a range across virtual windows', async (target) => {
    const { viewport, find, open, present } = await mountList();
    find('0')!.querySelector('input')!.click();
    viewport.scrollTop = 2050;
    await expect.poll(() => find('20')).toBeDefined();
    const row = find('20')!;
    row.querySelector(target)!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    await nextTick();
    expect(row.querySelector('input')!.checked).toBe(true);
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const menu = present.mock.calls.at(-1)![0].components[0].properties;
    expect([...menu.selection.markedRows.keys()]).toEqual(Array.from({ length: 21 }, (_, i) => String(i)));
    expect(open).not.toHaveBeenCalled();
});

function afterScroll() {
    return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

test('keeps the start under the header when reversing ten rows at scroll position zero', async () => {
    const { viewport, fetcher, top } = await mountList(10);
    fetcher.totalFilteredCount = 10;
    await nextTick();
    fetcher.objects = [...fetcher.objects].reverse();
    await afterScroll();
    expect(viewport.scrollTop).toBe(0);
    expect(top('9')).toBe(50);
});

test('allows scrolling past the last loaded row to retry a failed next page', async () => {
    const { viewport, fetcher, setVisible, retry } = await mountList(20);
    const error = new Error('Second page unavailable');
    fetcher.totalCount = fetcher.totalFilteredCount;
    fetcher.nextRequest = new LimitedFilteredRequest({ limit: 20 });
    const fetch = vi.spyOn(fetcher.objectFetcher, 'fetch').mockRejectedValue(error);
    setVisible.mockRestore();
    viewport.scrollTop = 1650;
    await expect.poll(() => fetch.mock.calls.length).toBe(1);
    await expect.poll(() => fetcher.errorState).toBe(error);
    const button = viewport.querySelector<HTMLButtonElement>(':scope > button')!;
    viewport.scrollTop = viewport.scrollHeight;
    await afterScroll();
    const rect = button.getBoundingClientRect();
    expect(rect.bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().bottom);
    expect(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)).toBe(button);
    button.click();
    expect(retry).toHaveBeenCalledOnce();
});

test.each([
    ['button', '{Enter}'],
    ['input', '[Space]'],
])('does not transfer %s focus to another order when scrolling', async (selector, key) => {
    const { viewport, find, rows, open } = await mountList();
    const control = find('0')!.querySelector<HTMLElement>(selector)!;
    control.focus();
    expect(document.activeElement).toBe(control);
    viewport.scrollTop = 5050;
    await expect.poll(() => find('50')).toBeDefined();
    expect(rows().some(row => row.contains(control))).toBe(true);
    await userEvent.keyboard(key);
    expect(document.activeElement).not.toBe(control);
    expect(open).not.toHaveBeenCalled();
    expect(rows().some(row => row.querySelector('input')!.checked)).toBe(false);
});

test('keeps focus for the same order and releases it before a replacement at the same index', async () => {
    const { fetcher, find, open } = await mountList(10);
    const action = find('0')!.querySelector('button')!;
    action.focus();
    fetcher.objects[0] = { id: '0' };
    await nextTick();
    expect(document.activeElement).toBe(action);
    fetcher.objects[0] = { id: 'replacement' };
    await nextTick();
    expect(find('replacement')).toBeDefined();
    await userEvent.keyboard('{Enter}');
    expect(open).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(action);
});

test('positions both occurrences of an order from overlapping pages', async () => {
    const { fetcher, rows, top } = await mountList(2);
    fetcher.objects.push({ id: '1' }, { id: '2' });
    await afterScroll();
    expect(rows().map(row => row.textContent)).toEqual(['0', '1', '1', '2']);
    expect(top('2')).toBe(350);
});

test('renders one static heading per group across pages, direction and filter changes', async () => {
    const { list, fetcher, grouping, top, items } = await mountList(1);
    const headings = () => [...list.querySelectorAll('h2')];
    const labels = () => headings().map(header => header.querySelector('.label')?.textContent);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(labels()).toEqual(['Group 0']);
    expect(top('0')).toBe(84);
    fetcher.objects.push(...items.slice(1, 4));
    fetcher.totalFilteredCount = 4;
    await afterScroll();
    expect(labels()).toEqual(['Group 0', 'Group 1']);
    expect(headings()[0].dataset.variant).toBeUndefined();
    expect(headings()[1].dataset.variant).toBe('success');
    expect(headings()[1].querySelector('.symbol')).not.toBeNull();
    expect(list.getAttribute('aria-busy')).toBe('false');
    expect(top('2')).toBe(318);
    expect(list.clientHeight).toBe(468);

    grouping.value = { column: groupColumn, direction: SortItemDirection.DESC };
    fetcher.objects.reverse();
    await afterScroll();
    expect(labels()).toEqual(['Group 1', 'Group 0']);
    fetcher.objects = [items[1]];
    fetcher.totalFilteredCount = 1;
    await afterScroll();
    expect(labels()).toEqual(['Group 0']);
    grouping.value = null;
    await afterScroll();
    expect(labels()).toEqual([]);
    expect(top('1')).toBe(50);
});

test('counts only visible headings, including when scrolling within the header offset', async () => {
    const { viewport, list, fetcher, grouping } = await mountList(10);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockResolvedValue(0);
    viewport.style.height = '260px';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await expect.poll(() => list.querySelector('h2 .count')?.textContent).toBe('0');
    const headers = list.querySelectorAll('h2');
    expect(headers.length).toBeGreaterThan(1);
    expect(headers[0].hasAttribute('groupkey')).toBe(false);
    expect(count).toHaveBeenCalledOnce();
    expect(count.mock.calls[0][0].filter).toEqual({ group: { $eq: 0 } });
    viewport.scrollTop = 25;
    await expect.poll(() => count.mock.calls.length).toBe(2);
    expect(count.mock.calls[1][0].filter).toEqual({ group: { $eq: 1 } });
    viewport.scrollTop = 0;
    await afterScroll();
    viewport.style.height = '300px';
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(2);
});

test('keeps a zero count after the same heading element displayed another group', async () => {
    const { viewport, list, fetcher, grouping } = await mountList(100);
    let finishFirst!: (value: number) => void;
    let finishSecond!: (value: number) => void;
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount')
        .mockReturnValueOnce(new Promise<number>(resolve => finishFirst = resolve))
        .mockReturnValueOnce(new Promise<number>(resolve => finishSecond = resolve));
    viewport.style.height = '200px';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await expect.poll(() => count.mock.calls[0]?.[0].filter).toEqual({ group: { $eq: 0 } });
    const first = list.querySelector('h2')!;
    expect(first.querySelector('.label')?.textContent).toBe('Group 0');
    expect(first.querySelector('.count')).toBeNull();

    viewport.scrollTop = 50 + 10 * 234 + 60;
    await expect.poll(() => count.mock.calls[1]?.[0].filter).toEqual({ group: { $eq: 11 } });
    expect(list.contains(first)).toBe(true);
    expect(first.querySelector('.label')?.textContent).toBe('Group 11');
    expect(list.querySelector('[title="Group 0"]')).toBeNull();
    finishSecond(7);
    await expect.poll(() => first.querySelector('.count')?.textContent).toBe('7');
    finishFirst(0);
    await afterScroll();
    expect(first.querySelector('.count')?.textContent).toBe('7');

    viewport.scrollTop = 0;
    await expect.poll(() => list.querySelector('h2 .count')?.textContent).toBe('0');
    expect(list.querySelector('h2 .label')?.textContent).toBe('Group 0');
    expect(count).toHaveBeenCalledTimes(2);
});

test('counts a heading below the screen only after scrolling it into view', async () => {
    const { viewport, fetcher, grouping } = await mountList(10);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    viewport.style.position = 'fixed';
    viewport.style.top = 'calc(100vh - 280px)';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    viewport.scrollTop = 5;
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(2);
});

test('waits for the outer scroller to reveal a clipped heading', async () => {
    const { viewport, fetcher, grouping } = await mountList(10, false, { outerScroller: true });
    const outer = viewport.parentElement!;
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count.mock.calls.map(([request]) => request.filter)).toEqual([{ group: { $eq: 0 } }]);
    outer.scrollTop = 4;
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    outer.scrollTop = 5;
    await expect.poll(() => count.mock.calls.length).toBe(2);
    expect(count.mock.calls[1][0].filter).toEqual({ group: { $eq: 1 } });
    expect(viewport.scrollTop).toBe(0);
});

test('counts when navigation moves the list into view without scrolling or resizing', async () => {
    const { viewport, fetcher, grouping } = await mountList(1);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    viewport.style.transform = 'translateX(110vw)';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count).not.toHaveBeenCalled();
    viewport.style.transform = '';
    await expect.poll(() => count.mock.calls.length).toBe(1);
});

test('waits until a heading crosses the horizontal edge of the scroll container', async () => {
    const { viewport, list, fetcher, grouping } = await mountList(1);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    viewport.style.width = '160px';
    list.style.width = '120px';
    list.style.marginLeft = '180px';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count).not.toHaveBeenCalled();
    viewport.scrollLeft = 40;
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
});

function mockVisualViewport(width: number, height: number) {
    const visual = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, width, height });
    vi.stubGlobal('visualViewport', visual);
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    return visual;
}

test('counts a heading only after panning the visual viewport onto it horizontally', async () => {
    const { viewport, fetcher, grouping } = await mountList(1, true);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    const visual = mockVisualViewport(100, 400);
    viewport.style.position = 'fixed';
    viewport.style.left = '100px';
    viewport.style.width = '120px';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count).not.toHaveBeenCalled();
    visual.offsetLeft = 220;
    visual.dispatchEvent(new Event('scroll'));
    await afterScroll();
    expect(count).not.toHaveBeenCalled();
    visual.offsetLeft = 150;
    visual.dispatchEvent(new Event('scroll'));
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
});

test('follows visual viewport resize and pan without subtracting the keyboard twice', async () => {
    const { viewport, fetcher, grouping } = await mountList(10, true);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    const visual = mockVisualViewport(window.innerWidth, 260);
    viewport.style.position = 'fixed';
    viewport.style.top = '0';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    visual.offsetTop = 25;
    visual.dispatchEvent(new Event('scroll'));
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(2);
    viewport.style.height = '600px';
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(2);
    visual.height = 500;
    visual.dispatchEvent(new Event('resize'));
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(3);
});

function mockKeyboard(boundingRect: DOMRect) {
    const keyboard = Object.assign(new EventTarget(), { boundingRect });
    const original = Object.getOwnPropertyDescriptor(navigator, 'virtualKeyboard');
    Object.defineProperty(navigator, 'virtualKeyboard', { configurable: true, value: keyboard });
    onTestFinished(() => {
        if (original) {
            Object.defineProperty(navigator, 'virtualKeyboard', original);
        } else {
            Reflect.deleteProperty(navigator, 'virtualKeyboard');
        }
    });
    return keyboard;
}

test('waits for the overlay keyboard to uncover a heading without a list resize', async () => {
    const { viewport, fetcher, grouping } = await mountList(10, true);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    const keyboard = mockKeyboard(new DOMRect(0, 280, window.innerWidth, window.innerHeight - 280));
    viewport.style.position = 'fixed';
    viewport.style.top = '0';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    keyboard.boundingRect = new DOMRect();
    keyboard.dispatchEvent(new Event('geometrychange'));
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(2);
});

test('counts headings below and beside a floating keyboard, excluding only fully covered headings', async () => {
    const { viewport, fetcher, grouping } = await mountList(10, true);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    viewport.style.position = 'fixed';
    viewport.style.top = '0';
    viewport.style.left = '0';
    viewport.style.width = '280px';
    const visual = mockVisualViewport(120, 400);
    const keyboard = mockKeyboard(new DOMRect(0, 40, 120, 60));
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count.mock.calls.map(([request]) => request.filter)).toEqual([{ group: { $eq: 1 } }]);
    visual.offsetLeft = 120;
    visual.dispatchEvent(new Event('scroll'));
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(2);
    expect(count.mock.calls[1][0].filter).toEqual({ group: { $eq: 0 } });
    keyboard.boundingRect = new DOMRect(120, 40, 119, 60);
    fetcher.reset();
    fetcher.objects = [{ id: '0' }];
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(3);
});

test('uses the native keyboard height even when the browser viewport stays the same', async () => {
    const { viewport, fetcher, grouping } = await mountList(10, true, { native: true });
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    const style = document.documentElement.style;
    const original = style.getPropertyValue('--keyboard-height');
    onTestFinished(() => style.setProperty('--keyboard-height', original));
    style.setProperty('--keyboard-height', (window.innerHeight - 280) + 'px');
    viewport.style.position = 'fixed';
    viewport.style.top = '0';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    style.setProperty('--keyboard-height', '0px');
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(2);
});

test('counts a heading immediately when main already ends above the fixed tab bar', async () => {
    const { viewport, fetcher, grouping } = await mountList(10, true, { tabs: true });
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    viewport.style.position = 'fixed';
    viewport.style.bottom = '80px';
    viewport.style.height = '300px';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(2);
});

test('counts when an ancestor scrolls a fully intersecting heading out from under the fixed tab bar', async () => {
    const { viewport, list, fetcher, grouping } = await mountList(10, true, { tabs: true });
    const outer = viewport.parentElement!;
    outer.style.cssText = 'position: fixed; inset: auto 0 0; height: 360px; overflow: auto';
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await expect.poll(() => count.mock.calls.length).toBe(1);
    const heading = list.querySelectorAll('h2')[1];
    const barTop = outer.nextElementSibling!.getBoundingClientRect().top;
    expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(barTop);
    expect(heading.getBoundingClientRect().bottom).toBeLessThan(outer.getBoundingClientRect().bottom);
    outer.scrollTop = 40;
    expect(viewport.scrollTop).toBe(0);
    expect(heading.getBoundingClientRect().bottom).toBeLessThan(barTop);
    await expect.poll(() => count.mock.calls.length).toBe(2);
    expect(count.mock.calls[1][0].filter).toEqual({ group: { $eq: 1 } });
});

test('counts above a fixed tab bar and when the bar no longer covers the next heading', async () => {
    const { viewport, fetcher, grouping } = await mountList(10, true, { tabs: true });
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    viewport.style.position = 'fixed';
    viewport.style.bottom = '0';
    viewport.style.height = '360px';
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    viewport.parentElement!.nextElementSibling!.remove();
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(2);
});

test('ignores a heading covered by the sticky table header until it is revealed', async () => {
    const { viewport, fetcher, grouping } = await mountList(10);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    viewport.querySelector('header')!.style.cssText = 'height: 50px; position: sticky; top: 0';
    viewport.scrollTop = 34;
    await afterScroll();
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(count.mock.calls.map(([request]) => request.filter)).toEqual([{ group: { $eq: 1 } }]);
    viewport.scrollTop = 33;
    await afterScroll();
    expect(count.mock.calls.at(-1)![0].filter).toEqual({ group: { $eq: 0 } });
});

test('excludes headings covered by the navigation bar before main and reacts to a resize', async () => {
    const { viewport, list, fetcher, grouping } = await mountList(10, false, { navigation: true });
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    viewport.scrollTop = 45;
    await afterScroll();
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    const bar = viewport.previousElementSibling!.querySelector('.st-navigation-bar')!;
    const heading = list.querySelector('h2')!.getBoundingClientRect();
    expect(heading.top).toBeGreaterThan(viewport.getBoundingClientRect().top);
    expect(heading.bottom).toBeLessThan(bar.getBoundingClientRect().bottom);
    expect(count.mock.calls.map(([request]) => request.filter)).toEqual([{ group: { $eq: 1 } }]);
    bar.querySelector<HTMLElement>('.header')!.style.height = '24px';
    await expect.poll(() => count.mock.calls.at(-1)?.[0].filter).toEqual({ group: { $eq: 0 } });
});

test('refreshes cached and pending counts when the required filter changes without a reset', async () => {
    const { list, fetcher, grouping } = await mountList(10);
    const required = reactive({ shop: 'a' });
    fetcher.objectFetcher.requiredFilter = required;
    let finish!: (value: number) => void;
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount')
        .mockResolvedValueOnce(8)
        .mockReturnValueOnce(new Promise<number>(resolve => finish = resolve))
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(0)
        .mockResolvedValue(1);
    const displayed = () => [...list.querySelectorAll('h2 .count')].map(element => element.textContent);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(displayed()).toEqual(['8']);
    const pending = count.mock.calls[1][1]!.signal!;
    required.shop = 'b';
    await afterScroll();
    expect(pending.aborted).toBe(true);
    expect(count.mock.calls.slice(2).map(([request]) => request.filter)).toEqual([
        { $and: [{ shop: 'b' }, { group: { $eq: 0 } }] },
        { $and: [{ shop: 'b' }, { group: { $eq: 1 } }] },
    ]);
    finish(42);
    await afterScroll();
    expect(displayed()).toEqual(['3', '0']);
    fetcher.objectFetcher.requiredFilter = { shop: 'c' };
    await afterScroll();
    expect(displayed()).toEqual(['1', '1']);
    expect(count).toHaveBeenCalledTimes(6);
});

test('counts with the current filters and search and refreshes the same heading on reset', async () => {
    const { list, items, fetcher, grouping } = await mountList(1);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockResolvedValueOnce(8).mockResolvedValueOnce(3).mockResolvedValueOnce(2);
    fetcher.objectFetcher.requiredFilter = { shop: 'a' };
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    const displayed = () => list.querySelector('h2 .count')?.textContent;
    expect(displayed()).toBe('8');
    fetcher.setFilter({ paid: true });
    fetcher.setSearchQuery(' Jane ');
    fetcher.objects = items.slice(0, 1);
    await afterScroll();
    expect(count.mock.calls[1][0]).toMatchObject({
        filter: { $and: [{ $and: [{ paid: true }, { shop: 'a' }] }, { group: { $eq: 0 } }] },
        search: 'Jane',
    });
    expect(displayed()).toBe('3');
    fetcher.reset();
    fetcher.objects = items.slice(0, 1);
    await afterScroll();
    expect(displayed()).toBe('2');
    expect(fetcher.totalFilteredCount).toBeNull();
    expect(fetcher.nextRequest?.filter).toEqual(fetcher.filter);
});

test.each(['search', 'filter'])('discards a late count after a %s reset for the same group', async (change) => {
    const { list, items, fetcher, grouping } = await mountList(1);
    fetcher.searchQuery = 'Jane';
    let finish!: (value: number) => void;
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount')
        .mockReturnValueOnce(new Promise<number>(resolve => finish = resolve))
        .mockResolvedValue(3);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    const pending = count.mock.calls[0][1]!.signal!;
    if (change === 'search') {
        fetcher.setSearchQuery('John');
    } else {
        fetcher.setFilter({ paid: true });
    }
    fetcher.objects = items.slice(0, 1);
    await afterScroll();
    expect(pending.aborted).toBe(true);
    expect(count.mock.calls[1][0].search).toBe(change === 'search' ? 'John' : 'Jane');
    if (change === 'filter') {
        expect(count.mock.calls[1][0].filter).toEqual({ $and: [{ paid: true }, { group: { $eq: 0 } }] });
    }
    expect(list.querySelector('h2 .count')?.textContent).toBe('3');
    finish(42);
    await afterScroll();
    expect(list.querySelector('h2 .count')?.textContent).toBe('3');
});

test('discards late counts and errors after switching groups, including the same key', async () => {
    const { list, fetcher, grouping } = await mountList(4);
    let finish!: (value: number) => void;
    let fail!: (error: Error) => void;
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount')
        .mockReturnValueOnce(new Promise<number>(resolve => finish = resolve))
        .mockReturnValueOnce(new Promise<number>((_, reject) => fail = reject))
        .mockResolvedValue(4);
    const error = vi.spyOn(console, 'error');
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(list.querySelectorAll('h2 [aria-busy=true]')).toHaveLength(2);
    grouping.value = {
        column: new Column<Item, number>({
            name: 'Other', getValue: () => 0, compare: (a, b) => a - b,
            group: { getName: () => 'Other', getFilter: key => ({ other: key }) },
        }),
        direction: SortItemDirection.ASC,
    };
    await afterScroll();
    expect(count.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(list.querySelector('h2 .count')?.textContent).toBe('4');
    finish(42);
    fail(new Error('Old group'));
    await afterScroll();
    expect(list.querySelector('h2 .count')?.textContent).toBe('4');
    expect(fetcher.errorState).toBeNull();
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
    grouping.value = null;
    await afterScroll();
    expect(count).toHaveBeenCalledTimes(3);
});

test('aborts pending counts and ignores a late failure after unmounting the list', async () => {
    const { fetcher, grouping, unmount } = await mountList(1);
    let fail!: (error: Error) => void;
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount')
        .mockReturnValueOnce(new Promise<number>((_, reject) => fail = reject));
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await expect.poll(() => count.mock.calls.length).toBe(1);
    const error = vi.spyOn(console, 'error');
    onTestFinished(() => {
        error.mockRestore();
    });
    await unmount();
    expect(count.mock.calls[0][1]?.signal?.aborted).toBe(true);
    fail(new Error('Closed list'));
    await afterScroll();
    expect(error).not.toHaveBeenCalled();
});

test('hides a failed count without interrupting the list and retries on reset', async () => {
    const { list, items, fetcher, grouping, viewport } = await mountList(1);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockRejectedValueOnce(new Error('Count unavailable')).mockResolvedValue(1);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    error.mockRestore();
    expect(list.querySelector('h2')?.textContent).toBe('Group 0');
    expect(list.querySelector('h2 [aria-busy=true]')).toBeNull();
    expect(fetcher.errorState).toBeNull();
    viewport.scrollTop = 10;
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    fetcher.reset();
    fetcher.objects = items.slice(0, 1);
    await afterScroll();
    expect(list.querySelector('h2 .count')?.textContent).toBe('1');
});

test('keeps selection, row actions and the context menu on object indices across headings', async () => {
    const { fetcher, grouping, find, rows, open, present, selection } = await mountList(4);
    fetcher.totalFilteredCount = 4;
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(rows().map(row => row.dataset.index)).toEqual(['0', '1', '2', '3']);
    find('2')!.querySelector('button')!.click();
    expect(open).toHaveBeenCalledExactlyOnceWith({ id: '2' });
    find('1')!.querySelector('input')!.click();
    find('3')!.querySelector('label')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    await nextTick();
    find('2')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const menu = present.mock.calls.at(-1)![0].components[0].properties;
    expect([...menu.selection.markedRows.keys()]).toEqual(['1', '2', '3']);
    selection.isAllSelected.value = true;
    await nextTick();
    expect(rows().every(row => row.querySelector('input')!.checked)).toBe(true);
    expect(selection.getExpectedSelectionLength()).toBe(4);
});

test('virtualizes headings and requests object indices at the bottom of a grouped list', async () => {
    const { viewport, list, grouping, setVisible, find } = await mountList();
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    expect(list.clientHeight).toBe(1170000);
    viewport.scrollTop = viewport.scrollHeight;
    await expect.poll(() => find('9999')?.getBoundingClientRect().bottom).toBe(viewport.getBoundingClientRect().bottom);
    expect(list.querySelectorAll('h2').length).toBeLessThan(5);
    expect(setVisible.mock.calls.at(-1)?.[1]).toBe(9999);
    expect(setVisible.mock.calls.at(-1)![0]).toBeGreaterThan(9985);
});

async function pagedList() {
    const { viewport, items, fetcher, grouping, top, list, setVisible } = await mountList(200);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    fetcher.limit = 20;
    await afterScroll();
    setVisible.mockRestore();
    viewport.scrollTop = 50 + 40 * 234 + 34 + 17;
    await expect.poll(() => top('80')).toBe(-17);

    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
        release = resolve;
    });
    let cursor = 0;
    const fetch = vi.spyOn(fetcher.objectFetcher, 'fetch').mockImplementation(async (request) => {
        await ready;
        const results = items.slice(cursor, cursor + request.limit);
        cursor += results.length;
        return { results, next: cursor < items.length ? new LimitedFilteredRequest({ limit: request.limit }) : undefined };
    });
    vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockImplementation(async () => {
        await ready;
        return items.length;
    });
    return { viewport, items, fetcher, top, list, fetch, release };
}

test('loads beyond overscan to restore the anchor after a delayed count and several pages of inserts', async () => {
    const { viewport, items, fetcher, top, list, fetch, release } = await pagedList();
    items.unshift(...Array.from({ length: 70 }, (_, i) => ({ id: String(i - 70) })));
    fetcher.reset(true, true);
    await afterScroll();
    expect(list.clientHeight).toBe(2000);
    expect(viewport.scrollTop).toBe(viewport.scrollHeight - viewport.clientHeight);
    release();
    await afterScroll();
    expect(top('80')).toBe(-17);
    expect(fetch.mock.calls.length).toBeGreaterThan(7);
    expect(fetcher.objects.length).toBeLessThan(190);
});

test('caps recovery at five extra pages when a removed anchor coincides with a large increase', async () => {
    const { items, fetcher, release } = await pagedList();
    items.splice(80, 1);
    items.unshift(...Array.from({ length: 1000 }, (_, i) => ({ id: String(i - 1000) })));
    fetcher.reset(true, true);
    release();
    await afterScroll();
    expect(fetcher.objects.length).toBeGreaterThan(80);
    expect(fetcher.objects.length).toBeLessThanOrEqual(80 + 5 * fetcher.limit + fetcher.minimumLimit);
});

test.each(['removed', 'sort', 'filter'])('bounds anchor recovery when the query or anchor changes (%s)', async (change) => {
    const { items, fetcher, release } = await pagedList();
    items.splice(80, 1);
    if (change === 'sort') {
        items.reverse();
        fetcher.setSort([{ key: 'id', order: SortItemDirection.DESC }]);
    } else if (change === 'filter') {
        fetcher.setFilter({ id: { $neq: '80' } });
    } else {
        fetcher.reset(true, true);
    }
    release();
    await expect.poll(() => fetcher.objects.length).toBeGreaterThan(0);
    await afterScroll();
    expect(fetcher.objects.length).toBeLessThanOrEqual(change === 'removed' ? 120 : 100);
});

test('keeps the bottom of a partially loaded grouped list through page arrivals and row measurements', async () => {
    const { viewport, list, items, fetcher, grouping, setVisible, find, heights } = await mountList(20);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    heights.set('9999', 134);
    await afterScroll();
    viewport.scrollTop = viewport.scrollHeight;
    await expect.poll(() => setVisible.mock.calls.at(-1)?.[1]).toBe(9999);
    expect(list.getAttribute('aria-busy')).toBe('true');
    fetcher.objects = items.slice(0, 5000);
    await afterScroll();
    expect(setVisible.mock.calls.at(-1)?.[1]).toBe(9999);
    fetcher.objects = items;
    await afterScroll();
    expect(find('9999')?.getBoundingClientRect().bottom).toBe(viewport.getBoundingClientRect().bottom);
    expect(setVisible.mock.calls.at(-1)?.[1]).toBe(9999);
});

test('keeps the target object and pixel offset when a grouped skeleton becomes a row', async () => {
    const { viewport, list, items, fetcher, grouping, top } = await mountList(20);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    viewport.scrollTop = 50 + 10 * 34 + 5000 * 100 + 17;
    await afterScroll();
    expect(list.getAttribute('aria-busy')).toBe('true');
    fetcher.objects = items;
    await afterScroll();
    expect(top('5000')).toBe(-17);
});

test('drops measurements for filtered-out rows once all grouped objects have loaded', async () => {
    const { list, items, fetcher, grouping, heights } = await mountList(20);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    fetcher.totalFilteredCount = 20;
    heights.set('0', 134);
    await afterScroll();
    expect(list.clientHeight).toBe(2400);
    fetcher.objects = items.slice(1, 20);
    fetcher.totalFilteredCount = 19;
    await afterScroll();
    heights.clear();
    fetcher.objects = items.slice(0, 20).reverse();
    fetcher.totalFilteredCount = 20;
    grouping.value = { column: groupColumn, direction: SortItemDirection.DESC };
    await afterScroll();
    expect(list.clientHeight).toBe(2340);
});

function setGroupedSort(fetcher: TableObjectFetcher<Item>) {
    fetcher.sort = [{ key: 'group', order: SortItemDirection.ASC }, { key: 'number', order: SortItemDirection.ASC }];
    fetcher.objectFetcher.getBulkSort = sort => sort[0]?.key === 'group' ? sort : undefined;
}

async function toggleFirstRows({ find, viewport }: Awaited<ReturnType<typeof mountList>>, count: number) {
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    viewport.scrollTop = viewport.scrollHeight;
    const last = String(count - 1);
    await expect.poll(() => find(last)).toBeDefined();
    find(last)!.querySelector('label')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    await nextTick();
}

test.each([
    { start: 'grouped', end: 'grouped', count: 10 },
    { start: 'grouped', end: 'columns', count: 10 },
    { start: 'columns', end: 'grouped', count: 10 },
    { start: 'columns', end: 'grouped', count: 500 },
])('keeps $count explicit selections from $start to $end after widening the filter and syncing', async ({ start, end, count }) => {
    const list = await mountList(count + 1, false, { groupingSupport: 'enabled' });
    const { fetcher, grouping, items, selection, find, present } = list;
    fetcher.sort = [{ key: 'number', order: SortItemDirection.ASC }];
    fetcher.baseFilter = { id: { $in: fetcher.objects.map(item => item.id) } };
    fetcher.totalFilteredCount = count + 1;
    fetcher.objectFetcher.getBulkSort = sort => sort[0]?.key === 'group' ? sort : undefined;
    fetcher.objectFetcher.fetch = async (request) => {
        const matches = compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers);
        return { results: fetcher.objects.filter(item => matches(item)).map(item => ({ ...item })) };
    };
    if (start === 'grouped') {
        setGroupedSort(fetcher);
        grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    }
    await toggleFirstRows(list, count);
    expect(selection.getExpectedSelectionLength()).toBe(count);
    if (end === 'columns') {
        grouping.value = null;
        fetcher.sort = [{ key: 'number', order: SortItemDirection.ASC }];
        await afterScroll();
    }
    // At 500 marks the optimization runs even without opening a menu.
    if (count === 10) {
        find('9')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        present.mock.calls.at(-1)![0].components[0].properties.onDismiss();
    }

    if (start === 'columns') {
        setGroupedSort(fetcher);
        grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    }
    fetcher.baseFilter = null;
    fetcher.objects = items.slice(0, count + 2).map(item => ({ ...item }));
    fetcher.objects.push({ id: String(count + 2) });
    fetcher.totalFilteredCount = fetcher.objects.length;
    await afterScroll();
    for (const destructive of [false, true]) {
        const handler = vi.fn<(orders: Item[], fetched: boolean) => void>();
        await new InMemoryTableAction<Item>({ handler, destructive }).handle(selection.buildSelectionObject());
        expect(handler).toHaveBeenCalledExactlyOnceWith(items.slice(0, count), true);
        expect(handler.mock.calls[0][0][0]).toBe(fetcher.objects[0]);
    }
});

test('checks 500 explicit column choices against a partial search without grouping', async () => {
    const list = await mountList(501, false, { groupingSupport: 'enabled' });
    const { fetcher, selection, items } = list;
    fetcher.totalFilteredCount = 501;
    fetcher.sort = [{ key: 'number', order: SortItemDirection.ASC }];
    const matches = items.slice(300, 420);
    const matching = (filter: StamhoofdFilter | null, search: string | null) => (search === 'Kamp' ? matches : items)
        .filter(compileToInMemoryFilter(filter, privateOrderWithTicketsFilterCompilers));
    fetcher.objectFetcher.fetchCount = async (request, options) => {
        const results = matching(request.filter, request.search);
        for (const row of results) {
            options?.onMatch?.(row.id);
        }
        return results.length;
    };
    fetcher.objectFetcher.fetch = async request => ({ results: matching(request.filter, request.search) });
    await toggleFirstRows(list, 500);
    fetcher.searchQuery = 'Kamp';
    fetcher.totalFilteredCount = 120;
    fetcher.objects = matches.slice(0, 10);
    await afterScroll();
    const handler = vi.fn<(orders: Item[], fetched: boolean) => void>();
    await new InMemoryTableAction<Item>({ handler, destructive: true }).handle(selection.buildSelectionObject());
    expect(handler).toHaveBeenCalledOnce();
    expect(handler.mock.calls[0][0]).toHaveLength(120);
    expect(handler.mock.calls[0][0]).toEqual(matches);
});

test.each([true, false])('limits each order ID filter to 1000 choices in columns (explicit: %s)', async (explicit) => {
    const list = await mountList(1002, false, { groupingSupport: 'enabled' });
    const { fetcher, selection, items } = list;
    fetcher.totalFilteredCount = 1002;
    if (!explicit) {
        selection.isAllSelected.value = true;
    }
    await toggleFirstRows(list, 1001);
    const data = selection.buildSelectionObject();
    expect(data.markedRowsAreSelected).toBe(explicit);
    const ids = items.slice(0, 1001).map(item => item.id);
    const filter = { $or: [{ id: { $in: ids.slice(0, 1000) } }, { id: { $in: ids.slice(1000) } }] };
    expect(data.filter.filter).toEqual(explicit ? filter : { $not: filter });
});

test.each(['unsupported', 'flag off'] as const)('keeps checked rows as the selection in columns when almost every row is checked (%s)', async (mode) => {
    const list = await mountList(11, false, { groupingSupport: mode });
    const { fetcher, selection } = list;
    if (mode === 'flag off') {
        fetcher.objectFetcher.getBulkSort = () => undefined;
    }
    fetcher.totalFilteredCount = 11;
    await toggleFirstRows(list, 10);
    const actionSelection = selection.buildSelectionObject();
    expect(actionSelection.markedRowsAreSelected).toBe(true);
    expect([...actionSelection.markedRows.keys()]).toEqual(list.items.slice(0, 10).map(item => item.id));
});

test('only changes the matching status after grouping a column selection and returning to partial columns', async () => {
    const { fetcher, grouping, items, selection, find } = await mountList(3, false, { groupingSupport: 'enabled' });
    const orders = items.slice(0, 3).map(item => ({ ...item, status: 'Created' }));
    const [a, b, c] = orders;
    fetcher.objects = orders;
    fetcher.totalFilteredCount = orders.length;
    fetcher.sort = [{ key: 'number', order: SortItemDirection.ASC }];
    fetcher.objectFetcher.getBulkSort = sort => sort[0]?.key === 'group' ? sort : undefined;
    fetcher.objectFetcher.fetch = async (request) => {
        const matches = compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers);
        return { results: orders.filter(order => matches(order)).map(order => ({ ...order })) };
    };
    await afterScroll();
    find(a.id)!.querySelector('input')!.click();
    find(b.id)!.querySelector('input')!.click();

    setGroupedSort(fetcher);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    fetcher.baseFilter = { id: { $in: [b.id, c.id] } };
    fetcher.objects = [b, c];
    fetcher.totalFilteredCount = 2;
    await afterScroll();
    expect(selection.getExpectedSelectionLength()).toBe(1);

    grouping.value = null;
    fetcher.sort = [{ key: 'number', order: SortItemDirection.ASC }];
    fetcher.objects = [b];
    await afterScroll();
    await new InMemoryTableAction<Item>({
        handler: (selected) => {
            for (const order of selected) {
                order.status = 'Prepared';
            }
        },
    }).handle(selection.buildSelectionObject());
    expect([a.status, b.status, c.status]).toEqual(['Created', 'Prepared', 'Created']);
});

test('limits destructive actions to matching grouped choices after switching to partial columns', async () => {
    const { fetcher, grouping, items, selection, find } = await mountList(5);
    const orders = items.slice(0, 5);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = orders.length;
    fetcher.objectFetcher.fetchCount = async (request, options) => {
        const matches = orders.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers));
        for (const order of matches) {
            options?.onMatch?.(order.id);
        }
        return matches.length;
    };
    fetcher.objectFetcher.fetch = async (request) => {
        const matches = compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers);
        return { results: orders.filter(order => matches(order)).map(order => ({ ...order })) };
    };
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    for (const id of ['0', '1', '2']) {
        find(id)!.querySelector('input')!.click();
    }

    fetcher.baseFilter = { id: { $in: ['1', '2', '3'] } };
    fetcher.objects = [orders[1]];
    fetcher.totalFilteredCount = 3;
    grouping.value = null;
    fetcher.sort = [{ key: 'number', order: SortItemDirection.ASC }];
    await afterScroll();
    const handler = vi.fn();
    const action = new InMemoryTableAction<Item>({ handler, destructive: true, allowAutoSelectAll: false });
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual(['1', '2']);
    await action.handle(selection.buildSelectionObject());
    expect(handler).toHaveBeenCalledExactlyOnceWith([orders[1], orders[2]], true);

    fetcher.baseFilter = { id: { $in: ['3', '4'] } };
    fetcher.objects = [orders[3]];
    fetcher.totalFilteredCount = 2;
    await action.handle(selection.buildSelectionObject());
    expect(handler).toHaveBeenCalledOnce();

    fetcher.baseFilter = null;
    fetcher.objects = orders;
    fetcher.totalFilteredCount = orders.length;
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual(['0', '1', '2']);
});

test('refreshes an explicit selection when the selected order was deleted beyond the loaded page', async () => {
    const handler = vi.fn();
    const invalidateQuery = vi.fn();
    const action = new InMemoryTableAction<Item>({ handler, singleSelection: true, allowAutoSelectAll: false });
    await action.handle({
        filter: new LimitedFilteredRequest({ sort: [{ key: 'group', order: SortItemDirection.DESC }], limit: 10, filter: { id: { $in: ['deleted'] } } }),
        fetcher: {
            getBulkSort: sort => sort,
            fetchCount: async () => 0,
            fetch: async () => ({ results: [] }),
        },
        getLoadedRows: () => [{ id: 'other' }],
        invalidateQuery,
        markedRows: new Map([['deleted', { id: 'deleted' }]]),
        markedRowsAreSelected: true,
    });
    expect(handler).not.toHaveBeenCalled();
    expect(invalidateQuery).toHaveBeenCalledExactlyOnceWith(true);
});

test('does not revert a live row updated while fetching the second grouped page', async () => {
    const first = { id: 'a', status: 'new' };
    const second = { id: 'b', status: 'new' };
    const action = new InMemoryTableAction<typeof first>({ handler: vi.fn() });
    const sort = [{ key: 'group', order: SortItemDirection.ASC }];
    const { items } = await action.getSelection({
        filter: new LimitedFilteredRequest({ sort, limit: 1 }),
        fetcher: {
            getBulkSort: list => list,
            fetchCount: async () => 2,
            fetch: async (request) => {
                if (!request.pageFilter) {
                    return { results: [{ ...first }], next: new LimitedFilteredRequest({ limit: 1, pageFilter: { id: 'a' } }) };
                }
                first.status = 'paid';
                return { results: [{ ...second }] };
            },
        },
        getLoadedRows: () => [first, second],
        markedRows: new Map(),
        markedRowsAreSelected: null,
    }, {});
    expect(items[0]).toBe(first);
    expect(first.status).toBe('paid');
});

test('refreshes a live row that first appears while fetching the second grouped page', async () => {
    const first = { id: 'a', status: 'new' };
    const second = { id: 'b', status: 'new' };
    const loaded = [first];
    const action = new InMemoryTableAction<typeof first>({ handler: vi.fn() });
    const sort = [{ key: 'group', order: SortItemDirection.ASC }];
    const { items } = await action.getSelection({
        filter: new LimitedFilteredRequest({ sort, limit: 1 }),
        fetcher: {
            getBulkSort: list => list,
            fetchCount: async () => 2,
            fetch: async (request) => {
                if (!request.pageFilter) {
                    return { results: [{ ...first }], next: new LimitedFilteredRequest({ limit: 1, pageFilter: { id: 'a' } }) };
                }
                loaded.push(second);
                return { results: [{ ...second, status: 'paid' }] };
            },
        },
        getLoadedRows: () => loaded,
        markedRows: new Map(),
        markedRowsAreSelected: null,
    }, {});
    expect(items[1]).toBe(second);
    expect(second.status).toBe('paid');
});

function groupedOrderCompilers() {
    const compilers = new Map(privateOrderWithTicketsFilterCompilers);
    compilers.set('group', (filter) => {
        const matches = compileToInMemoryFilter(filter, baseInMemoryFilterCompilers);
        return (item: Item) => matches(groupColumn.group!.getKey(item));
    });
    return compilers;
}

test.each([false, true])('resolves explicit choices across partial search results in both menus (columns: %s)', async (columns) => {
    const { fetcher, grouping, items, selection, find, present, actions, list } = await mountList(10);
    const orders = items.slice(0, 122);
    const names = ['Open', 'Bewerken', 'Kopieer'];
    const handler = vi.fn();
    for (const name of names) {
        actions.push(new InMemoryTableAction<Item>({ name, singleSelection: true, allowAutoSelectAll: false, handler }));
    }
    const matches = (search: string | null) => {
        if (search === 'Anne') {
            return [orders[0], ...orders.slice(2, 121)];
        }
        return search ? orders.slice(2) : orders;
    };
    const compilers = groupedOrderCompilers();
    fetcher.objectFetcher.fetch = async request => ({
        results: matches(request.search).filter(compileToInMemoryFilter(request.filter, compilers)).slice(0, request.limit),
    });
    fetcher.objectFetcher.fetchCount = async (request, options) => {
        const results = matches(request.search).filter(compileToInMemoryFilter(request.filter, compilers));
        for (const row of results) {
            options?.onMatch?.(row.id);
        }
        return results.length;
    };
    setGroupedSort(fetcher);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    fetcher.totalFilteredCount = orders.length;
    await afterScroll();
    await expect.poll(() => list.querySelector('h2 .count')?.textContent).toBe('2');
    find('0')!.querySelector('input')!.click();
    find('1')!.querySelector('input')!.click();

    async function search(query: string) {
        fetcher.setSearchQuery(query);
        fetcher.objects = matches(query).slice(0, 10);
        fetcher.totalFilteredCount = matches(query).length;
        await afterScroll();
    }

    await search('Anne');
    await expect.poll(() => list.querySelector('h2 .count')?.textContent).toBe('1');
    if (columns) {
        grouping.value = null;
        fetcher.sort = [{ key: 'number', order: SortItemDirection.ASC }];
        await afterScroll();
    }
    expect(fetcher.totalFilteredCount).toBe(120);
    expect(fetcher.objects).toHaveLength(10);
    await expect.poll(() => selection.getExpectedSelectionLength()).toBe(1);
    for (const context of [false, true]) {
        if (context) {
            find('0')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
            await expect.poll(() => present.mock.calls.length).toBe(1);
        }
        const props = context ? present.mock.calls[0][0].components[0].properties : { actions, ...await selection.buildMenuSelection() };
        expect([...props.selection.markedRows.keys()]).toEqual(['0']);
        const menu = render(TableActionsContextMenu, {
            props,
            global: {
                config: { globalProperties: { $t, STAMHOOFD } as any },
                provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
            },
        });
        await nextTick();
        const titles = [...document.querySelectorAll<HTMLElement>('[data-testid=context-menu-item-title]')];
        expect(titles.map(title => title.textContent)).toEqual(expect.arrayContaining(names));
        await userEvent.click(titles.find(title => title.textContent === 'Open')!);
        await expect.poll(() => handler.mock.calls.length).toBe(context ? 2 : 1);
        expect(handler).toHaveBeenLastCalledWith([orders[0]], true);
        await menu.unmount();
    }

    await search('Bob');
    await expect.poll(() => selection.getExpectedSelectionLength()).toBe(0);
    expect(selection.hasSelection.value).toBe(false);
    const empty = (await selection.buildMenuSelection())!;
    expect(empty.selection.markedRowsAreSelected).toBe(true);
    expect(empty.selection.markedRows.size).toBe(0);
    expect(empty.singleSelection).toBeUndefined();

    await search('');
    await expect.poll(() => [...selection.buildSelectionObject().markedRows.keys()]).toEqual(['0', '1']);
    expect(find('1')!.querySelector('input')!.checked).toBe(true);
});

test('offers single-order actions for the matching selection and restores hidden choices after filtering', async () => {
    const { fetcher, grouping, items, selection, find, present } = await mountList(3);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    find('1')!.querySelector('input')!.click();

    fetcher.baseFilter = { id: '1' };
    fetcher.objects = [items[1]];
    fetcher.totalFilteredCount = 1;
    await afterScroll();
    find('1')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const menu = present.mock.calls.at(-1)![0].components[0].properties;
    expect(menu.selection.markedRowsAreSelected).toBe(true);
    expect([...menu.selection.markedRows.keys()]).toEqual(['1']);
    expect(selection.getExpectedSelectionLength()).toBe(1);
    menu.onDismiss();

    fetcher.baseFilter = { id: '2' };
    fetcher.objects = [items[2]];
    expect(selection.hasSelection.value).toBe(false);
    expect(selection.getExpectedSelectionLength()).toBe(0);
    expect(selection.buildSelectionObject().markedRows.size).toBe(0);

    fetcher.baseFilter = null;
    fetcher.objects = items.slice(0, 3);
    fetcher.totalFilteredCount = 3;
    await afterScroll();
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual(['0', '1']);
    expect(find('0')!.querySelector('input')!.checked).toBe(true);
});

test('does not cancel a new match after the only hidden order could not be verified offline', async () => {
    const { fetcher, selection, find, items } = await mountList(2, false, { groupingSupport: 'enabled' });
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    selection.isAllSelected.value = true;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    find('1')!.querySelector('input')!.click();
    await nextTick();
    const lookup = vi.spyOn(fetcher.objectFetcher, 'fetch').mockRejectedValueOnce(new Error('Offline'));
    const menu = await selection.buildMenuSelection();
    expect(lookup).toHaveBeenCalledOnce();
    lookup.mockResolvedValueOnce({ results: [items[3]] });
    const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
    if (menu) {
        await cancel.handle(menu.selection);
    }
    expect(cancel.handler).not.toHaveBeenCalled();
    expect(lookup).toHaveBeenCalledOnce();
    expect(menu).toBeUndefined();
});

test.each(['selection', 'search'])('discards a delayed hidden-order menu after a %s change', async (change) => {
    const { fetcher, selection, find, items } = await mountList(2, false, { groupingSupport: 'enabled' });
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    selection.isAllSelected.value = true;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    find('1')!.querySelector('input')!.click();
    await nextTick();
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
        release = resolve;
    });
    const lookup = vi.spyOn(fetcher.objectFetcher, 'fetch').mockImplementationOnce(async () => {
        await delayed;
        return { results: [items[2]] };
    });
    const pending = selection.buildMenuSelection();
    expect(lookup).toHaveBeenCalledOnce();
    if (change === 'selection') {
        find('0')!.querySelector('input')!.click();
    } else {
        fetcher.setSearchQuery('Anne');
    }
    release();
    expect(await pending).toBeUndefined();
});

test('offers single-order menu actions for the remaining grouped order without changing exclusions', async () => {
    const list = await mountList(11, false, { groupingSupport: 'enabled' });
    const { fetcher, grouping, items, selection, find, present, actions, collapsedKeys, onCollapse } = list;
    const orders = items.slice(0, 12).map(item => ({ ...item, group: groupColumn.group!.getKey(item) }));
    const names = ['Open', 'Bewerken', 'Kopieer'];
    const handled = vi.fn();
    for (const name of names) {
        actions.push(new InMemoryTableAction<Item>({
            name, singleSelection: true, allowAutoSelectAll: false,
            handler: selected => handled(name, selected.map(order => order.id)),
        }));
    }
    setGroupedSort(fetcher);
    const compilers = new Map(privateOrderWithTicketsFilterCompilers);
    compilers.set('group', createInMemoryFilterCompiler('group'));
    const matching = (filter: StamhoofdFilter) => orders.filter(compileToInMemoryFilter(filter, compilers));
    fetcher.objectFetcher.fetch = async request => ({ results: matching(request.filter) });
    fetcher.objectFetcher.fetchCount = async request => matching(request.filter).length;
    fetcher.currentEndIndex = 10;
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [];
    fetcher.baseFilter = { $not: { id: '11' } };
    fetcher.totalFilteredCount = 11;
    selection.isAllSelected.value = true;
    await toggleFirstRows(list, 10);

    async function checkMenu(id: string, action?: string, collapsed = false) {
        const general = (await selection.buildMenuSelection())!;
        let props = { ...general, actions };
        if (!collapsed) {
            await expect.poll(() => find(id)?.querySelector('input')?.checked).toBe(true);
            expect(general.singleSelection && [...general.singleSelection.markedRows.keys()]).toEqual(action ? [id] : undefined);
            find(id)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
            props = present.mock.calls.at(-1)![0].components[0].properties;
        }
        expect(props.selection.markedRowsAreSelected).toBe(false);
        expect(props.selection.markedRows.size).toBe(10);
        const menu = render(TableActionsContextMenu, {
            props,
            global: {
                config: { globalProperties: { $t, STAMHOOFD } as any },
                provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
            },
        });
        await nextTick();
        const titles = [...document.querySelectorAll<HTMLElement>('[data-testid=context-menu-item-title]')];
        const visible = titles.map(title => title.textContent).filter(name => names.includes(name!));
        if (action) {
            expect(visible).toEqual(names);
            if (collapsed) {
                // A new match after opening the menu must not join the single-order action.
                orders.push({ id: '12', group: 6 });
            }
            await userEvent.click(titles.find(title => title.textContent === action)!);
            await expect.poll(() => handled.mock.calls.at(-1)).toEqual([action, [id]]);
        } else {
            expect(visible).toEqual([]);
        }
        await menu.unmount();
        const saved = selection.buildSelectionObject();
        expect(saved.markedRowsAreSelected).toBe(false);
        expect([...saved.markedRows.keys()]).toEqual(orders.slice(0, 10).map(order => order.id));
    }

    await checkMenu('10', 'Open');
    list.list.querySelector('[title="Group 4"]')!.closest('button')!.click();
    expect(onCollapse).toHaveBeenCalledExactlyOnceWith(4, true);
    collapsedKeys.value = [4];
    fetcher.setCollapsedFilter({ $not: { group: 4 } }, { key: 4, start: 8 });
    await expect.poll(() => fetcher.objects.map(order => order.id)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '10']);
    expect(fetcher.totalFilteredCount).toBe(11);
    await checkMenu('10', 'Bewerken');

    list.list.querySelector('[title="Group 5"]')!.closest('button')!.click();
    expect(onCollapse).toHaveBeenLastCalledWith(5, true);
    collapsedKeys.value = [4, 5];
    fetcher.setCollapsedFilter({ $not: { group: { $in: [4, 5] } } }, { key: 5, start: 8 });
    await expect.poll(() => fetcher.objects.map(order => order.id)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
    await checkMenu('10', 'Kopieer', true);
    await checkMenu('10', undefined, true);

    const removed = orders.splice(10);
    const empty = (await selection.buildMenuSelection())!;
    expect(empty.singleSelection).toBeUndefined();
    expect(empty.selection.markedRowsAreSelected).toBe(true);
    expect(empty.selection.markedRows.size).toBe(0);
    orders.push(...removed);

    fetcher.baseFilter = { id: { $in: ['0', '11'] } };
    fetcher.objects = [orders[0], orders[11]];
    fetcher.totalFilteredCount = 2;
    await checkMenu('11', 'Bewerken');
    await checkMenu('11', 'Kopieer');
    fetcher.baseFilter = { id: { $in: ['0', '10', '11'] } };
    fetcher.objects = [orders[0], orders[10], orders[11]];
    fetcher.totalFilteredCount = 3;
    await checkMenu('10');
});

test('exports the filtered orders after manually clearing the last match with a hidden exclusion', async () => {
    const { fetcher, grouping, items, selection, find, rows } = await mountList(3, false, { groupingSupport: 'enabled' });
    const orders = items.slice(0, 3);
    setGroupedSort(fetcher);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    fetcher.totalFilteredCount = orders.length;
    fetcher.objectFetcher.fetch = async request => ({
        results: orders.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)),
    });
    selection.isAllSelected.value = true;
    await afterScroll();
    find('2')!.querySelector('input')!.click();

    fetcher.baseFilter = { id: { $in: ['0', '1'] } };
    fetcher.objects = orders.slice(0, 2);
    fetcher.totalFilteredCount = 2;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    expect(selection.getExpectedSelectionLength()).toBe(1);
    find('1')!.querySelector('input')!.click();

    const exported = vi.fn();
    const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
    const menu = (await selection.buildMenuSelection())!;
    expect(selection.hasSelection.value).toBe(false);
    expect(cancel.isDisabled(selection.hasSelection.value, menu.selection)).toBe(true);
    await cancel.handle(menu.selection);
    expect(cancel.handler).not.toHaveBeenCalled();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith(orders.slice(0, 2), true);

    fetcher.baseFilter = null;
    fetcher.objects = items.slice(0, 4);
    fetcher.totalFilteredCount = 4;
    await afterScroll();
    expect(rows().map(row => row.querySelector('input')?.checked)).toEqual([false, false, false, false]);
    expect(selection.hasSelection.value).toBe(false);
});

test('does not pin a single order when a failed exclusion count hides a second selection', async () => {
    const { fetcher, items, selection, find } = await mountList(3);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    selection.isAllSelected.value = true;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    find('1')!.querySelector('input')!.click();

    // Order 1 no longer matches, and selected order 3 has not loaded yet.
    const count = vi.spyOn(fetcher, 'fetchGroupCount').mockRejectedValue(new Error('Selection count unavailable'));
    fetcher.baseFilter = { id: { $in: ['0', '2', '3'] } };
    fetcher.objects = [items[0], items[2]];
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    expect((await selection.buildMenuSelection())!.singleSelection).toBeUndefined();
});

async function mountSortedOrders(search = '', beforeCount?: (search: string | null, signal?: AbortSignal) => Promise<void>, collapsible = false, selectionMode: 'exclude' | 'select' = 'exclude', versionedColumns = true) {
    let revision = 0;
    const table = await mountList(120);
    const { fetcher, grouping, items, selection, find, viewport, list } = table;
    if (collapsible) {
        table.collapsedKeys.value = [];
    }
    const orders = items.slice(0, 120).reverse().map(item => ({ ...item, group: groupColumn.group!.getKey(item) }));
    const compilers = new Map(privateOrderWithTicketsFilterCompilers);
    compilers.set('group', createInMemoryFilterCompiler('group'));
    const stored: (Item & { group?: unknown })[] = search ? [{ id: '121', group: 60 }, { id: '120', group: 60 }, ...orders] : [...orders, { id: 'hidden' }];
    fetcher.searchQuery = search;
    fetcher.sort = [{ key: groupColumn.id, order: SortItemDirection.ASC }, { key: 'number', order: SortItemDirection.ASC }];
    fetcher.objectFetcher.getBulkSort = sort => sort[0]?.key === groupColumn.id ? sort : undefined;
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    fetcher.baseFilter = search ? null : { $not: { id: 'hidden' } };
    fetcher.totalFilteredCount = orders.length;
    fetcher.totalCount = stored.length;
    const matching = (filter: StamhoofdFilter | null, query: string | null) => (query ? orders : stored).filter(compileToInMemoryFilter(filter, compilers));
    // The orders fetcher shares a version between counts and grouped pages on the same signal.
    const revisions = new WeakMap<AbortSignal, number>();
    function readRevision(signal?: AbortSignal) {
        if (signal && !revisions.has(signal)) {
            revisions.set(signal, revision);
        }
        return signal ? revisions.get(signal) : revision;
    }
    fetcher.objectFetcher.fetchCount = async (request, options) => {
        readRevision(options?.signal);
        if (options?.signal && request.search && request.filter && typeof request.filter === 'object' && !('group' in request.filter)) {
            await beforeCount?.(request.search, options.signal);
        }
        const matches = matching(request.filter, request.search);
        for (const row of matches) {
            options?.onMatch?.(row.id);
        }
        return matches.length;
    };
    fetcher.objectFetcher.fetch = async (request, options) => {
        const matches = matching(request.filter, request.search);
        const cursor = request.pageFilter;
        const offset = cursor && typeof cursor === 'object' && 'id' in cursor ? matches.findIndex(item => item.id === cursor.id) + 1 : 0;
        const results = matches.slice(offset, offset + request.limit);
        const next = offset + results.length < matches.length
            ? new LimitedFilteredRequest({ ...request, pageFilter: { id: results.at(-1)!.id } })
            : undefined;
        const pageRevision = readRevision(options?.signal);
        const versioned = !options?.bulk && ((versionedColumns && !request.pageFilter) || fetcher.objectFetcher.getBulkSort?.(request.sort));
        return { results, next, isCurrent: versioned ? async () => pageRevision === revision : undefined };
    };
    const firstHeading = () => {
        const heading = list.querySelector(collapsible ? 'button[aria-expanded]' : 'h2');
        return [heading?.querySelector('.label')?.textContent, heading?.querySelector('.count')?.textContent];
    };
    await expect.poll(firstHeading).toEqual(['Group 0', '2']);
    selection.isAllSelected.value = selectionMode === 'exclude';
    await toggleFirstRows(table, 119);
    expect(selection.getExpectedSelectionLength()).toBe(selectionMode === 'exclude' ? 1 : 119);
    viewport.scrollTop = 0;
    await afterScroll();
    grouping.value = { column: groupColumn, direction: SortItemDirection.DESC };
    fetcher.currentEndIndex = 9;
    fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }], grouping.value);
    expect(fetcher.objectFetcher.getBulkSort(fetcher.sort)).toEqual(fetcher.sort);
    await expect.poll(firstHeading).toEqual(['Group 59', '2']);
    await expect.poll(() => find('119')?.querySelector('input')?.checked).toBe(selectionMode === 'exclude');
    expect(fetcher.objects).toHaveLength(10);
    expect(fetcher.nextRequest).not.toBeNull();
    function replaceOrder(index: number, id: string) {
        orders[index] = { ...orders[index], id };
        revision++;
    }
    return { fetcher, grouping, selection, find, orders, stored, replaceOrder, actions: table.actions, present: table.present };
}

test('Shift deselection checks the loaded range once with exclusions outside the filter', async () => {
    const size = 300;
    const { fetcher, selection, items } = await mountList(size);
    setGroupedSort(fetcher);
    selection.isAllSelected.value = true;
    const row = (index: number) => {
        const value = new VisibleRow<Item>();
        value.currentIndex = index;
        value.value = fetcher.objects[index];
        return value;
    };
    fetcher.objects = items.slice(size, 2 * size + 1);
    for (let i = 0; i <= size; i++) {
        selection.toggleRow(row(i), false);
    }
    let reads = 0;
    const stored = [...items.slice(0, 2 * size + 1), { id: 'remaining' }];
    fetcher.objectFetcher.fetchCount = async request => stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)).length;
    fetcher.objectFetcher.fetch = async request => ({
        results: stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)),
    });
    fetcher.baseFilter = { id: { $in: items.slice(0, size).map(item => item.id).concat('remaining') } };
    fetcher.objects = items.slice(0, size).map(item => ({
        get id() {
            reads++;
            return item.id;
        },
    }));
    fetcher.totalFilteredCount = size + 1;
    selection.toggleRow(row(0), false);
    const clicked = selection.onClickRow(row(size - 1), new MouseEvent('click', { shiftKey: true }));
    expect(reads).toBeLessThan(10 * size);
    await clicked;
    await expect.poll(() => selection.getExpectedSelectionLength()).toBe(1);
    const remaining = selection.buildSelectionObject();
    expect(remaining.markedRows.size).toBe(2 * size + 1);
    expect(stored.filter(compileToInMemoryFilter(remaining.filter.filter, privateOrderWithTicketsFilterCompilers))).toEqual([{ id: 'remaining' }]);
});

test('reuses confirmed Shift selections across pages until the order version or filter changes', async () => {
    const { fetcher, selection, orders, replaceOrder } = await mountSortedOrders('Peeters', undefined, true, 'select');
    const selected = () => [...selection.buildSelectionObject().markedRows.keys()];
    const original = orders.slice(1).reverse().map(order => order.id);
    await afterScroll();
    expect(selected()).toEqual(original);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount');
    const selectionCounts = () => count.mock.calls.filter(([, options]) => options?.onMatch);
    for (const end of [19, 29]) {
        fetcher.currentEndIndex = end;
        await fetcher.fetchIfNeeded();
        await afterScroll();
        expect(fetcher.objects).toHaveLength(end + 1);
        expect(selected()).toEqual(original);
    }
    expect(selectionCounts()).toHaveLength(0);

    // The total stays the same, but the previously confirmed order on the last page is gone.
    replaceOrder(119, 'new');
    fetcher.currentEndIndex = 39;
    await fetcher.fetchIfNeeded();
    await expect.poll(selected).toEqual(original.slice(1));
    expect(selectionCounts()).toHaveLength(1);

    count.mockClear();
    fetcher.currentEndIndex = 49;
    await fetcher.fetchIfNeeded();
    await afterScroll();
    expect(fetcher.objects).toHaveLength(50);
    expect(selected()).toEqual(original.slice(1));
    expect(selectionCounts()).toHaveLength(0);

    fetcher.setFilter({ $not: { id: '1' } });
    await expect.poll(selected).toEqual(original.slice(2));
    expect(selectionCounts()).toHaveLength(1);
});

test.each(['general', 'context'])('offers single-order actions in the %s menu after sorting 119 exclusions onto multiple pages', async (entry) => {
    let finish!: () => void;
    const delayed = new Promise<void>(resolve => finish = resolve);
    const count = vi.fn(() => delayed);
    const { selection, find, actions, present, orders } = await mountSortedOrders('Peeters', count, entry === 'context');
    expect(count).toHaveBeenCalledOnce();
    const names = ['Open', 'Bewerken', 'Kopieer'];
    const handled = vi.fn();
    for (const name of names) {
        actions.push(new InMemoryTableAction<Item>({
            name, singleSelection: true, allowAutoSelectAll: false, handler: handled,
        }));
    }
    const general = entry === 'general' ? selection.buildMenuSelection() : undefined;
    if (entry === 'context') {
        find('119')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    }
    finish();
    if (entry === 'context') {
        await expect.poll(() => present.mock.calls.length).toBe(1);
    }
    const props = entry === 'context'
        ? present.mock.calls.at(-1)![0].components[0].properties
        : { actions, ...await general };
    const menu = render(TableActionsContextMenu, {
        props,
        global: {
            config: { globalProperties: { $t, STAMHOOFD } as any },
            provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
        },
    });
    await nextTick();
    const titles = [...document.querySelectorAll<HTMLElement>('[data-testid=context-menu-item-title]')];
    expect(titles.map(title => title.textContent)).toEqual(expect.arrayContaining(names));
    expect(count).toHaveBeenCalledOnce();
    expect(selection.getExpectedSelectionLength()).toBe(1);
    expect(props.selection.markedRowsAreSelected).toBe(false);
    expect(props.selection.markedRows.size).toBe(119);
    await userEvent.click(titles.find(title => title.textContent === 'Open')!);
    await expect.poll(() => handled.mock.calls).toEqual([[[orders[0]], true]]);
    await menu.unmount();
});

test.each([
    { entry: 'general', layout: 'grouped' },
    { entry: 'context', layout: 'grouped' },
    { entry: 'general', layout: 'columns' },
    { entry: 'context', layout: 'columns' },
    { entry: 'general', layout: 'regrouped' },
    { entry: 'context', layout: 'regrouped' },
    { entry: 'general', layout: 'unloaded' },
    { entry: 'context', layout: 'unloaded' },
])('offers single-order actions in the $entry menu after refreshing 119 exclusions across pages ($layout)', async ({ entry, layout }) => {
    const { fetcher, grouping, selection, find, actions, present, orders } = await mountSortedOrders('Peeters');
    expect(selection.getExpectedSelectionLength()).toBe(1);
    const other = find('118')!.querySelector('input')!;
    other.click();
    await nextTick();
    expect.soft(selection.getExpectedSelectionLength()).toBe(2);
    expect((await selection.buildMenuSelection())!.singleSelection).toBeUndefined();
    other.click();
    await nextTick();
    expect(fetcher.objects).toHaveLength(10);
    expect(selection.getExpectedSelectionLength()).toBe(1);

    const remaining = orders[0];
    const fetch = vi.spyOn(fetcher.objectFetcher, 'fetch');
    if (layout === 'unloaded') {
        orders.reverse();
        grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
        fetcher.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping.value);
        await expect.poll(() => fetcher.objects[0]?.id).toBe('0');
        fetcher.currentEndIndex = 19;
        await fetcher.fetchIfNeeded();
        await nextTick();
        expect(fetcher.objects).toHaveLength(20);
        expect(fetcher.objects.some(row => row.id === remaining.id)).toBe(false);
    } else if (layout !== 'grouped') {
        grouping.value = null;
        fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }]);
        await expect.poll(() => fetcher.objects[0]?.id).toBe('119');
        if (layout === 'regrouped') {
            grouping.value = { column: groupColumn, direction: SortItemDirection.DESC };
            fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }], grouping.value);
            await expect.poll(() => fetcher.objects[0]?.id).toBe('119');
        }
    }
    if (layout !== 'unloaded') {
        fetcher.reset(true, true);
        await expect.poll(() => find('119')?.querySelector('input')?.checked).toBe(true);
        await expect.poll(() => selection.getExpectedSelectionLength()).toBe(1);
        expect(fetcher.objects).toHaveLength(10);
    }
    expect(fetcher.nextRequest).not.toBeNull();

    const names = ['Open', 'Bewerken', 'Kopieer'];
    const handled = vi.fn();
    for (const name of names) {
        actions.push(new InMemoryTableAction<Item>({
            name, singleSelection: true, allowAutoSelectAll: false, handler: handled,
        }));
    }
    if (entry === 'context' && layout === 'unloaded') {
        // The row that initiated the menu is no longer on the loaded page after sorting.
        const row = new VisibleRow<Item>();
        row.value = remaining;
        row.cachedSelectionValue = true;
        await selection.onRightClickRow(row, new MouseEvent('contextmenu'));
    } else if (entry === 'context') {
        find('119')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        await expect.poll(() => present.mock.calls.length).toBe(1);
    }
    const props = entry === 'context'
        ? present.mock.calls.at(-1)![0].components[0].properties
        : { actions, ...await selection.buildMenuSelection() };
    if (layout === 'unloaded') {
        const lookups = fetch.mock.calls.filter(([, options]) => options?.bulk);
        expect(lookups).toHaveLength(1);
        expect(lookups[0][0]).toMatchObject({
            search: 'Peeters', limit: 2, filter: { $not: { id: { $in: orders.slice(0, 119).map(order => order.id) } } },
        });
    }
    const menu = render(TableActionsContextMenu, {
        props,
        global: {
            config: { globalProperties: { $t, STAMHOOFD } as any },
            provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
        },
    });
    await nextTick();
    const titles = [...document.querySelectorAll<HTMLElement>('[data-testid=context-menu-item-title]')];
    expect(titles.map(title => title.textContent)).toEqual(expect.arrayContaining(names));
    expect(selection.getExpectedSelectionLength()).toBe(1);
    expect(props.selection.markedRowsAreSelected).toBe(false);
    expect(props.selection.markedRows.size).toBe(119);
    await userEvent.click(titles.find(title => title.textContent === 'Open')!);
    await expect.poll(() => handled.mock.calls).toEqual([[[remaining], true]]);
    await menu.unmount();
});

test.each(['refresh', 'sort', 'regroup', 'regroup without column version'])('recounts grouped exclusions after replacing an excluded order beyond the first page (%s)', async (change) => {
    const { fetcher, grouping, selection, orders, find, replaceOrder } = await mountSortedOrders('Peeters', undefined, false, 'exclude', change !== 'regroup without column version');
    if (change.startsWith('regroup')) {
        grouping.value = null;
        fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }]);
        await expect.poll(() => fetcher.objects[0]?.id).toBe('119');
        expect(selection.getExpectedSelectionLength()).toBe(1);
    }
    replaceOrder(119, 'new');
    if (change !== 'refresh') {
        grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
        fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }], grouping.value);
    } else {
        fetcher.reset(true, true);
    }
    await expect.poll(() => find('119')?.querySelector('input')?.checked).toBe(true);
    await expect.poll(() => selection.getExpectedSelectionLength()).toBe(2);
    expect(fetcher.totalFilteredCount).toBe(120);
    expect(fetcher.objects).toHaveLength(10);
    const menu = (await selection.buildMenuSelection())!;
    expect(menu.singleSelection).toBeUndefined();
    expect(menu.selection.markedRows.size).toBe(119);
    const handler = vi.fn();
    await new InMemoryTableAction<Item>({ handler }).handle(menu.selection);
    expect(handler).toHaveBeenCalledExactlyOnceWith([orders[0], orders[119]], true);
});

test('clears the last grouped selection on the first page after sorting 120 orders again', async () => {
    const { fetcher, selection, find, orders, stored } = await mountSortedOrders();
    find('119')!.querySelector('input')!.click();
    await afterScroll();

    const menu = (await selection.buildMenuSelection())!;
    expect(selection.hasSelection.value).toBe(false);
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith(orders, true);
    const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
    expect(cancel.isDisabled(selection.hasSelection.value, menu.selection)).toBe(true);
    stored.unshift({ id: '120' });
    await cancel.handle(menu.selection);
    expect(cancel.handler).not.toHaveBeenCalled();
    fetcher.objects = stored.slice(0, 10);
    fetcher.totalFilteredCount = 121;
    await expect.poll(() => find('120')?.querySelector('input')?.checked).toBe(false);
    expect(selection.hasSelection.value).toBe(false);
});

test.each([
    'known total', 'unknown total', 'failed count', 'new choice', 'deleted exclusion',
    'replaced exclusion', 'replaced exclusion before clearing search', 'replaced exclusion in columns',
])('keeps the last exclusion tied to the original search (%s)', async (scenario) => {
    let finish!: () => void;
    const delayed = new Promise<void>(resolve => finish = resolve);
    const count = vi.fn(async (_search: string | null, _signal?: AbortSignal) => {
        await delayed;
        if (scenario === 'failed count') {
            throw new Error('Count unavailable');
        }
    });
    const unknownTotal = scenario === 'unknown total';
    const { fetcher, grouping, selection, find, stored, orders, replaceOrder } = await mountSortedOrders('Peeters', unknownTotal ? undefined : count);
    if (scenario === 'replaced exclusion in columns') {
        expect(count).toHaveBeenCalledOnce();
        const previous = count.mock.calls[0][1]!;
        count.mockClear();
        grouping.value = null;
        fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }]);
        await expect.poll(() => find('119')?.querySelector('input')?.checked).toBe(true);
        expect(previous.aborted).toBe(true);
        expect(fetcher.objects).toHaveLength(10);
        expect(selection.getExpectedSelectionLength()).toBe(1);
    }
    if (unknownTotal) {
        const originalCount = fetcher.objectFetcher.fetchCount;
        vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockImplementationOnce(async (request, options) => {
            await count(request.search, options?.signal);
            return originalCount(request, options);
        });
        fetcher.totalFilteredCount = null;
    } else {
        expect(count).toHaveBeenCalledOnce();
    }
    find('119')!.querySelector('input')!.click();
    expect(count).toHaveBeenCalledOnce();
    expect(count.mock.calls[0][0]).toBe('Peeters');
    const replaced = scenario.startsWith('replaced exclusion');
    if (scenario === 'deleted exclusion') {
        expect(orders.pop()?.id).toBe('0');
        expect(stored.pop()?.id).toBe('0');
        fetcher.totalCount = stored.length;
    } else if (replaced) {
        replaceOrder(119, 'new');
        stored[stored.length - 1] = orders[119];
    }
    const clearSearch = scenario !== 'replaced exclusion' && scenario !== 'replaced exclusion in columns';
    if (clearSearch) {
        fetcher.setSearchQuery('');
        await expect.poll(() => find('121')?.querySelector('input')?.checked).toBe(false);
    }
    expect(count.mock.calls[0][1]?.aborted).toBe(false);
    const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
    const checkDisabled = async () => {
        const current = selection.buildSelectionObject();
        expect(selection.hasSelection.value).toBe(false);
        expect(cancel.isDisabled(selection.hasSelection.value, current)).toBe(true);
        await cancel.handle(current);
        expect(cancel.handler).not.toHaveBeenCalled();
    };
    await checkDisabled();
    const verify = vi.spyOn(fetcher.objectFetcher, 'fetch');
    const pending = selection.buildMenuSelection();
    if (scenario === 'new choice') {
        find('121')!.querySelector('input')!.click();
        expect(count.mock.calls[0][1]?.aborted).toBe(true);
    }
    finish();
    await afterScroll();
    const menu = await pending;
    if (replaced) {
        expect(verify).not.toHaveBeenCalled();
        expect(count).toHaveBeenCalledOnce();
    } else if (scenario === 'deleted exclusion') {
        expect(verify).toHaveBeenCalledOnce();
        expect(verify.mock.calls[0][0].search).toBe('Peeters');
        expect(count).toHaveBeenCalledOnce();
    }
    const current = selection.buildSelectionObject();
    if (scenario === 'new choice') {
        expect(menu).toBeUndefined();
        await cancel.handle(current);
        expect(cancel.handler).toHaveBeenCalledExactlyOnceWith([stored[0]], true);
        return;
    }
    await checkDisabled();
    expect(menu?.selection.markedRowsAreSelected).toBe(current.markedRowsAreSelected);
    expect(find(clearSearch ? '120' : '119')!.querySelector('input')!.checked).toBe(false);
    if (scenario === 'failed count' || replaced) {
        expect(current.markedRowsAreSelected).toBe(true);
        expect(current.markedRows.size).toBe(0);
        return;
    }
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu!.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith(stored, true);
});

test.each(['before', 'after', 'stale'])('checks the original exclusions when search changes without a total (%s)', async (timing) => {
    const { fetcher, selection, find, items } = await mountList(3);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    selection.isAllSelected.value = true;
    await afterScroll();
    fetcher.totalFilteredCount = null;
    fetcher.objects = [items[0]];
    fetcher.searchQuery = 'Peeters';
    const current = vi.fn(async () => timing !== 'stale');
    vi.spyOn(fetcher, 'firstPageVersionCheck', 'get').mockReturnValue(current);
    let finish!: () => void;
    const delayed = new Promise<void>(resolve => finish = resolve);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockImplementation(async (request) => {
        await delayed;
        return items.slice(0, 3).filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)).length;
    });
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    expect(selection.hasSelection.value).toBe(false);
    if (timing === 'after') {
        finish();
        await afterScroll();
    }
    fetcher.currentEndIndex = -1;
    fetcher.setSearchQuery('');
    fetcher.objects = items.slice(0, 3);
    fetcher.totalFilteredCount = 3;
    finish();
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    expect(count.mock.calls[0][0].search).toBe('Peeters');
    expect.soft(current).toHaveBeenCalled();
    expect(selection.hasSelection.value).toBe(timing !== 'stale');
    if (timing !== 'stale') {
        const data = selection.buildSelectionObject();
        expect(data.markedRowsAreSelected).toBe(false);
        expect([...data.markedRows.keys()]).toEqual(['0']);
        expect(data.filter.search).toBe('');
    }
});

test.each(['remaining order', 'menu after verification', 'new choice', 'failed count', 'new order'])('checks a potentially empty partial selection without expanding it (%s)', async (scenario) => {
    const { fetcher, selection, find, items } = await mountList(3);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    selection.isAllSelected.value = true;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    const stored = items.slice(0, 3);
    const matching = (filter: StamhoofdFilter) => stored.filter(compileToInMemoryFilter(filter, privateOrderWithTicketsFilterCompilers));
    const fetch = vi.spyOn(fetcher.objectFetcher, 'fetch').mockImplementation(async request => ({ results: matching(request.filter) }));
    let finish!: () => void;
    const delayed = new Promise<void>(resolve => finish = resolve);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockImplementation(async (request) => {
        await delayed;
        if (scenario === 'failed count') {
            throw new Error('Count unavailable');
        }
        return matching(request.filter).length;
    });
    fetcher.objects = [items[1]];
    fetcher.totalFilteredCount = 2;
    const hasRemainingOrder = scenario === 'remaining order' || scenario === 'menu after verification';
    fetcher.baseFilter = hasRemainingOrder ? { id: { $in: ['1', '2'] } } : { $not: { id: '2' } };
    fetcher.searchQuery = 'Peeters';
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    expect(count.mock.calls[0][0].filter).toEqual({ $and: [fetcher.baseFilter, { id: { $in: ['0'] } }] });
    find('1')!.querySelector('input')!.click();
    await nextTick();
    expect(count).toHaveBeenCalledOnce();
    expect(count.mock.calls[0][0].search).toBe('Peeters');
    expect(selection.hasSelection.value).toBe(false);
    const pending = scenario === 'menu after verification' ? undefined : selection.buildMenuSelection();
    if (scenario === 'new choice') {
        find('1')!.querySelector('input')!.click();
    } else if (scenario === 'new order' || scenario === 'failed count') {
        stored.push(items[3]);
        fetcher.totalFilteredCount = 3;
        expect(selection.hasSelection.value).toBe(false);
    }
    finish();
    await afterScroll();
    expect(count).toHaveBeenCalledOnce();
    const menu = await (pending ?? selection.buildMenuSelection());
    expect(fetch).toHaveBeenCalledTimes(hasRemainingOrder ? 1 : 0);
    const current = selection.buildSelectionObject();
    if (scenario === 'failed count') {
        expect(current.markedRowsAreSelected).toBe(true);
        expect(current.markedRows.size).toBe(0);
        expect(menu?.selection.markedRowsAreSelected).toBe(true);
        expect(selection.hasSelection.value).toBe(false);
    } else if (scenario === 'new order') {
        expect(current.markedRowsAreSelected).toBeNull();
        expect(menu?.selection.markedRowsAreSelected).toBeNull();
        expect(selection.hasSelection.value).toBe(false);
        const exported = vi.fn();
        await new InMemoryTableAction<Item>({ handler: exported }).handle(menu!.selection);
        expect(exported).toHaveBeenCalledExactlyOnceWith([items[0], items[1], items[3]], true);
    } else if (scenario === 'new choice') {
        expect(menu).toBeUndefined();
        expect(current.markedRowsAreSelected).toBe(false);
        expect([...current.markedRows.keys()]).toEqual(['0']);
    } else {
        expect(current.markedRowsAreSelected).toBe(false);
        expect(menu?.selection.markedRowsAreSelected).toBe(false);
        expect([...current.markedRows.keys()]).toEqual(['0', '1']);
        expect([...menu!.singleSelection!.markedRows.keys()]).toEqual(['2']);
        if (scenario === 'menu after verification') {
            stored.push(items[3]);
            fetcher.baseFilter = { id: { $in: ['1', '3'] } };
            await nextTick();
            const updated = await selection.buildMenuSelection();
            expect([...updated!.singleSelection!.markedRows.keys()]).toEqual(['3']);
            expect(fetch).toHaveBeenCalledTimes(2);
        }
    }
});

test.each(['delayed', 'failed'])('blocks status changes when a partial filter may match only exclusions (%s count)', async (scenario) => {
    const { fetcher, selection, find, items } = await mountList(3);
    setGroupedSort(fetcher);
    const stored = items.slice(0, 3);
    fetcher.totalFilteredCount = stored.length;
    selection.isAllSelected.value = true;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    find('1')!.querySelector('input')!.click();

    let finish!: () => void;
    const delayed = new Promise<void>(resolve => finish = resolve);
    const matching = (request: CountFilteredRequest) => stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers));
    fetcher.objectFetcher.fetch = async request => ({ results: matching(request) });
    fetcher.objectFetcher.fetchCount = async request => matching(request).length;
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockImplementationOnce(async (request) => {
        const exclusions = matching(request).length;
        await delayed;
        if (scenario === 'failed') {
            throw new Error('Count unavailable');
        }
        return exclusions;
    });
    fetcher.baseFilter = { $not: { id: '2' } };
    fetcher.totalFilteredCount = 2;
    fetcher.objects = [items[0]];
    await nextTick();
    expect(count).toHaveBeenCalledOnce();
    const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
    const pending = Promise.resolve(selection.buildMenuSelection());
    const opened = vi.fn();
    void pending.then(opened);
    await afterScroll();
    expect(opened).not.toHaveBeenCalled();
    expect(selection.getExpectedSelectionLength()).toBe(0);

    finish();
    const menu = (await pending)!;
    expect(selection.hasSelection.value).toBe(false);
    expect(menu.selection.markedRowsAreSelected).toBe(true);
    expect(menu.selection.markedRows.size).toBe(0);
    expect(cancel.isDisabled(selection.hasSelection.value, menu.selection)).toBe(true);

    stored.push(items[3]);
    const reopened = (await selection.buildMenuSelection())!;
    expect(count).toHaveBeenCalledOnce();
    await cancel.handle(menu.selection);
    await cancel.handle(reopened.selection);
    expect(cancel.handler).not.toHaveBeenCalled();

    fetcher.baseFilter = null;
    fetcher.objects = stored;
    fetcher.totalFilteredCount = stored.length;
    await nextTick();
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual(['0', '1']);
    expect(selection.getExpectedSelectionLength()).toBe(2);
});

test('offers deselect all after a partial search hides the only exclusion and restores it on widening', async () => {
    const orders = Array.from({ length: 121 }, (_, i) => ({ id: String(i) }));
    const matches = (request: CountFilteredRequest) => (request.search ? orders.slice(1) : orders)
        .filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers));
    const present = vi.fn();
    const table = reactive(new TableObjectFetcher<Item>({
        objectFetcher: {
            getBulkSort: sort => sort,
            fetchCount: async request => matches(request).length,
            fetch: async (request) => {
                const rows = matches(request);
                const results = rows.slice(0, request.limit);
                return { results, next: rows.length > results.length ? new LimitedFilteredRequest({ ...request }) : undefined };
            },
        },
    })) as unknown as TableObjectFetcher<Item>;
    vi.spyOn(table, 'setVisible').mockImplementation(() => {});
    table.currentEndIndex = 9;
    render(ModernTableView<Item>, {
        props: { title: 'Orders', allColumns: [groupColumn], tableObjectFetcher: table, columnConfigurationId: crypto.randomUUID() },
        slots: { 'list-row': ({ row }: { row: Item }) => [h('span', row.id)] },
        global: {
            provide: {
                $context: { platform: { config: { featureFlags: ['table-list-view'] } }, organization: null },
                navigation_currentComponent: new ComponentWithProperties(ModernTableView<Item>, {}),
                reactive_navigation_present: present,
            },
            config: { globalProperties: { $t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const openMenu = async () => {
        present.mockClear();
        document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!.click();
        await expect.poll(() => present.mock.calls.length).toBe(1);
        return present.mock.calls[0][0].components[0].properties;
    };
    const first = () => document.querySelector<HTMLInputElement>('[data-testid=table-row] input');
    await expect.poll(() => table.objects.length).toBe(10);
    const all = await openMenu();
    await all.actions.find((action: TableAction<Item>) => action.name === $t('%eH')).handle(all.selection);
    await expect.poll(() => first()?.checked).toBe(true);
    first()!.click();
    const search = document.querySelector<HTMLInputElement>('[data-testid=search-input]')!;
    await userEvent.fill(search, 'Peeters');
    await expect.poll(() => table.totalFilteredCount).toBe(120);
    await expect.poll(() => first()?.checked).toBe(true);
    expect(table.objects.length).toBeLessThan(120);
    const filtered = await openMenu();
    expect(filtered.actions.map((action: TableAction<Item>) => action.name)).toContain($t('%126'));
    expect([...filtered.selection.markedRows.keys()]).toEqual(['0']);
    await userEvent.fill(search, '');
    await expect.poll(() => table.totalFilteredCount).toBe(121);
    await expect.poll(() => first()?.checked).toBe(false);
    const restored = await openMenu();
    expect(restored.actions.map((action: TableAction<Item>) => action.name)).toContain($t('%eH'));
    expect([...restored.selection.markedRows.keys()]).toEqual(['0']);
});

test('only ignores a hidden exclusion once all distinct grouped rows have loaded', async () => {
    const { fetcher, grouping, items, selection, find } = await mountList(3);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    selection.isAllSelected.value = true;
    await afterScroll();
    find('2')!.querySelector('input')!.click();

    fetcher.baseFilter = { id: { $in: ['0', '1'] } };
    fetcher.totalFilteredCount = 2;
    fetcher.objects = [items[0]];
    expect(selection.isAllSelected.value).toBe(false);
    fetcher.objects = [items[0], items[0]];
    expect(selection.isAllSelected.value).toBe(false);
    fetcher.objects = items.slice(0, 2);
    expect(selection.isAllSelected.value).toBe(true);

    fetcher.baseFilter = null;
    fetcher.totalFilteredCount = 3;
    fetcher.objects = items.slice(0, 3);
    expect(selection.isAllSelected.value).toBe(false);
    expect(selection.getExpectedSelectionLength()).toBe(2);
});

test.each([
    { columns: false, selectBeforeGrouping: false },
    { columns: true, selectBeforeGrouping: false },
    { columns: true, selectBeforeGrouping: true },
])('keeps grouped exclusions when filtering (columns: $columns, select before grouping: $selectBeforeGrouping)', async ({ columns, selectBeforeGrouping }) => {
    const { fetcher, grouping, items, selection, find } = await mountList(3);
    const orders = items.slice(0, 3);
    if (selectBeforeGrouping) {
        selection.isAllSelected.value = true;
    }
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    fetcher.objectFetcher.fetch = async (request) => {
        const matches = compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers);
        return { results: orders.filter(order => matches(order)) };
    };
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    if (!selectBeforeGrouping) {
        selection.isAllSelected.value = true;
    }
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    find('2')!.querySelector('input')!.click();
    const handler = vi.fn();
    const action = new InMemoryTableAction<Item>({ handler });

    fetcher.baseFilter = { id: { $in: ['0', '1'] } };
    fetcher.objects = orders.slice(0, 2);
    fetcher.totalFilteredCount = 2;
    await afterScroll();
    if (columns) {
        grouping.value = null;
        fetcher.sort = [{ key: 'number', order: SortItemDirection.ASC }];
        await afterScroll();
    }
    expect(find('0')!.querySelector('input')!.checked).toBe(false);
    await action.handle(selection.buildSelectionObject());
    expect(handler).toHaveBeenCalledExactlyOnceWith([orders[1]], true);
    expect(selection.hasSelection.value).toBe(true);
    expect(selection.getExpectedSelectionLength()).toBe(1);

    fetcher.baseFilter = { id: '0' };
    fetcher.objects = orders.slice(0, 1);
    fetcher.totalFilteredCount = 1;
    await action.handle(selection.buildSelectionObject());
    expect(handler).toHaveBeenCalledOnce();
    expect(selection.getExpectedSelectionLength()).toBe(0);
});

test('counts explicit selections against the full search while a matching group is collapsed', async () => {
    const { fetcher, grouping, items, selection, find, collapsedKeys } = await mountList(2);
    const orders = items.slice(0, 2);
    fetcher.totalCount = 2;
    fetcher.totalFilteredCount = 2;
    setGroupedSort(fetcher);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [];
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    expect(selection.getExpectedSelectionLength()).toBe(1);

    collapsedKeys.value = [0];
    fetcher.objects = [];
    fetcher.totalFilteredCount = 1;
    const count = vi.spyOn(fetcher, 'fetchGroupCount').mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    fetcher.searchQuery = 'Bob';
    await afterScroll();
    expect(selection.hasSelection.value).toBe(false);
    expect(selection.getExpectedSelectionLength()).toBe(0);
    expect(selection.isAllSelected.value).toBe(false);
    expect(selection.buildSelectionObject().markedRows.size).toBe(0);
    fetcher.searchQuery = 'Anne';
    await afterScroll();
    expect(selection.hasSelection.value).toBe(true);
    expect(selection.getExpectedSelectionLength()).toBe(1);
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual(['0']);
    expect(count).toHaveBeenCalledWith({ id: { $in: [orders[0].id] } }, expect.any(AbortSignal), expect.any(Function));
});

test.each(['late', 'failed'])('does not expose filtered orders in columns while the selection count is %s', async (outcome) => {
    const { fetcher, selection, find, collapsedKeys } = await mountList(2);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 2;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    vi.spyOn(fetcher, 'fetchGroupCount').mockImplementation(async () => {
        await pending;
        if (outcome === 'failed') {
            throw new Error('Selection count unavailable');
        }
        return 0;
    });
    fetcher.objectFetcher.fetchCount = async () => 0;
    fetcher.objectFetcher.fetch = async () => ({ results: [] });
    collapsedKeys.value = [0];
    fetcher.objects = [];
    fetcher.totalFilteredCount = 1;
    fetcher.searchQuery = 'Bob';
    fetcher.sort = [{ key: 'number', order: SortItemDirection.ASC }];
    await afterScroll();
    if (outcome === 'failed') {
        release();
        await afterScroll();
    }
    const menu = selection.buildSelectionObject();
    const handler = vi.fn();
    const action = new InMemoryTableAction<Item>({ handler });
    await action.handle(menu);
    expect(handler).not.toHaveBeenCalled();
    expect(menu.markedRows.size).toBe(0);
    expect(selection.hasSelection.value).toBe(false);
    release();
    await afterScroll();
});

test('keeps a selection found on a later page after a failed count and a subsequent collapse', async () => {
    const { fetcher, selection, find, collapsedKeys, items, grouping, list } = await mountList(4);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 4;
    await afterScroll();
    find('3')!.querySelector('input')!.click();
    const count = vi.spyOn(fetcher, 'fetchGroupCount').mockRejectedValue(new Error('Selection count unavailable'));
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [];
    fetcher.objects = items.slice(0, 2);
    fetcher.totalFilteredCount = 5;
    fetcher.searchQuery = 'Anne';
    await afterScroll();
    expect(count).toHaveBeenCalled();
    expect(selection.hasSelection.value).toBe(false);
    fetcher.objects.push(items[2], items[3]);
    await afterScroll();
    expect(find('3')!.querySelector('input')!.checked).toBe(true);
    list.querySelector('[title="Group 1"]')!.closest('button')!.click();
    collapsedKeys.value = [1];
    fetcher.objects = items.slice(0, 2);
    await afterScroll();
    expect(find('3')).toBeUndefined();
    fetcher.objectFetcher.fetch = async request => ({
        results: items.slice(0, 5).filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)),
    });
    const handler = vi.fn();
    const menu = (await selection.buildMenuSelection())!;
    await new InMemoryTableAction<Item>({ handler }).handle(menu.selection);
    expect(handler).toHaveBeenCalledExactlyOnceWith([items[3]], true);
});

test('confirms loaded selections after the selection count fails on a partial search', async () => {
    const { fetcher, selection, find, collapsedKeys, items, grouping, list, onCollapse } = await mountList(4);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 4;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    find('3')!.querySelector('input')!.click();

    vi.spyOn(fetcher, 'fetchGroupCount').mockRejectedValue(new Error('Selection count unavailable'));
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [1];
    fetcher.objects = items.slice(0, 2);
    fetcher.totalFilteredCount = 3;
    fetcher.searchQuery = 'Anne';
    await afterScroll();
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual(['0']);

    const first = find('0')!.querySelector('input')!;
    first.click();
    first.click();
    find('1')!.querySelector('input')!.click();
    await afterScroll();
    const matches = items.slice(0, 3);
    fetcher.objectFetcher.fetch = async (request) => {
        const selected = compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers);
        return { results: matches.filter(item => selected(item)) };
    };
    const header = list.querySelector<HTMLButtonElement>('button[aria-expanded=true]')!;
    header.click();
    expect(onCollapse).toHaveBeenCalledExactlyOnceWith(0, true);
    collapsedKeys.value = [0, 1];
    fetcher.objects = [];
    await afterScroll();
    expect(find('0')).toBeUndefined();
    const handler = vi.fn();
    const menu = selection.buildSelectionObject();
    expect([...menu.markedRows.keys()]).toEqual(['0', '1']);
    await new InMemoryTableAction<Item>({ handler }).handle(menu);
    expect(handler).toHaveBeenCalledExactlyOnceWith(matches.slice(0, 2), true);
});

test('excludes only matching exceptions from select all while groups are collapsed', async () => {
    const { fetcher, selection, find, collapsedKeys } = await mountList(2);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 2;
    selection.isAllSelected.value = true;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    collapsedKeys.value = [0];
    fetcher.objects = [];
    fetcher.totalFilteredCount = 1;
    fetcher.objectFetcher.fetchCount = async request => request.search ? 0 : 1;
    fetcher.searchQuery = 'Bob';
    await afterScroll();
    expect(selection.isAllSelected.value).toBe(true);
    expect(selection.getExpectedSelectionLength()).toBe(1);
    fetcher.searchQuery = '';
    fetcher.totalFilteredCount = 2;
    await afterScroll();
    expect(selection.isAllSelected.value).toBe(false);
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual(['0']);
});

test('debounces selection counts until the last search term is ready', async () => {
    const { fetcher, selection, find } = await mountList(2);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 2;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    const searches: string[] = [];
    vi.spyOn(fetcher, 'fetchGroupCount').mockImplementation(async () => {
        searches.push(fetcher.searchQuery);
        return 1;
    });

    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        for (const search of ['A', 'An', 'Ann', 'Anne']) {
            fetcher.setSearchQuery(search);
            await nextTick();
            await vi.advanceTimersByTimeAsync(100);
        }
        expect(searches).toEqual([]);
        expect(selection.buildSelectionObject().markedRows.size).toBe(0);
        await vi.advanceTimersByTimeAsync(399);
        expect(searches).toEqual([]);
        await vi.advanceTimersByTimeAsync(10);
        expect(searches).toEqual(['Anne']);
        expect(selection.buildSelectionObject().markedRows.size).toBe(1);
    } finally {
        vi.useRealTimers();
    }
});

test('offers single-order actions for the only matching hidden selection', async () => {
    const { fetcher, selection, find, collapsedKeys } = await mountList(2);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 2;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    find('1')!.querySelector('input')!.click();
    collapsedKeys.value = [0];
    fetcher.objects = [];
    fetcher.totalFilteredCount = 1;
    fetcher.objectFetcher.fetchCount = async (_, options) => {
        options?.onMatch?.('1');
        return 1;
    };
    fetcher.searchQuery = 'Bob';
    await afterScroll();
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual(['1']);
    expect(selection.getExpectedSelectionLength()).toBe(1);
});

async function mountOrderGroups(count = 2) {
    const table = await mountList(count, false, { groupingSupport: 'enabled' });
    const { fetcher, grouping, items, collapsedKeys, list, onCollapse } = table;
    const orders = Array.from({ length: count }, (_, group) => ({ ...items[group * 2], group }));
    const compilers = new Map(privateOrderWithTicketsFilterCompilers);
    compilers.set('group', createInMemoryFilterCompiler('group'));
    const matching = (filter: StamhoofdFilter) => orders.filter(compileToInMemoryFilter(filter, compilers));
    fetcher.objectFetcher.fetch = async request => ({ results: matching(request.filter) });
    fetcher.objectFetcher.fetchCount = async request => matching(request.filter).length;
    fetcher.objects = orders;
    fetcher.totalCount = orders.length;
    fetcher.totalFilteredCount = orders.length;
    fetcher.currentEndIndex = count - 1;
    setGroupedSort(fetcher);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [];
    await afterScroll();
    async function collapseSecondGroup() {
        list.querySelector('[title="Group 1"]')!.closest('button')!.click();
        expect(onCollapse).toHaveBeenCalledExactlyOnceWith(1, true);
        collapsedKeys.value = [1];
        fetcher.setCollapsedFilter({ $not: { group: 1 } }, { key: 1, start: 1 });
        await afterScroll();
        expect(fetcher.objects).toEqual(orders.filter(order => order.group !== 1));
        expect(fetcher.totalFilteredCount).toBe(count);
    }
    return { ...table, orders, collapseSecondGroup };
}

test.each([false, true])('checks the page version when an order moves between two collapsed groups (changed: %s)', async (changed) => {
    const { fetcher, selection, orders, collapsedKeys, collapseSecondGroup } = await mountOrderGroups(4);
    await collapseSecondGroup();
    collapsedKeys.value = [1, 2];
    fetcher.setCollapsedFilter({ $not: { group: { $in: [1, 2] } } });
    await expect.poll(() => fetcher.objects.map(item => item.id)).toEqual(['0', '6']);
    const current = vi.fn(async () => !changed);
    vi.spyOn(fetcher, 'firstPageVersionCheck', 'get').mockReturnValue(current);
    const menu = (await selection.buildMenuSelection())!;
    if (changed) {
        orders[1] = { ...orders[1], group: 2 };
    }
    const reset = vi.spyOn(fetcher, 'reset');
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith(orders, true);
    expect(reset).toHaveBeenCalledTimes(changed ? 1 : 0);
});

test.each([false, true])('refreshes after a collapsed order moves behind the last loaded row (excluded: %s)', async (excluded) => {
    const { fetcher, selection, orders, find, collapseSecondGroup } = await mountOrderGroups(4);
    if (excluded) {
        selection.isAllSelected.value = true;
        await nextTick();
        find(orders[0].id)!.querySelector('input')!.click();
    }
    await collapseSecondGroup();
    expect(fetcher.nextRequest).toBeNull();
    const [hidden] = orders.splice(1, 1);
    orders.push({ ...hidden, group: 4 });
    const reset = vi.spyOn(fetcher, 'reset');
    const exported = vi.fn();
    const menu = (await selection.buildMenuSelection())!;
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith(excluded ? orders.slice(1) : orders, true);
    expect(reset).toHaveBeenCalledOnce();
    await expect.poll(() => fetcher.objects.map(item => item.id)).toEqual(orders.map(item => item.id));
});

test.each([false, true])('exports a collapsed group without resetting unchanged rows (excluded: %s)', async (excluded) => {
    const { fetcher, selection, orders, find, collapseSecondGroup } = await mountOrderGroups(4);
    if (excluded) {
        selection.isAllSelected.value = true;
        await nextTick();
        find(orders[0].id)!.querySelector('input')!.click();
    }
    await collapseSecondGroup();
    const reset = vi.spyOn(fetcher, 'reset');
    const exported = vi.fn();
    const menu = (await selection.buildMenuSelection())!;
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith(excluded ? orders.slice(1) : orders, true);
    expect(reset).not.toHaveBeenCalled();
});

test.each(['added before verification', 'deselect visible', 'three hidden matches'])('checks the original selection after a failed exclusion count (%s)', async (scenario) => {
    const { fetcher, selection, items, find, collapsedKeys, grouping } = await mountList(6);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 6;
    selection.isAllSelected.value = true;
    await afterScroll();
    for (const id of ['0', '1', '2']) {
        find(id)!.querySelector('input')!.click();
    }
    const original = scenario === 'added before verification' ? items.slice(0, 3) : items.slice(3, 6);
    const matches = [...original];
    const current = vi.fn(async () => matches.length === original.length);
    vi.spyOn(fetcher, 'firstPageVersionCheck', 'get').mockReturnValue(current);
    vi.spyOn(fetcher, 'fetchGroupCount').mockRejectedValue(new Error('Selection count unavailable'));
    fetcher.objectFetcher.fetch = async (request) => {
        const results = matches.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers));
        const next = results.length > request.limit ? new LimitedFilteredRequest({ ...request, pageFilter: { id: results[request.limit - 1].id } }) : undefined;
        return { results: results.slice(0, request.limit), next, isCurrent: async () => true };
    };
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = scenario === 'deselect visible' ? [2] : [0, 1, 2];
    fetcher.objects = scenario === 'deselect visible' ? [items[3]] : [];
    fetcher.totalFilteredCount = 3;
    fetcher.searchQuery = 'Anne';
    await afterScroll();
    if (scenario === 'added before verification') {
        matches.push(items[6]);
        const menu = await selection.buildMenuSelection();
        expect(current).toHaveBeenCalled();
        expect(menu?.actions?.map(action => action.name)).toEqual([$t('Selectie wissen en vernieuwen')]);
        const again = await selection.buildMenuSelection();
        expect(again?.actions?.map(action => action.name)).toEqual([$t('Selectie wissen en vernieuwen')]);
        const reset = vi.spyOn(fetcher, 'reset');
        await again!.actions![0].handle(again!.selection);
        expect(reset).toHaveBeenCalledOnce();
        expect(selection.hasSelection.value).toBe(false);
        return;
    }
    if (scenario === 'deselect visible') {
        find('3')!.querySelector('input')!.click();
        await afterScroll();
    }
    const menu = (await selection.buildMenuSelection())!;
    expect(selection.hasSelection.value).toBe(true);
    const handler = vi.fn();
    await new InMemoryTableAction<Item>({ handler, destructive: true }).handle(menu.selection);
    expect(handler).toHaveBeenCalledExactlyOnceWith(scenario === 'deselect visible' ? items.slice(4, 6) : original, true);
});

test.each([false, true, 'replacement', 'after verification', 'unrelated scan'] as const)('checks the hidden order when deselecting the visible order during a count (toggle again: %s)', async (toggleAgain) => {
    const replaced = toggleAgain === 'replacement';
    const { orders, fetcher, selection, find, collapseSecondGroup } = await mountOrderGroups(4);
    const [a, hidden, b, visible] = orders;
    selection.isAllSelected.value = true;
    await nextTick();
    find(a.id)!.querySelector('input')!.click();
    find(b.id)!.querySelector('input')!.click();
    await collapseSecondGroup();
    const current = vi.fn(async () => true);
    vi.spyOn(fetcher, 'firstPageVersionCheck', 'get').mockReturnValue(current);
    let fail!: () => void;
    const pending = new Promise<void>(resolve => fail = resolve);
    const count = vi.fn(async () => {
        await pending;
        if (replaced || toggleAgain === 'after verification') {
            return 0;
        }
        throw new Error('Selection count unavailable');
    });
    const original = fetcher.fetchGroupCount.bind(fetcher);
    vi.spyOn(fetcher, 'fetchGroupCount').mockImplementation((filter, signal, onMatch) => {
        if (isEqualFilter(filter, { id: { $in: [a.id, b.id] } })) {
            return count();
        }
        return original(filter, signal, onMatch);
    });
    fetcher.setFilter({ id: { $in: [hidden.id, visible.id, 'replacement'] } });
    await expect.poll(() => fetcher.totalFilteredCount).toBe(2);
    await expect.poll(() => find(visible.id)?.querySelector('input')?.checked).toBe(true);
    expect(count).toHaveBeenCalledOnce();
    find(visible.id)!.querySelector('input')!.click();
    const fetch = fetcher.objectFetcher.fetch.bind(fetcher.objectFetcher);
    let release!: () => void;
    const loading = new Promise<void>(resolve => release = resolve);
    onTestFinished(() => release());
    const verify = vi.spyOn(fetcher.objectFetcher, 'fetch').mockImplementationOnce(async (request, options) => {
        await loading;
        const page = await fetch(request, options);
        // An external scan can change the displayed tickets without changing filter membership.
        return toggleAgain === 'unrelated scan'
            ? { ...page, isCurrent: async () => false, isSelectionCurrent: async () => true }
            : page;
    });
    let opening = selection.buildMenuSelection();
    fail();
    await expect.poll(() => verify.mock.calls.length).toBe(1);
    if (toggleAgain && toggleAgain !== 'unrelated scan') {
        const input = find(visible.id)!.querySelector('input')!;
        input.click();
        await nextTick();
        expect(input.checked).toBe(true);
        if (replaced) {
            current.mockResolvedValue(false);
            orders[1] = { ...hidden, id: 'replacement' };
        }
        input.click();
        expect(await opening).toBeUndefined();
        opening = selection.buildMenuSelection();
    }
    release();
    const menu = (await opening)!;
    if (toggleAgain && toggleAgain !== 'unrelated scan') {
        expect.soft(verify.mock.calls[0][1]?.signal?.aborted).toBe(true);
        expect.soft(verify).toHaveBeenCalledTimes(2);
    }
    if (replaced) {
        const change = new InMemoryTableAction<Item>({ handler: vi.fn(), destructive: true, allowAutoSelectAll: false });
        await change.handle(menu?.selection ?? selection.buildSelectionObject());
        expect(change.handler).not.toHaveBeenCalled();
        expect(selection.hasSelection.value).toBe(false);
        const recovery = await selection.buildMenuSelection();
        expect(recovery?.actions?.map(action => action.name)).toEqual([$t('Selectie wissen en vernieuwen')]);
        await recovery!.actions![0].handle(recovery!.selection);
        expect(selection.hasSelection.value).toBe(false);
        return;
    }
    expect(selection.hasSelection.value).toBe(true);
    expect(current).toHaveBeenCalled();
    expect([...menu.singleSelection!.markedRows.keys()]).toEqual([hidden.id]);
    if (toggleAgain === 'after verification') {
        current.mockResolvedValue(false);
        orders[1] = { ...hidden, id: 'replacement' };
        const reset = vi.spyOn(fetcher, 'reset');
        const change = new InMemoryTableAction<Item>({ handler: vi.fn(), destructive: true, allowAutoSelectAll: false });
        for (let i = 0; i < 2; i++) {
            const recovery = await selection.buildMenuSelection();
            expect(recovery?.actions?.map(action => action.name)).toEqual([$t('Selectie wissen en vernieuwen')]);
            await change.handle(recovery!.selection);
            expect(change.handler).not.toHaveBeenCalled();
            expect(reset).not.toHaveBeenCalled();
            if (i === 1) {
                await recovery!.actions![0].handle(recovery!.selection);
            }
        }
        expect(reset).toHaveBeenCalledOnce();
        expect(selection.hasSelection.value).toBe(false);
        return;
    }
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith([hidden], true);
});

test('keeps visible matches when counting earlier exclusions fails with a collapsed group', async () => {
    const { orders, fetcher, selection, find, collapseSecondGroup, collapsedKeys, list } = await mountOrderGroups(4);
    const [a, hidden, b, visible] = orders;
    selection.isAllSelected.value = true;
    await nextTick();
    find(a.id)!.querySelector('input')!.click();
    find(b.id)!.querySelector('input')!.click();
    await collapseSecondGroup();
    const count = vi.spyOn(fetcher, 'fetchGroupCount').mockRejectedValue(new Error('Selection count unavailable'));
    fetcher.setFilter({ id: { $in: [hidden.id, visible.id] } });
    await expect.poll(() => fetcher.totalFilteredCount).toBe(2);
    await expect.poll(() => fetcher.objects.map(item => item.id)).toEqual([visible.id]);
    await afterScroll();
    expect(count).toHaveBeenCalled();
    expect(find(visible.id)!.querySelector('input')!.checked).toBe(true);
    expect.soft(selection.hasSelection.value).toBe(true);
    const menu = (await selection.buildMenuSelection())!;
    expect(menu.singleSelection).toBeUndefined();
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith([hidden, visible], true);

    list.querySelector('[title="Group 3"]')!.closest('button')!.click();
    collapsedKeys.value = [1, 3];
    fetcher.setCollapsedFilter({ $not: { group: { $in: [1, 3] } } }, { key: 3, start: 0 });
    await expect.poll(() => fetcher.objects).toEqual([]);
    await afterScroll();
    expect(fetcher.totalFilteredCount).toBe(2);
    const collapsed = (await selection.buildMenuSelection())!;
    expect(collapsed.singleSelection).toBeUndefined();
    const exportAll = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exportAll }).handle(collapsed.selection);
    expect(exportAll).toHaveBeenCalledExactlyOnceWith([hidden, visible], true);
});

test('exports the collapsed order when undoing an earlier exclusion before the total arrives', async () => {
    const { orders, fetcher, selection, find, collapseSecondGroup } = await mountOrderGroups(3);
    const [a, b, c] = orders;
    await collapseSecondGroup();
    const filter = { $not: { id: 'other' } };
    let finish!: () => void;
    const total = new Promise<void>(resolve => finish = resolve);
    const count = fetcher.objectFetcher.fetchCount;
    fetcher.objectFetcher.fetchCount = async (request, options) => {
        if (isEqualFilter(request.filter, filter)) {
            await total;
        }
        return count(request, options);
    };
    fetcher.setFilter(filter);
    await expect.poll(() => fetcher.objects).toEqual([a, c]);
    expect(fetcher.totalFilteredCount).toBeNull();
    selection.isAllSelected.value = true;
    await nextTick();
    for (const order of [a, c, a]) {
        find(order.id)!.querySelector('input')!.click();
        await nextTick();
    }
    const pending = selection.buildMenuSelection();
    finish();
    const menu = (await pending)!;
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith([a, b], true);
    expect(selection.getExpectedSelectionLength()).toBe(2);
});

test.each([
    { first: 'total', scenario: 'remaining order' },
    { first: 'exclusions', scenario: 'remaining order' },
    { first: 'exclusions', scenario: 'remaining order sorted before total' },
    { first: 'exclusions', scenario: 'replacement sorted before total' },
    { first: 'exclusions', scenario: 'empty selection sorted before total' },
    { first: 'exclusions', scenario: 'collapse again' },
    { first: 'exclusions', scenario: 'scan during verification' },
    { first: 'exclusions', scenario: 'two scans during verification' },
    { first: 'total', scenario: 'undo' },
    { first: 'exclusions', scenario: 'undo' },
    { first: 'total', scenario: 'new order' },
    { first: 'exclusions', scenario: 'new order' },
    { first: 'total', scenario: 'changed search' },
    { first: 'exclusions', scenario: 'changed search' },
    { first: 'exclusions', scenario: 'refresh' },
])('checks a potentially empty partial selection with an unknown total and a collapsed group ($scenario, $first first)', async ({ first, scenario }) => {
    const { orders, fetcher, selection, find, collapseSecondGroup, list, collapsedKeys, grouping } = await mountOrderGroups(3);
    const [a, b, c] = orders;
    selection.isAllSelected.value = true;
    await nextTick();
    const repeatedScan = scenario === 'two scans during verification';
    const collapseAgain = scenario === 'collapse again' || scenario === 'scan during verification' || repeatedScan;
    const replacement = scenario === 'replacement sorted before total';
    const emptySorted = scenario === 'empty selection sorted before total';
    const sorted = scenario.endsWith('sorted before total');
    const current = vi.fn(async () => !replacement);
    if (sorted) {
        vi.spyOn(fetcher, 'firstPageVersionCheck', 'get').mockReturnValue(current);
    }
    const hasRemainingOrder = (sorted && !emptySorted) || scenario === 'remaining order' || scenario === 'undo' || collapseAgain;
    const excluded = hasRemainingOrder ? a : b;
    find(excluded.id)!.querySelector('input')!.click();
    await collapseSecondGroup();

    const filter = { $not: { id: a.id } };
    let finishTotal!: () => void;
    let finishExclusions!: () => void;
    const total = new Promise<void>(resolve => finishTotal = resolve);
    const exclusions = new Promise<void>(resolve => finishExclusions = resolve);
    const count = fetcher.objectFetcher.fetchCount;
    const check = vi.fn((_signal?: AbortSignal) => exclusions);
    const remaining = vi.fn();
    const totals: (AbortSignal | undefined)[] = [];
    const fetch = fetcher.objectFetcher.fetch;
    const lookup = vi.fn();
    if (collapseAgain) {
        fetcher.objectFetcher.fetch = async (request, options) => {
            if (request.limit === 2) {
                lookup();
            }
            const staleTicket = request.limit === 2 && (repeatedScan || (scenario === 'scan during verification' && lookup.mock.calls.length === 1));
            return { ...await fetch(request, options), isCurrent: async () => true, isPageCurrent: () => !staleTicket };
        };
    }
    fetcher.objectFetcher.fetchCount = async (request, options) => {
        const result = await count(request, options);
        if (isEqualFilter(request.filter, filter)) {
            totals.push(options?.signal);
            await total;
        } else if (isEqualFilter(request.filter, { $and: [filter, { id: { $in: [excluded.id] } }] })) {
            await check(options?.signal);
        } else if (isEqualFilter(request.filter, { $and: [filter, { $not: { id: { $in: [excluded.id, c.id] } } }] })) {
            remaining();
        }
        return result;
    };
    fetcher.setFilter(filter);
    await expect.poll(() => check.mock.calls.length).toBe(1);
    await expect.poll(() => find(c.id)?.querySelector('input')?.checked).toBe(true);
    expect(fetcher.objects).toEqual([c]);
    expect(fetcher.totalFilteredCount).toBeNull();
    find(c.id)!.querySelector('input')!.click();
    if (scenario === 'undo') {
        find(c.id)!.querySelector('input')!.click();
    }
    let pending = selection.buildMenuSelection();
    if (!hasRemainingOrder && !emptySorted) {
        orders.push({ id: '6', group: 3 });
    }
    if (first === 'total') {
        finishTotal();
        await expect.poll(() => fetcher.totalFilteredCount).toBe(2);
        if (scenario === 'changed search') {
            fetcher.setSearchQuery('Peeters');
            await expect.poll(() => fetcher.totalFilteredCount).toBe(3);
        }
        finishExclusions();
    } else {
        finishExclusions();
        await afterScroll();
        if (scenario !== 'undo') {
            expect.soft(selection.hasSelection.value).toBe(false);
        }
        if (scenario === 'changed search') {
            fetcher.setSearchQuery('Peeters');
        } else if (scenario === 'refresh') {
            fetcher.reset(true, true);
        } else if (sorted) {
            if (replacement) {
                orders.splice(1, 1, { id: '6', group: 1 });
            }
            const original = fetcher.loadSignal;
            fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }], grouping.value);
            expect(original.aborted).toBe(true);
            expect(await pending).toBeUndefined();
            await expect.poll(() => totals.length).toBe(2);
            pending = selection.buildMenuSelection();
        } else if (collapseAgain) {
            list.querySelector('[title="Group 2"]')!.closest('button')!.click();
            collapsedKeys.value = [1, 2];
            fetcher.setCollapsedFilter({ $not: { group: { $in: [1, 2] } } }, { key: 2, start: 0 });
            expect(await pending).toBeUndefined();
            await expect.poll(() => totals.length).toBe(2);
            expect(totals[0]?.aborted).toBe(true);
            expect(totals[1]?.aborted).toBe(false);
            expect(fetcher.totalFilteredCount).toBeNull();
            pending = selection.buildMenuSelection();
        }
        finishTotal();
    }
    const opened = await pending;
    if (scenario === 'changed search' || scenario === 'refresh') {
        expect(opened).toBeUndefined();
    } else {
        expect(opened).toBeDefined();
    }
    const menu = (opened ?? await selection.buildMenuSelection())!;
    if (sorted) {
        expect(current).toHaveBeenCalled();
    } else {
        expect(check).toHaveBeenCalledOnce();
    }
    expect.soft(remaining).not.toHaveBeenCalled();
    if (repeatedScan || replacement) {
        if (repeatedScan) {
            expect(lookup).toHaveBeenCalledTimes(2);
        }
        expect(selection.hasSelection.value).toBe(false);
        const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
        await cancel.handle(menu.selection);
        expect(cancel.handler).not.toHaveBeenCalled();
        return;
    }
    if (scenario === 'undo') {
        expect(selection.getExpectedSelectionLength()).toBe(2);
        expect(menu.selection.markedRowsAreSelected).toBe(false);
        expect([...menu.selection.markedRows.keys()]).toEqual([a.id]);
        expect(menu.singleSelection).toBeUndefined();
        const exported = vi.fn();
        await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
        expect(exported).toHaveBeenCalledExactlyOnceWith([b, c], true);
        return;
    }
    if (!hasRemainingOrder) {
        const interrupted = (scenario === 'changed search' || scenario === 'refresh') && first === 'exclusions';
        expect.soft(menu.selection.markedRowsAreSelected).toBe(interrupted ? true : null);
        expect.soft(selection.hasSelection.value).toBe(false);
        const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
        await cancel.handle(menu.selection);
        expect(cancel.handler).not.toHaveBeenCalled();
        fetcher.totalFilteredCount = orders.length - 1;
        expect(selection.hasSelection.value).toBe(false);
        if (!interrupted) {
            const exported = vi.fn();
            await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
            expect(exported).toHaveBeenCalledExactlyOnceWith(orders.slice(1), true);
        }
        return;
    }
    expect(check.mock.calls[0][0]?.aborted).toBe(sorted);
    expect(fetcher.totalFilteredCount).toBe(2);
    expect(selection.getExpectedSelectionLength()).toBe(1);
    expect([...menu.selection.markedRows.keys()]).toEqual([a.id, c.id]);
    expect([...menu.singleSelection!.markedRows.keys()]).toEqual([b.id]);
    if (collapseAgain) {
        expect(lookup).toHaveBeenCalledTimes(scenario === 'scan during verification' ? 2 : 1);
    }
    const open = vi.fn();
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ singleSelection: true, handler: open }).handle(menu.singleSelection!);
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(open).toHaveBeenCalledExactlyOnceWith([b], true);
    expect(exported).toHaveBeenCalledExactlyOnceWith([b], true);
});

test('exports all matching orders after collapsing an exclusion and unchecking the last order', async () => {
    const { orders, selection, find, collapseSecondGroup } = await mountOrderGroups();
    selection.isAllSelected.value = true;
    await nextTick();
    find('2')!.querySelector('input')!.click();
    await collapseSecondGroup();
    find('0')!.querySelector('input')!.click();
    const menu = (await selection.buildMenuSelection())!;
    expect(selection.hasSelection.value).toBe(false);
    const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
    expect(cancel.isDisabled(selection.hasSelection.value, menu.selection)).toBe(true);
    await cancel.handle(menu.selection);
    expect(cancel.handler).not.toHaveBeenCalled();
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith(orders, true);
});

test('does not auto-select all orders when the hidden exclusion count failed', async () => {
    const { fetcher, selection, find, collapseSecondGroup } = await mountOrderGroups();
    selection.isAllSelected.value = true;
    await nextTick();
    find('2')!.querySelector('input')!.click();
    await collapseSecondGroup();
    vi.spyOn(fetcher, 'fetchGroupCount').mockRejectedValue(new Error('Selection count unavailable'));
    fetcher.searchQuery = 'Peeters';
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    const menu = (await selection.buildMenuSelection())!;
    expect(menu.selection.markedRowsAreSelected).toBe(true);
    expect(menu.selection.markedRows.size).toBe(0);
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).not.toHaveBeenCalled();
});

test.each([
    { sort: true, current: true },
    { sort: true, current: false },
    { sort: false, current: true },
    { sort: false, current: false },
])('reuses confirmed hidden selections after a refresh only while the original page is current (sort: $sort, current: $current)', async ({ sort, current }) => {
    const { fetcher, selection, orders, find, collapseSecondGroup, grouping } = await mountOrderGroups(3);
    const validate = vi.fn(async () => current);
    vi.spyOn(fetcher, 'firstPageVersionCheck', 'get').mockReturnValue(validate);
    find('0')!.querySelector('input')!.click();
    find('2')!.querySelector('input')!.click();
    await collapseSecondGroup();
    expect(selection.getExpectedSelectionLength()).toBe(2);

    const count = fetcher.objectFetcher.fetchCount;
    const failed = vi.fn();
    fetcher.objectFetcher.fetchCount = async (request, options) => {
        if (options?.onMatch) {
            failed();
            throw new Error('Selection count unavailable');
        }
        return count(request, options);
    };
    if (sort) {
        fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }], grouping.value);
    } else {
        fetcher.reset(true, true);
    }
    await expect.poll(() => failed.mock.calls.length).toBe(1);
    await expect.poll(() => fetcher.objects.map(item => item.id)).toEqual(['0', '4']);
    const menu = (await selection.buildMenuSelection())!;
    const handler = vi.fn();
    await new InMemoryTableAction<Item>({ handler }).handle(menu.selection);
    expect(handler).toHaveBeenCalledExactlyOnceWith(current ? orders.slice(0, 2) : [orders[0]], true);
    if (current) {
        expect(menu.singleSelection).toBeUndefined();
        expect(selection.getExpectedSelectionLength()).toBe(2);
    }
    expect(validate).toHaveBeenCalled();
});

test.each(['unchanged', 'search', 'selection', 'loaded', 'failed'])('waits for the hidden explicit selection before opening the menu (%s)', async (change) => {
    const { fetcher, orders, selection, find, collapseSecondGroup } = await mountOrderGroups();
    find('0')!.querySelector('input')!.click();
    find('2')!.querySelector('input')!.click();
    await collapseSecondGroup();
    let release!: () => void;
    const delayed = new Promise<void>(resolve => release = resolve);
    fetcher.objectFetcher.fetchCount = async (_, options) => {
        if (options?.onMatch) {
            await delayed;
            if (change === 'failed') {
                throw new Error('Selection count unavailable');
            }
            for (const order of orders) {
                options.onMatch(order.id);
            }
        }
        return orders.length;
    };
    fetcher.searchQuery = 'Peeters';
    await nextTick();
    const pending = selection.buildMenuSelection();
    if (change === 'search') {
        fetcher.searchQuery = 'Anne';
    } else if (change === 'selection') {
        find('0')!.querySelector('input')!.click();
    }
    if (change === 'search' || change === 'selection') {
        expect(await pending).toBeUndefined();
        release();
        return;
    }
    if (change === 'loaded') {
        fetcher.objects = orders;
    } else {
        release();
    }
    const menu = (await pending)!;
    if (change === 'failed') {
        expect([...menu.selection.markedRows.keys()]).toEqual(['0']);
        return;
    }
    expect([...menu.selection.markedRows.keys()]).toEqual(['0', '2']);
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(menu.selection);
    expect(exported).toHaveBeenCalledExactlyOnceWith(orders, true);
});

test('keeps deselected orders excluded across collapse, filter changes and reopening', async () => {
    const { fetcher, grouping, items, selection, find, collapsedKeys, list } = await mountList(4);
    const orders = items.slice(0, 4).map((item, index) => ({ ...item, group: Math.floor(index / 2) }));
    const compilers = new Map(privateOrderWithTicketsFilterCompilers);
    compilers.set('group', createInMemoryFilterCompiler('group'));
    const matching = (filter: StamhoofdFilter) => orders.filter(compileToInMemoryFilter(filter, compilers));
    fetcher.objectFetcher.fetch = async request => ({ results: matching(request.filter) });
    fetcher.objectFetcher.fetchCount = async (request, options) => {
        const matches = matching(request.filter);
        for (const order of matches) {
            options?.onMatch?.(order.id);
        }
        return matches.length;
    };
    fetcher.totalCount = orders.length;
    fetcher.totalFilteredCount = orders.length;
    fetcher.currentEndIndex = 3;
    setGroupedSort(fetcher);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [];
    selection.isAllSelected.value = true;
    await afterScroll();
    for (const order of orders) {
        find(order.id)!.querySelector('input')!.click();
    }

    const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
    const check = (count: number) => {
        expect(selection.hasSelection.value).toBe(count > 0);
        expect(cancel.isDisabled(selection.hasSelection.value, selection.buildSelectionObject())).toBe(count === 0);
        expect(selection.getExpectedSelectionLength()).toBe(count);
    };
    const checkCleared = () => {
        expect(selection.hasSelection.value).toBe(false);
        expect(cancel.isDisabled(selection.hasSelection.value, selection.buildSelectionObject())).toBe(true);
        expect(selection.getExpectedSelectionLength()).toBe(orders.length);
    };
    const toggle = async (closed: boolean) => {
        list.querySelector('[title="Group 0"]')!.closest('button')!.click();
        collapsedKeys.value = closed ? [0] : [];
        fetcher.setCollapsedFilter(closed ? { $not: { group: 0 } } : null, { key: 0, start: 0 });
        checkCleared();
        await afterScroll();
        expect(fetcher.objects).toHaveLength(closed ? 2 : 4);
        checkCleared();
    };
    checkCleared();
    await toggle(true);
    await toggle(false);
    expect(find('0')!.querySelector('input')!.checked).toBe(false);
    await toggle(true);

    find('3')!.querySelector('input')!.click();
    check(1);
    fetcher.setFilter({ id: { $in: ['0', '3'] } });
    await expect.poll(() => fetcher.totalFilteredCount).toBe(2);
    check(1);
    fetcher.setFilter({ id: '0' });
    await expect.poll(() => fetcher.totalFilteredCount).toBe(1);
    check(0);
    fetcher.setFilter(null);
    await expect.poll(() => fetcher.objects).toHaveLength(2);
    check(1);
});

test('ignores a delayed exclusion count after switching filters', async () => {
    const { fetcher, selection, find } = await mountList(3);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    selection.isAllSelected.value = true;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    find('1')!.querySelector('input')!.click();

    let finish!: (count: number) => void;
    const lateCount = new Promise<number>(resolve => finish = resolve);
    const count = vi.spyOn(fetcher, 'fetchGroupCount').mockReturnValueOnce(lateCount).mockResolvedValueOnce(1);
    fetcher.objects = [];
    await nextTick();
    expect(count).not.toHaveBeenCalled();
    fetcher.baseFilter = { id: '2' };
    fetcher.totalFilteredCount = 1;
    await nextTick();
    expect(count).toHaveBeenCalledOnce();
    fetcher.baseFilter = { id: '0' };
    await afterScroll();
    expect(count.mock.calls[0][1].aborted).toBe(true);
    finish(0);
    await afterScroll();
    expect(selection.hasSelection.value).toBe(false);
    expect(selection.getExpectedSelectionLength()).toBe(0);
});

test('runs a bulk action on matching orders beyond the loaded groups, except deselected IDs', async () => {
    const { fetcher, grouping, items, selection, find } = await mountList(4);
    const orders = items.slice(0, 7);
    setGroupedSort(fetcher);
    fetcher.baseFilter = { id: { $in: ['0', '1', '2', '3', '4', '5'] } };
    fetcher.totalFilteredCount = 6;
    fetcher.objectFetcher.fetch = async (request, options) => {
        expect(options?.bulk).toBe(true);
        expect(request.sort).toEqual(fetcher.sort);
        expect(request.filter).toEqual({ $and: [fetcher.baseFilter, { $not: { id: { $in: ['1'] } } }] });
        const matches = compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers);
        return { results: orders.filter(order => matches(order)) };
    };
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    selection.isAllSelected.value = true;
    await afterScroll();
    find('1')!.querySelector('input')!.click();
    const handler = vi.fn();
    const action = new InMemoryTableAction<Item>({ handler });
    await action.handle(selection.buildSelectionObject());
    expect(handler).toHaveBeenCalledExactlyOnceWith([orders[0], orders[2], orders[3], orders[4], orders[5]], true);
    expect(fetcher.objects).toEqual(orders.slice(0, 4));
});

test('anchors a clicked heading through reloads even when the previous row moves', async () => {
    const { viewport, list, items, fetcher, grouping, collapsedKeys, onCollapse } = await mountList(100);
    fetcher.totalFilteredCount = 100;
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [];
    await afterScroll();
    viewport.scrollTop = 50 + 10 * 234 - 90;
    const header = () => [...list.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')].find(button => button.querySelector('.label')?.textContent === 'Group 10');
    const y = () => (header()?.getBoundingClientRect().top ?? NaN) - viewport.getBoundingClientRect().top;
    await expect.poll(y).toBe(90);
    header()!.click();
    expect(onCollapse).toHaveBeenCalledExactlyOnceWith(10, true);
    collapsedKeys.value = [10];
    fetcher.objects = [];
    fetcher.totalFilteredCount = null;
    await afterScroll();
    fetcher.objects = [...items.slice(0, 19), ...items.slice(22, 100)];
    fetcher.totalFilteredCount = fetcher.objects.length;
    await expect.poll(y).toBe(90);
    expect(header()!.getAttribute('aria-expanded')).toBe('false');
    header()!.click();
    expect(onCollapse).toHaveBeenLastCalledWith(10, false);
    collapsedKeys.value = [];
    fetcher.objects = items.slice(0, 100);
    fetcher.totalFilteredCount = 100;
    await expect.poll(y).toBe(90);
    expect(header()!.getAttribute('aria-expanded')).toBe('true');
});

test('keeps the last heading in place when no rows follow it and removes the extra space on scroll', async () => {
    const { viewport, list, fetcher, grouping, collapsedKeys } = await mountList(22);
    fetcher.totalCount = 22;
    fetcher.totalFilteredCount = 22;
    fetcher.currentEndIndex = 21;
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [];
    await afterScroll();
    viewport.scrollTop = 50 + 10 * 234 - 190;
    const button = () => list.querySelector('[title="Group 10"]')?.closest('button');
    const top = () => (button()?.getBoundingClientRect().top ?? NaN) - viewport.getBoundingClientRect().top;
    await expect.poll(top).toBe(190);
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
        release = resolve;
    });
    fetcher.objectFetcher.fetchCount = async () => {
        await ready;
        return 20;
    };
    fetcher.objectFetcher.fetch = async () => {
        await ready;
        return { results: [] };
    };
    button()!.click();
    collapsedKeys.value = [10];
    fetcher.setCollapsedFilter({ $not: { group: { $eq: 10 } } }, { key: 10, start: 20 });
    await afterScroll();
    expect(top()).toBe(190);
    release();
    await afterScroll();
    expect(fetcher.visibleCount).toBe(20);
    expect(top()).toBe(190);
    expect(list.clientHeight).toBe(10 * 234 + 400 - 190);
    viewport.scrollTop -= 250;
    await afterScroll();
    expect(list.clientHeight).toBe(10 * 234 + 34);
});

test('keeps the only heading in place when the table header is partially scrolled away', async () => {
    const { viewport, list, fetcher, grouping, collapsedKeys } = await mountList(2);
    viewport.style.height = '200px';
    fetcher.totalFilteredCount = 2;
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [];
    await afterScroll();
    viewport.scrollTop = 25;
    const button = () => list.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    const top = () => button().getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    await afterScroll();
    expect(top()).toBe(25);
    button().click();
    collapsedKeys.value = [0];
    fetcher.objects = [];
    fetcher.totalFilteredCount = 0;
    await afterScroll();
    expect(top()).toBe(25);
    viewport.scrollTop = 0;
    await afterScroll();
    expect(list.clientHeight).toBe(34);
});

test('updates a positive collapsed count without rebuilding the list', async () => {
    const { list, items, fetcher, grouping, collapsedKeys } = await mountList(6);
    fetcher.objects = items.slice(2, 6);
    fetcher.totalFilteredCount = 4;
    let finish!: (value: number) => void;
    const pending = new Promise<number>(resolve => finish = resolve);
    const count = vi.spyOn(fetcher, 'fetchGroupCount').mockReturnValueOnce(pending).mockResolvedValue(2);
    const compare = vi.spyOn(groupColumn as { compare: (a: number, b: number) => number }, 'compare');
    onTestFinished(() => compare.mockRestore());
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [0];
    await expect.poll(() => count.mock.calls[0]?.[0]).toEqual({ group: { $eq: 0 } });
    await afterScroll();
    expect(compare).toHaveBeenCalled();
    compare.mockClear();
    finish(3);
    await expect.poll(() => list.querySelector('button[aria-expanded=false] .count')?.textContent).toBe('3');
    expect(compare).not.toHaveBeenCalled();
});

test('keeps known group counts including zero during a delayed toggle', async () => {
    const { list, items, fetcher, grouping, collapsedKeys } = await mountList(6);
    fetcher.totalCount = 6;
    fetcher.totalFilteredCount = 6;
    fetcher.currentEndIndex = 5;
    const count = vi.spyOn(fetcher, 'fetchGroupCount').mockResolvedValueOnce(0).mockResolvedValue(2);
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    collapsedKeys.value = [];
    const counts = () => [...list.querySelectorAll('button[aria-expanded] .count')].map(el => el.textContent);
    await expect.poll(counts).toEqual(['0', '2']);

    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
        release = resolve;
    });
    count.mockImplementation(async () => {
        await ready;
        return 2;
    });
    fetcher.objectFetcher.fetchCount = async () => 4;
    fetcher.objectFetcher.fetch = async () => {
        await ready;
        return { results: items.slice(4, 6) };
    };
    list.querySelector('[title="Group 1"]')!.closest('button')!.click();
    collapsedKeys.value = [1];
    fetcher.setCollapsedFilter({ $not: { group: { $eq: 1 } } }, { key: 1, start: 2 });
    await afterScroll();
    expect(counts()).toEqual(['0', '2']);
    expect(count).toHaveBeenCalledTimes(2);
    release();
    await afterScroll();
    expect(counts().slice(0, 2)).toEqual(['0', '2']);
});
