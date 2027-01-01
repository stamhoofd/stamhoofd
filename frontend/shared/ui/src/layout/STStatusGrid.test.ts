import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import STStatusGrid from './STStatusGrid.vue';

let size: { width: number; height: number };

beforeEach(async () => {
    size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(900, 600);
    // Not on the grid, where the previous test left it
    await userEvent.hover(document.documentElement, { position: { x: 890, y: 590 } } as any);
});

afterEach(async () => {
    await page.viewport(size.width, size.height);
});

const createRows = (count: number) => Array.from({ length: count }, (_, index) => ({ id: index.toString(), title: `Lid ${index}`, description: 'Peeters' }));
const createColumns = (count: number) => Array.from({ length: count }, (_, index) => ({ id: index.toString(), title: index.toString(), description: 'dec', tooltip: `Repetitie ${index}` }));

async function renderGrid({ rows = createRows(200), columns = createColumns(300), width = 600, rowsSelectable = false }: { rows?: ReturnType<typeof createRows>; columns?: (ReturnType<typeof createColumns>[number] & { isSelectable?: boolean })[]; width?: number; rowsSelectable?: boolean } = {}) {
    const onReachEnd = vi.fn();
    const onSelect = vi.fn();
    const onSelectRow = vi.fn();
    const shownColumns = ref(columns);
    render(() => h('div', { style: `width: ${width}px` }, h(STStatusGrid as any, {
        rows,
        columns: shownColumns.value,
        // Only empty on the diagonal
        getStatus: (row: { id: string }, column: { id: string }) => row.id === column.id ? null : { icon: 'success', variant: 'success', label: `r${row.id}c${column.id}.` },
        rowsLabel: 'Naam',
        style: 'height: 400px',
        rowsSelectable,
        onReachEnd,
        onSelect,
        onSelectRow,
    })));
    const grid = document.querySelector<HTMLElement>('.st-status-grid')!;
    await vi.waitFor(() => expect(grid.querySelectorAll('.cell').length).toBeGreaterThan(0));
    const scroll = async (left: number, top: number) => {
        grid.scrollTo(left, top);
        await vi.waitFor(() => expect([grid.scrollLeft, grid.scrollTop]).toEqual([left, top]));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await nextTick();
    };
    const status = (row: number, column: number) => grid.querySelector<HTMLElement>(`[aria-label="r${row}c${column}."]`);
    return { grid, scroll, status, onReachEnd, onSelect, onSelectRow, shownColumns };
}

test('draws only what is in view, at the same place as without scrolling', async () => {
    const { grid, scroll, status } = await renderGrid();
    expect(grid.querySelectorAll('.cell').length).toBeLessThan(1500);
    expect(status(0, 0)).toBeNull();
    expect(status(0, 1)).not.toBeNull();
    expect(status(100, 150)).toBeNull();

    await scroll(150 * 44, 100 * 44);
    const cell = status(101, 152)!.closest('.cell')!.getBoundingClientRect();
    const row = [...grid.querySelectorAll('.row')].find(row => row.textContent!.includes('Lid 101'))!;
    const header = [...grid.querySelectorAll('.column')].find(column => column.textContent!.startsWith('152'))!.getBoundingClientRect();
    expect(cell.left).toBeCloseTo(header.left, 0);
    expect(cell.top).toBeCloseTo(row.getBoundingClientRect().top, 0);
    expect(status(0, 1)).toBeNull();
    expect(grid.querySelectorAll('.cell').length).toBeLessThan(1500);
});

test('the header and the names stay in place, with a shadow once something is below them', async () => {
    const { grid, scroll } = await renderGrid();
    const getOpacity = (selector: string) => getComputedStyle(grid.querySelector(selector)!, '::after').opacity;
    expect([getOpacity('.header'), getOpacity('.row .name')]).toEqual(['0', '0']);

    await scroll(500, 0);
    await vi.waitFor(() => expect([getOpacity('.header'), getOpacity('.row .name')]).toEqual(['0', '1']));
    await scroll(500, 500);
    await vi.waitFor(() => expect([getOpacity('.header'), getOpacity('.row .name')]).toEqual(['1', '1']));
    const { left, top } = grid.getBoundingClientRect();
    expect(grid.querySelector('.row .name')!.getBoundingClientRect().left).toBe(left);
    expect(grid.querySelector('.header')!.getBoundingClientRect().top).toBe(top);
});

test('asks for more columns near the last one, also when there are too few to scroll', async () => {
    const { scroll, onReachEnd, shownColumns } = await renderGrid({ columns: createColumns(100) });
    expect(onReachEnd).not.toHaveBeenCalled();
    await scroll(80 * 44, 0);
    expect(onReachEnd).toHaveBeenCalled();

    onReachEnd.mockClear();
    shownColumns.value = createColumns(3);
    await vi.waitFor(() => expect(onReachEnd).toHaveBeenCalled());
});

test('the names get as wide as the longest one, also when it is not in view, up to a maximum', async () => {
    const getWidth = async (rows: ReturnType<typeof createRows>, width?: number) => {
        const { grid } = await renderGrid({ rows, width });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const result = grid.querySelector('.row .name')!.getBoundingClientRect().width;
        grid.remove();
        return result;
    };
    const short = await getWidth(createRows(100));
    const long = await getWidth([...createRows(99), { id: '99', title: 'Marie-Christine', description: 'Van den Broecke' }]);
    const veryLong = [...createRows(99), { id: '99', title: 'Lid', description: 'Van den Broecke-Vandenbussche-De Wilde-Verstraeten' }];
    expect(long).toBeGreaterThan(short + 20);
    expect(await getWidth(veryLong, 800)).toBe(250);
    expect(await getWidth(veryLong, 360)).toBeLessThan(170);
});

test('shows what a status is about while the mouse rests on it, and hides it while scrolling', async () => {
    const { status, scroll } = await renderGrid();
    await userEvent.hover(status(2, 3)!);
    await vi.waitFor(() => expect(document.querySelector('.st-tooltip')?.textContent).toContain('Repetitie 3'));
    await scroll(0, 100);
    await vi.waitFor(() => expect(document.querySelector('.st-tooltip')).toBeNull());
});

test('shows it with a tap too, and nothing for an empty cell', async () => {
    const { grid, status } = await renderGrid();
    status(1, 4)!.click();
    await vi.waitFor(() => expect(document.querySelector('.st-tooltip')?.textContent).toContain('Repetitie 4'));
    grid.querySelector<HTMLElement>('.row .cell')!.click();
    await vi.waitFor(() => expect(document.querySelector('.st-tooltip')).toBeNull());
});

test('hides it when the user taps something outside of the grid', async () => {
    const { status } = await renderGrid();
    status(1, 3)!.click();
    await vi.waitFor(() => expect(document.querySelector('.st-tooltip')?.textContent).toContain('Repetitie 3'));
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    await vi.waitFor(() => expect(document.querySelector('.st-tooltip')).toBeNull());
});

test('hides it when the arrow keys move to another status', async () => {
    const { status } = await renderGrid();
    const cell = status(1, 3)!.closest<HTMLElement>('.cell')!;
    cell.focus();
    await userEvent.keyboard('{Enter}');
    await vi.waitFor(() => expect(document.querySelector('.st-tooltip')?.textContent).toContain('Repetitie 3'));
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement).not.toBe(cell);
    await vi.waitFor(() => expect(document.querySelector('.st-tooltip')).toBeNull());
});

test('selects a status only in a column that allows it, also after scrolling', async () => {
    const { status, scroll, onSelect } = await renderGrid({ columns: createColumns(300).map((column, index) => ({ ...column, isSelectable: index % 2 === 0 })) });
    await scroll(150 * 44, 100 * 44);
    status(101, 152)!.click();
    expect(onSelect).toHaveBeenCalledOnce();
    const [row, column, element] = onSelect.mock.calls[0];
    expect([row.id, column.id]).toEqual(['101', '152']);
    expect(element.contains(status(101, 152))).toBe(true);

    status(101, 153)!.click();
    expect(onSelect).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(document.querySelector('.st-tooltip')?.textContent).toContain('Repetitie 153'));
});

test('selects a row by its name, only when asked', async () => {
    const { grid, onSelectRow } = await renderGrid({ rowsSelectable: true });
    grid.querySelectorAll<HTMLElement>('.row button')[2].click();
    expect(onSelectRow).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '2' }));
    grid.remove();
    expect((await renderGrid()).grid.querySelector('button')).toBeNull();
});

test('moves over the names and statuses with the arrow keys, and selects with Enter', async () => {
    const { grid, status, onSelect } = await renderGrid({ rowsSelectable: true, columns: createColumns(300).map(column => ({ ...column, isSelectable: true })) });
    grid.querySelector<HTMLElement>('.row button')!.focus();
    await userEvent.keyboard('{ArrowDown}{ArrowRight}');
    expect(document.activeElement!.contains(status(1, 0))).toBe(true);
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect.mock.calls[0].slice(0, 2).map(({ id }) => id)).toEqual(['1', '0']);

    // Scrolls along, and draws new columns on the way
    for (let i = 1; i <= 30; i++) {
        await userEvent.keyboard('{ArrowRight}');
        await vi.waitFor(() => expect(status(1, i + 1)).not.toBeNull());
    }
    const cell = document.activeElement!.getBoundingClientRect();
    expect(document.activeElement!.contains(status(1, 30))).toBe(true);
    expect(cell.right).toBeLessThanOrEqual(grid.getBoundingClientRect().right);
    expect(cell.left).toBeGreaterThanOrEqual(grid.querySelector('.row .name')!.getBoundingClientRect().right);
});
