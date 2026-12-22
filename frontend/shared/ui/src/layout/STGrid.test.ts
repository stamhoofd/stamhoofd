import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, h, nextTick, ref } from 'vue';
import STGrid from './STGrid.vue';
import STGridItem from './STGridItem.vue';

function row(props: Record<string, unknown>, title: string, price: string) {
    return h(STGridItem, props, {
        left: () => h('span', { class: 'thumbnail', style: 'display: block; width: 36px; height: 36px' }),
        default: () => title,
        middleRight: () => '1 x',
        right: () => price,
    });
}

test('lines up the columns of all rows', () => {
    const screen = render(STGrid, {
        slots: {
            default: () => [
                row({ 'data-testid': 'first' }, 'Inschrijving', '€ 45,00'),
                row({ 'data-testid': 'second' }, 'Een veel langere omschrijving', '€ 1.250,00'),
            ],
        },
    });
    const first = screen.getByTestId('first').element();
    const second = screen.getByTestId('second').element();
    for (const column of ['.left', '.middle', '.middle-right', '.right']) {
        expect(first.querySelector(column)!.getBoundingClientRect().left).toBe(second.querySelector(column)!.getBoundingClientRect().left);
    }
});

test('only renders the columns that have a slot', () => {
    const screen = render(STGridItem, { slots: { default: () => 'Inschrijving' } });
    const item = screen.container.querySelector('.st-grid-item')!;
    expect(item.tagName).toBe('ARTICLE');
    expect([...item.children].map(child => child.className)).toEqual(['middle', 'line']);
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
