import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { baseInMemoryFilterCompilers, compileToInMemoryFilter, type CountFilteredRequest, LimitedFilteredRequest, privateOrderWithTicketsFilterCompilers, SortItemDirection } from '@stamhoofd/structures';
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

type Item = { id: string; status?: string };

const groupColumn = new Column<Item, number>({
    name: 'Group',
    getValue: item => Math.floor(Number(item.id) / 2),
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
    let selection!: ReturnType<typeof useTableSelection<Item>>;
    const heights = reactive(new Map<string, number>());
    const result = render(defineComponent({
        setup() {
            const supportsGrouping = !options.groupingSupport || options.groupingSupport === 'unsupported' ? undefined : ref(options.groupingSupport === 'enabled');
            selection = useTableSelection({ tableObjectFetcher: fetcher, actions }, ref(mobile), ref(true), open, supportsGrouping);
            const main = () => h('main', { style: 'height: 400px; width: 500px; overflow: auto' }, [
                h('header', { style: 'height: 50px' }),
                h(TableListBody<Item>, { fetcher, selection, grouping: grouping.value, name: (row: Item) => row.id }, {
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
    return { list, viewport, items, fetcher, setVisible, rows, find, top, heights, open, present, longPress, retry, grouping, selection, actions, unmount: () => result.unmount() };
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
    fetcher.objectFetcher.fetch = async request => ({
        results: matches.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)),
    });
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
    fetcher.objectFetcher.fetchCount = async request => matches(request.search).filter(compileToInMemoryFilter(request.filter, compilers)).length;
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
        const props = context ? present.mock.calls[0][0].components[0].properties : { actions, ...selection.buildMenuSelection() };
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
    const empty = selection.buildMenuSelection();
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

test('offers single-order menu actions for the remaining grouped order without changing exclusions', async () => {
    const list = await mountList(11, false, { groupingSupport: 'enabled' });
    const { fetcher, grouping, items, selection, find, present, actions } = list;
    const orders = items.slice(0, 12);
    const names = ['Open', 'Bewerken', 'Kopieer'];
    const handled = vi.fn();
    for (const name of names) {
        actions.push(new InMemoryTableAction<Item>({
            name, singleSelection: true, allowAutoSelectAll: false,
            handler: selected => handled(name, selected.map(order => order.id)),
        }));
    }
    setGroupedSort(fetcher);
    fetcher.objectFetcher.fetch = async (request) => {
        const matches = compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers);
        return { results: orders.filter(order => matches(order)) };
    };
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    fetcher.baseFilter = { id: { $in: orders.slice(0, 11).map(order => order.id) } };
    fetcher.totalFilteredCount = 11;
    selection.isAllSelected.value = true;
    await toggleFirstRows(list, 10);

    async function checkMenu(id: string, action?: string) {
        await expect.poll(() => find(id)?.querySelector('input')?.checked).toBe(true);
        find(id)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        const props = present.mock.calls.at(-1)![0].components[0].properties;
        expect(props.selection.markedRowsAreSelected).toBe(false);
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
    const menu = selection.buildMenuSelection();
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

async function mountSortedOrders(search = '', getRevision = () => 0, selectionMode: 'exclude' | 'select' = 'exclude', versionedColumns = true) {
    const table = await mountList(120);
    const { fetcher, grouping, items, selection, find, viewport, list } = table;
    const orders = items.slice(0, 120).reverse();
    const stored = search ? [{ id: '121' }, { id: '120' }, ...orders] : [...orders, { id: 'hidden' }];
    fetcher.searchQuery = search;
    fetcher.sort = [{ key: groupColumn.id, order: SortItemDirection.ASC }, { key: 'number', order: SortItemDirection.ASC }];
    fetcher.objectFetcher.getBulkSort = sort => sort[0]?.key === groupColumn.id ? sort : undefined;
    grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
    fetcher.baseFilter = search ? null : { $not: { id: 'hidden' } };
    fetcher.totalFilteredCount = orders.length;
    fetcher.totalCount = stored.length;
    const compilers = groupedOrderCompilers();
    fetcher.objectFetcher.fetchCount = async request => (request.search ? orders : stored).filter(compileToInMemoryFilter(request.filter, compilers)).length;
    fetcher.objectFetcher.fetch = async (request, options) => {
        const matches = (request.search ? orders : stored).filter(compileToInMemoryFilter(request.filter, compilers));
        const cursor = request.pageFilter;
        const offset = cursor && typeof cursor === 'object' && 'id' in cursor ? matches.findIndex(item => item.id === cursor.id) + 1 : 0;
        const results = matches.slice(offset, offset + request.limit);
        const next = offset + results.length < matches.length
            ? new LimitedFilteredRequest({ ...request, pageFilter: { id: results.at(-1)!.id } })
            : undefined;
        const revision = getRevision();
        const versioned = !options?.bulk && ((versionedColumns && !request.pageFilter) || fetcher.objectFetcher.getBulkSort?.(request.sort));
        return { results, next, isCurrent: versioned ? async () => revision === getRevision() : undefined };
    };
    const firstHeading = () => [list.querySelector('h2 .label')?.textContent, list.querySelector('h2 .count')?.textContent];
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
    return { fetcher, grouping, selection, find, orders, stored, actions: table.actions, present: table.present };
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
    let revision = 0;
    const { fetcher, selection, orders } = await mountSortedOrders('Peeters', () => revision, 'select');
    const selected = () => [...selection.buildSelectionObject().markedRows.keys()];
    const original = orders.slice(1).reverse().map(order => order.id);
    await afterScroll();
    expect(selected()).toEqual(original);
    const fetch = vi.spyOn(fetcher.objectFetcher, 'fetch');
    const bulkRequests = () => fetch.mock.calls.filter(([, options]) => options?.bulk);
    for (const end of [19, 29]) {
        fetcher.currentEndIndex = end;
        await fetcher.fetchIfNeeded();
        await afterScroll();
        expect(fetcher.objects).toHaveLength(end + 1);
        expect(selected()).toEqual(original);
    }
    expect(bulkRequests()).toHaveLength(0);

    // The total stays the same, but the previously confirmed order on the last page is gone.
    orders[119] = { id: 'new' };
    revision++;
    fetcher.currentEndIndex = 39;
    await fetcher.fetchIfNeeded();
    await expect.poll(selected).toEqual(original.slice(1));
    expect(bulkRequests()).toHaveLength(1);

    fetch.mockClear();
    fetcher.currentEndIndex = 49;
    await fetcher.fetchIfNeeded();
    await afterScroll();
    expect(fetcher.objects).toHaveLength(50);
    expect(selected()).toEqual(original.slice(1));
    expect(bulkRequests()).toHaveLength(0);

    fetcher.setFilter({ $not: { id: '1' } });
    await expect.poll(selected).toEqual(original.slice(2));
    expect(bulkRequests()).toHaveLength(1);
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
    expect(selection.buildMenuSelection().singleSelection).toBeUndefined();
    other.click();
    await nextTick();
    expect(fetcher.objects).toHaveLength(10);
    expect(selection.getExpectedSelectionLength()).toBe(1);

    const remaining = orders[0];
    if (layout === 'unloaded') {
        const fetch = vi.spyOn(fetcher.objectFetcher, 'fetch');
        orders.reverse();
        grouping.value = { column: groupColumn, direction: SortItemDirection.ASC };
        fetcher.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping.value);
        await expect.poll(() => fetcher.objects[0]?.id).toBe('0');
        await expect.poll(() => selection.buildMenuSelection().singleSelection?.markedRows.has(remaining.id)).toBe(true);
        fetcher.currentEndIndex = 19;
        await fetcher.fetchIfNeeded();
        await nextTick();
        expect(fetcher.objects).toHaveLength(20);
        expect(fetcher.objects.some(row => row.id === remaining.id)).toBe(false);
        const lookups = fetch.mock.calls.filter(([, options]) => options?.bulk);
        expect(lookups).toHaveLength(1);
        expect(lookups[0][0]).toMatchObject({
            search: 'Peeters', limit: 2, filter: { $not: { id: { $in: orders.slice(0, 119).map(order => order.id) } } },
        });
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
    }
    const props = entry === 'context'
        ? present.mock.calls.at(-1)![0].components[0].properties
        : { actions, ...selection.buildMenuSelection() };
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
    let revision = 0;
    const { fetcher, grouping, selection, orders, find } = await mountSortedOrders('Peeters', () => revision, 'exclude', change !== 'regroup without column version');
    if (change.startsWith('regroup')) {
        grouping.value = null;
        fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }]);
        await expect.poll(() => fetcher.objects[0]?.id).toBe('119');
        expect(selection.getExpectedSelectionLength()).toBe(1);
    }
    orders[119] = { id: 'new' };
    revision++;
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
    const menu = selection.buildMenuSelection();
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

    const menu = selection.buildMenuSelection();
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
    'replaced exclusion', 'replaced exclusion in columns', 'replaced exclusion before clearing search',
])('keeps the last exclusion tied to the original search (%s)', async (scenario) => {
    let revision = 0;
    const { fetcher, grouping, selection, find, stored, orders } = await mountSortedOrders('Peeters', () => revision);
    if (scenario === 'replaced exclusion in columns') {
        grouping.value = null;
        fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }]);
        await expect.poll(() => find('119')?.querySelector('input')?.checked).toBe(true);
        expect(fetcher.objects).toHaveLength(10);
        expect(selection.getExpectedSelectionLength()).toBe(1);
    }
    const originalCount = fetcher.objectFetcher.fetchCount;
    let finish!: () => void;
    const delayed = new Promise<void>(resolve => finish = resolve);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockImplementationOnce(async (request) => {
        await delayed;
        if (scenario === 'failed count') {
            throw new Error('Count unavailable');
        }
        return originalCount(request);
    });
    if (scenario === 'unknown total') {
        fetcher.totalFilteredCount = null;
    }
    find('119')!.querySelector('input')!.click();
    expect(count).toHaveBeenCalledOnce();
    expect(count.mock.calls[0][0].search).toBe('Peeters');
    const replaced = scenario.startsWith('replaced exclusion');
    if (scenario === 'deleted exclusion' || replaced) {
        expect(orders.pop()?.id).toBe('0');
        expect(stored.pop()?.id).toBe('0');
        if (replaced) {
            const replacement = { id: 'new' };
            orders.push(replacement);
            stored.push(replacement);
            expect(orders).toHaveLength(120);
        }
        revision++;
        fetcher.totalCount = stored.length;
    }
    const clearSearch = !replaced || scenario === 'replaced exclusion before clearing search';
    if (clearSearch) {
        fetcher.setSearchQuery('');
        await expect.poll(() => find('121')?.querySelector('input')?.checked).toBe(false);
    }
    expect(count.mock.calls[0][1]?.signal?.aborted).toBe(false);
    const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
    const checkDisabled = async () => {
        const { selection: current } = selection.buildMenuSelection();
        if (scenario === 'replaced exclusion in columns') {
            expect((await cancel.getSelection(current, {})).items).toEqual([]);
        } else {
            await cancel.handle(current);
            expect(cancel.handler).not.toHaveBeenCalled();
        }
        expect(selection.hasSelection.value).toBe(false);
        expect(cancel.isDisabled(selection.hasSelection.value, current)).toBe(true);
    };
    await checkDisabled();
    if (scenario === 'new choice') {
        find('121')!.querySelector('input')!.click();
        expect(count.mock.calls[0][1]?.signal?.aborted).toBe(true);
    }
    finish();
    await afterScroll();
    const current = selection.buildSelectionObject();
    if (scenario === 'new choice') {
        await cancel.handle(current);
        expect(cancel.handler).toHaveBeenCalledExactlyOnceWith([stored[0]], true);
        return;
    }
    await checkDisabled();
    expect(find(clearSearch ? '120' : '119')!.querySelector('input')!.checked).toBe(false);
    if (scenario === 'failed count' || replaced) {
        expect(current.markedRowsAreSelected).toBe(true);
        expect(current.markedRows.size).toBe(0);
        return;
    }
    const exported = vi.fn();
    await new InMemoryTableAction<Item>({ handler: exported }).handle(current);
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
    expect(count.mock.calls.slice(0, 2).map(([request]) => request.search)).toEqual(['Peeters', 'Peeters']);
    expect.soft(current).toHaveBeenCalled();
    expect(selection.hasSelection.value).toBe(timing !== 'stale');
    if (timing !== 'stale') {
        const data = selection.buildSelectionObject();
        expect(data.markedRowsAreSelected).toBe(false);
        expect([...data.markedRows.keys()]).toEqual(['0']);
        expect(data.filter.search).toBe('');
    }
});

test.each([
    'remaining order',
    'remaining order before total',
    'remaining order sorted before total',
    'new choice',
    'failed count',
    'new order',
    'new order before total',
    'new order after total',
    'new order with replacement total',
])('checks a potentially empty partial selection without expanding it (%s)', async (scenario) => {
    const { fetcher, selection, find, items } = await mountList(3);
    setGroupedSort(fetcher);
    fetcher.totalFilteredCount = 3;
    selection.isAllSelected.value = true;
    await afterScroll();
    find('0')!.querySelector('input')!.click();
    fetcher.objects = [items[1]];
    fetcher.totalFilteredCount = 2;
    fetcher.baseFilter = scenario.startsWith('remaining order') ? { id: { $in: ['1', '2'] } } : { $not: { id: '2' } };
    fetcher.searchQuery = 'Peeters';
    await afterScroll();
    let finish!: () => void;
    const delayed = new Promise<void>(resolve => finish = resolve);
    const count = vi.spyOn(fetcher.objectFetcher, 'fetchCount').mockImplementation(async (request) => {
        await delayed;
        if (scenario === 'failed count') {
            throw new Error('Count unavailable');
        }
        const stored = items.slice(0, scenario.startsWith('new order') ? 4 : 3);
        return stored.filter(compileToInMemoryFilter(request.filter, privateOrderWithTicketsFilterCompilers)).length;
    });
    if (scenario.endsWith('total')) {
        fetcher.totalFilteredCount = null;
    }
    if (scenario === 'remaining order sorted before total') {
        vi.spyOn(fetcher, 'firstPageVersionCheck', 'get').mockReturnValue(async () => true);
    }
    find('1')!.querySelector('input')!.click();
    await nextTick();
    expect(count).toHaveBeenCalledOnce();
    expect(count.mock.calls[0][0].search).toBe('Peeters');
    expect(selection.hasSelection.value).toBe(false);
    if (scenario === 'new choice') {
        find('1')!.querySelector('input')!.click();
    }
    if (scenario === 'new order after total') {
        fetcher.totalFilteredCount = 2;
    }
    if (scenario === 'new order with replacement total') {
        fetcher.currentEndIndex = -1;
        fetcher.reset(true, true);
        fetcher.objects = [items[0], items[1], items[3]];
        fetcher.totalFilteredCount = 3;
    }
    if (scenario === 'remaining order sorted before total') {
        const original = fetcher.loadSignal;
        fetcher.currentEndIndex = -1;
        fetcher.setSort([{ key: 'number', order: SortItemDirection.DESC }]);
        expect(original.aborted).toBe(true);
    }
    finish();
    await afterScroll();
    if (scenario.endsWith('before total')) {
        expect(selection.hasSelection.value).toBe(false);
        fetcher.totalFilteredCount = 2;
        await afterScroll();
    }
    const current = selection.buildSelectionObject();
    if (scenario === 'failed count' || scenario === 'new order with replacement total') {
        expect(selection.hasSelection.value).toBe(false);
        expect(current.markedRowsAreSelected).toBe(true);
        expect(current.markedRows.size).toBe(0);
    } else if (scenario.startsWith('new order')) {
        expect(current.markedRowsAreSelected).toBeNull();
        expect(selection.hasSelection.value).toBe(false);
    } else {
        expect(selection.hasSelection.value).toBe(true);
        expect(current.markedRowsAreSelected).toBe(false);
        expect([...current.markedRows.keys()]).toEqual(scenario === 'new choice' ? ['0'] : ['0', '1']);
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
        const remaining = matching(request).length;
        await delayed;
        if (scenario === 'failed') {
            throw new Error('Count unavailable');
        }
        return remaining;
    });
    fetcher.baseFilter = { $not: { id: '2' } };
    fetcher.totalFilteredCount = 2;
    fetcher.objects = [items[0]];
    await nextTick();
    expect(count).toHaveBeenCalledOnce();
    const cancel = new InMemoryTableAction<Item>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
    const opened = selection.buildMenuSelection();
    expect.soft(selection.getExpectedSelectionLength()).toBe(0);
    expect.soft(cancel.isDisabled(selection.hasSelection.value, opened.selection)).toBe(true);

    stored.push(items[3]);
    finish();
    await afterScroll();
    await cancel.handle(opened.selection);
    expect(cancel.handler).not.toHaveBeenCalled();
    expect(selection.hasSelection.value).toBe(false);
    await cancel.handle(selection.buildMenuSelection().selection);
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
    const openMenu = () => {
        document.querySelector<HTMLButtonElement>('[data-testid=more-button]')!.click();
        return present.mock.calls.at(-1)![0].components[0].properties;
    };
    const first = () => document.querySelector<HTMLInputElement>('[data-testid=table-row] input');
    await expect.poll(() => table.objects.length).toBe(10);
    const all = openMenu();
    await all.actions.find((action: TableAction<Item>) => action.name === $t('%eH')).handle(all.selection);
    await expect.poll(() => first()?.checked).toBe(true);
    first()!.click();
    const search = document.querySelector<HTMLInputElement>('[data-testid=search-input]')!;
    await userEvent.fill(search, 'Peeters');
    await expect.poll(() => table.totalFilteredCount).toBe(120);
    await expect.poll(() => first()?.checked).toBe(true);
    expect(table.objects.length).toBeLessThan(120);
    const filtered = openMenu();
    expect(filtered.actions.map((action: TableAction<Item>) => action.name)).toContain($t('%126'));
    expect([...filtered.selection.markedRows.keys()]).toEqual(['0']);
    await userEvent.fill(search, '');
    await expect.poll(() => table.totalFilteredCount).toBe(121);
    await expect.poll(() => first()?.checked).toBe(false);
    expect([...openMenu().selection.markedRows.keys()]).toEqual(['0']);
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
    if (columns) {
        expect(handler).toHaveBeenLastCalledWith([], true);
    } else {
        expect(handler).toHaveBeenCalledOnce();
    }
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
