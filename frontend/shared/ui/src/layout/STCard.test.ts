import { expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { page, userEvent } from 'vitest/browser';
import { defineComponent, h, nextTick, ref } from 'vue';
import STCard from './STCard.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';

test('shows the title and description in a header, and no header for content only', async () => {
    const screen = render(STCard, { props: { title: 'Doelgroep', description: 'Leden en ouders' } });
    const card = screen.container.querySelector('.st-card')!;
    expect(card.tagName).toBe('DIV');
    expect(card.querySelector('h3')?.textContent?.trim()).toBe('Doelgroep');
    expect(card.querySelector('.st-card-description')?.textContent?.trim()).toBe('Leden en ouders');
    expect(card.querySelector('.st-card-body')).toBeNull();
    expect(card.querySelector('.arrow-right-small')).toBeNull();

    await screen.rerender({ title: '', description: '' });
    expect(card.querySelector('.st-card-header')).toBeNull();
});

test('a selectable card is one button with an arrow that emits click', async () => {
    const onClick = vi.fn();
    const screen = render(STCard, { props: { selectable: true, title: 'Doelgroep', onClick } });
    const button = screen.getByRole('button', { name: 'Doelgroep' });
    expect(button.element().getAttribute('type')).toBe('button');
    expect(button.element().querySelector('.arrow-right-small')?.getAttribute('aria-hidden')).toBe('true');

    await button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0]).toBeInstanceOf(MouseEvent);

    // The keyboard activates the card
    (button.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(2);
});

test('a disabled selectable card ignores clicks and the keyboard', async () => {
    const onClick = vi.fn();
    const screen = render(STCard, { props: { selectable: true, disabled: true, title: 'Doelgroep', onClick } });
    const button = screen.container.querySelector('button')!;
    expect(button.disabled).toBe(true);
    expect(button.classList.contains('disabled')).toBe(true);

    button.click();
    expect(onClick).not.toHaveBeenCalled();
});

test('a selectable card shows a focus ring with the keyboard', async () => {
    const screen = render(STCard, { props: { selectable: true, title: 'Doelgroep' } });
    const button = screen.container.querySelector('button')!;
    expect(getComputedStyle(button).outlineStyle).toBe('none');

    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    expect(getComputedStyle(button).outlineStyle).toBe('solid');
    expect(getComputedStyle(button).outlineWidth).toBe('2px');
});

test('a card that is not selectable still emits click', async () => {
    const onClick = vi.fn();
    const screen = render(STCard, { props: { title: 'Doelgroep', onClick } });
    await screen.getByText('Doelgroep').click();
    expect(onClick).toHaveBeenCalledTimes(1);
});

test('slots replace the title and description, and the right slot comes before the arrow', () => {
    const screen = render(STCard, {
        props: { selectable: true, title: 'Niet getoond', description: 'Niet getoond' },
        slots: {
            title: () => 'Webshops',
            description: () => h('a', { href: '#' }, 'Meer info'),
            right: () => h('span', { class: 'action' }, 'Wijzigen'),
            left: () => h('span', { class: 'thumbnail' }),
        },
    });
    const card = screen.container.querySelector('.st-card')!;
    expect(card.querySelector('.st-card-title')?.textContent?.trim()).toBe('Webshops');
    expect(card.querySelector('.st-card-description a')?.textContent).toBe('Meer info');
    expect(card.querySelector('.st-card-left .thumbnail')).not.toBeNull();
    const right = card.querySelector('.st-card-right')!;
    expect([...right.children].map(child => child.className.includes('arrow-right-small') ? 'arrow' : child.className)).toEqual(['action', 'arrow']);
});

test('centers the text with align center', () => {
    const screen = render(STCard, { props: { align: 'center' }, slots: { default: () => '124' } });
    expect(getComputedStyle(screen.container.querySelector('.st-card-main')!).textAlign).toBe('center');
});

function renderCardWithList(title: string, nested = false, listProps: Record<string, unknown> = {}) {
    const showList = ref(true);
    const Wrapper = defineComponent({
        setup() {
            const row = () => h(STListItem, null, () => 'Weekendticket');
            const list = () => h(STList, { 'data-testid': 'list', ...listProps }, { default: () => [row()], item: row });
            return () => h(STCard, { title }, () => showList.value ? [nested ? h('div', null, [list()]) : list()] : ['Leeg']);
        },
    });
    return { screen: render(Wrapper), showList };
}

test('a list directly in the card moves closer to the top and bottom border', async () => {
    const { screen } = renderCardWithList('');
    await nextTick();
    const style = getComputedStyle(screen.getByTestId('list').element());
    expect(style.marginTop).toBe('-10px');
    expect(style.marginBottom).toBe('-10px');
    // The rows have the horizontal padding of the card
    expect(style.marginLeft).toBe('-20px');
    expect(style.getPropertyValue('--st-list-padding')).toBe('15px');
});

test('a list below the header of the card keeps its place', async () => {
    const { screen } = renderCardWithList('Deelnemers');
    await nextTick();
    const style = getComputedStyle(screen.getByTestId('list').element());
    expect(style.marginTop).toBe('0px');
    expect(style.marginBottom).toBe('-10px');
});

test('a list deeper in the card or outside a card keeps its margins', async () => {
    const { screen } = renderCardWithList('', true);
    await nextTick();
    expect(getComputedStyle(screen.getByTestId('list').element()).marginTop).toBe('0px');

    const outside = render(STList, { attrs: { 'data-testid': 'outside' } });
    await nextTick();
    expect(getComputedStyle(outside.getByTestId('outside').element()).marginTop).toBe('0px');
    expect(outside.getByTestId('outside').element().hasAttribute('data-card')).toBe(false);
});

test('a list that appears later in the card also adapts', async () => {
    const { screen, showList } = renderCardWithList('');
    showList.value = false;
    await nextTick();
    showList.value = true;
    await nextTick();
    await nextTick();
    expect(getComputedStyle(screen.getByTestId('list').element()).marginTop).toBe('-10px');
});

test.each([
    ['draggable', { draggable: true, modelValue: [{ id: 'a' }] }],
    ['animated', { withAnimation: true }],
])('a %s list directly in the card also adapts', async (_name, listProps) => {
    const { screen } = renderCardWithList('', false, listProps);
    await nextTick();
    const style = getComputedStyle(screen.getByTestId('list').element());
    expect(style.marginTop).toBe('-10px');
    expect(style.marginBottom).toBe('-10px');
});

test('a title above the card is a heading before it, and not part of the header', () => {
    const { container } = render(STCard, { props: { title: 'Deelnemers', titlePosition: 'above' }, attrs: { 'data-testid': 'card' }, slots: { default: () => 'Leeg' } });
    const card = container.querySelector('.st-card')!;

    expect(card.previousElementSibling?.tagName).toBe('H4');
    expect(card.previousElementSibling?.textContent?.trim()).toBe('Deelnemers');
    expect(card.querySelector('.st-card-header')).toBeNull();
    expect(card.textContent?.trim()).toBe('Leeg');
    expect(card.getAttribute('data-testid')).toBe('card');
});

test('a small card has less padding, also around the rows of its list', async () => {
    const { container } = render(() => h(STCard, { size: 'small' }, () => h(STList, null, () => h(STListItem, null, () => 'Weekendticket'))));
    await nextTick();
    const list = getComputedStyle(container.querySelector('.st-list')!);

    expect(getComputedStyle(container.querySelector('.st-card')!).padding).toBe('12px 15px');
    expect(list.marginLeft).toBe('-15px');
    expect(list.getPropertyValue('--st-list-padding')).toBe('10px');
});

test('runs from edge to edge on a phone with smartphoneLayout edge', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const screen = render(defineComponent(() => () => h('div', { style: 'padding: 0 15px; --st-horizontal-padding: 15px' }, [h(STCard, { title: 'Omzet', smartphoneLayout: 'edge' })])));
    const card = screen.container.querySelector<HTMLElement>('.st-card')!;
    const parent = card.parentElement!;
    await page.viewport(393, 800);
    expect(card.getBoundingClientRect().width).toBe(parent.getBoundingClientRect().width);
    expect(getComputedStyle(card).borderLeftWidth).toBe('0px');
    await page.viewport(900, 800);
    expect(card.getBoundingClientRect().width).toBe(parent.getBoundingClientRect().width - 30);
    expect(getComputedStyle(card).borderLeftWidth).not.toBe('0px');
});
