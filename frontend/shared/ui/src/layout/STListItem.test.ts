import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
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
