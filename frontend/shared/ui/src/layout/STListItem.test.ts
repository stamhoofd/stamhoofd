import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import STListItem from './STListItem.vue';

test('renders the footer below the text and the right slot, above the divider', () => {
    const { container } = render(() => h(STListItem, null, {
        default: () => h('span', 'Welpen'),
        right: () => h('span', { style: 'display: inline-block; height: 60px' }, 'Volzet'),
        footer: () => h('span', 'Wachtlijst'),
    }));
    const main = container.querySelector('.st-list-item > .main')!;
    const footer = main.querySelector(':scope > .footer')!;
    expect(footer.textContent).toBe('Wachtlijst');
    expect(footer.nextElementSibling?.tagName).toBe('HR');
    expect(footer.getBoundingClientRect().top).toBeGreaterThanOrEqual(main.querySelector('.right')!.getBoundingClientRect().bottom);
});

test('renders no footer without the slot', () => {
    const { container } = render(() => h(STListItem, null, { default: () => 'Welpen' }));
    expect(container.querySelector('.footer')).toBeNull();
});

test('shows the click layer while pressed, and only for rows with the prop', async () => {
    const pressed = ref(false);
    const { container } = render(() => [
        h(STListItem, { pressed: pressed.value }, { default: () => 'Welpen' }),
        h(STListItem, null, { default: () => 'Kapoenen' }),
    ]);
    const [row, other] = container.querySelectorAll('.st-list-item');
    expect(getComputedStyle(row, '::before').opacity).toBe('0');
    expect(getComputedStyle(other, '::before').content).toBe('none');

    pressed.value = true;
    await nextTick();
    expect(getComputedStyle(row, '::before').opacity).toBe('1');
});

test('renders the title and description with the classes of the legacy markup, above the default slot', () => {
    const { container } = render(() => h(STListItem, { title: 'Welpen', description: '24 leden' }, {
        default: () => h('span', { class: 'extra' }, 'Wachtlijst'),
    }));
    const middle = container.querySelector('.st-list-item .middle')!;
    expect([...middle.children].map(element => `${element.tagName}.${element.className}:${element.textContent?.trim()}`)).toEqual([
        'H3.style-title-list:Welpen',
        'P.style-description-small:24 leden',
        'SPAN.extra:Wachtlijst',
    ]);
});

test('renders no title or description without the props', () => {
    const { container } = render(() => h(STListItem, null, { default: () => 'Welpen' }));
    expect(container.querySelector('.style-title-list')).toBeNull();
    expect(container.querySelector('.style-description-small')).toBeNull();
});

test('does not pass the title on as a tooltip of the row', () => {
    const { container } = render(() => h(STListItem, { title: 'Welpen' }));
    expect(container.querySelector('.st-list-item')!.hasAttribute('title')).toBe(false);
});
