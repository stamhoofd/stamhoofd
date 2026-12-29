import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, h, nextTick, ref } from 'vue';
import STGrid from './STGrid.vue';
import STGridItem from './STGridItem.vue';

test('only renders the columns that have a slot', () => {
    const screen = render(STGridItem, { slots: { default: () => 'Inschrijving' } });
    const item = screen.container.querySelector('.st-grid-item')!;
    expect(item.tagName).toBe('ARTICLE');
    expect([...item.children].map(child => child.className)).toEqual(['middle', 'line']);
});

test('the footer uses the width of all columns except the left one, without changing them', () => {
    const wide = () => h('div', { style: 'width: 250px; height: 40px' }, 'Melding');
    const row = (footer: boolean) => h(STGridItem, null, {
        left: () => 'A',
        default: () => 'Kaart',
        right: () => h('div', { style: 'width: 60px; height: 20px' }),
        ...(footer ? { footer: wide } : {}),
    });
    const width = (footer: boolean) => {
        const { container } = render(() => h('div', { style: 'width: 300px' }, h(STGrid, null, { default: () => [row(footer), row(false)] })));
        const item = container.querySelector('.st-grid-item')!;
        const rect = (name: string) => item.querySelector(`:scope > .${name}`)?.getBoundingClientRect();
        return { middle: rect('middle')!, right: rect('right')!, footer: rect('footer'), line: rect('line')! };
    };
    const without = width(false);
    const { middle, right, footer, line } = width(true);
    expect(right.right).toBeCloseTo(without.right.right, 0);
    expect(footer!.left).toBeCloseTo(middle.left, 0);
    expect(footer!.right).toBeCloseTo(right.right, 0);
    expect(footer!.top).toBeGreaterThanOrEqual(right.bottom);
    expect(line.top).toBeGreaterThanOrEqual(footer!.bottom);
});

test('a selectable row is a button that emits click, also with the keyboard', async () => {
    const onClick = vi.fn();
    const screen = render(STGridItem, { props: { selectable: true, onClick }, slots: { default: () => 'Inschrijving' } });
    const button = screen.getByRole('button', { name: 'Inschrijving' });
    expect(button.element().getAttribute('type')).toBe('button');
    expect(button.element().classList.contains('hoverable')).toBe(true);

    await button.click();
    expect(onClick).toHaveBeenCalledTimes(1);

    (button.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(2);
});

test('a disabled selectable row and a row with its own element are no button', () => {
    const disabled = render(STGridItem, { props: { selectable: true, disabled: true }, slots: { default: () => 'Inschrijving' } });
    expect(disabled.container.querySelector('.st-grid-item')!.tagName).toBe('ARTICLE');

    const label = render(STGridItem, { props: { selectable: true, elementName: 'label' }, slots: { default: () => 'Inschrijving' } });
    const element = label.container.querySelector('.st-grid-item')!;
    expect(element.tagName).toBe('LABEL');
    expect(element.classList.contains('hoverable')).toBe(true);
});

test('passes classes and attributes to the row', () => {
    const screen = render(STGridItem, { attrs: { 'class': 'price-grid header', 'data-testid': 'row' }, slots: { default: () => 'Omschrijving' } });
    const item = screen.getByTestId('row').element();
    expect(item.classList.contains('st-grid-item')).toBe(true);
    expect(item.classList.contains('price-grid')).toBe(true);
    expect(getComputedStyle(item).fontWeight).toBe('600');
});

test('a row with a contextmenu listener shows the pressed state on a right click, also when the listener is added later', async () => {
    const onContextmenu = vi.fn((event: MouseEvent) => event.preventDefault());
    const enabled = ref(false);
    const Wrapper = defineComponent({
        setup() {
            return () => h(STGridItem, { 'data-testid': 'row', ...(enabled.value ? { onContextmenu } : {}) }, () => 'Inschrijving');
        },
    });
    const screen = render(Wrapper);
    const item = screen.getByTestId('row').element();
    expect(item.classList.contains('rightClickable')).toBe(false);

    enabled.value = true;
    await nextTick();
    expect(item.classList.contains('rightClickable')).toBe(true);

    item.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(onContextmenu).toHaveBeenCalledTimes(1);
    expect(item.classList.contains('right-click')).toBe(true);
    await vi.waitFor(() => expect(item.classList.contains('right-click')).toBe(false));
});

test('calls every listener when several contextmenu listeners are merged', () => {
    const first = vi.fn();
    const second = vi.fn();
    const screen = render(STGridItem, { props: { onContextmenu: [first, second] }, attrs: { 'data-testid': 'row' }, slots: { default: () => 'Inschrijving' } });
    screen.getByTestId('row').element().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
});

test('a selectable row shows a focus ring with the keyboard', async () => {
    const screen = render(STGridItem, { props: { selectable: true }, slots: { default: () => 'Inschrijving' } });
    const button = screen.container.querySelector('button')!;
    expect(getComputedStyle(button, '::after').outlineStyle).toBe('none');

    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    expect(getComputedStyle(button, '::after').outlineStyle).toBe('solid');
    expect(getComputedStyle(button, '::after').outlineWidth).toBe('2px');
});
