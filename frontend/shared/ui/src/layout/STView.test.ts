import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STTitle from '../typography/STTitle.vue';
import STView from './STView.vue';

test('shows the title in the navigation bar and as the first heading of main', () => {
    const screen = render(STView, {
        props: { title: 'Instellingen' },
        slots: { default: () => h('p', 'Inhoud') },
    });

    expect(screen.container.querySelector('.st-navigation-bar h1')?.textContent?.trim()).toBe('Instellingen');
    expect(screen.container.querySelector('main > h1:first-child')?.textContent?.trim()).toBe('Instellingen');
    expect(screen.container.querySelector('.st-toolbar')).toBeNull();
});

test('replaces the heading with the title slot', () => {
    const screen = render(STView, {
        props: { title: 'Leden' },
        slots: {
            title: () => h(STTitle, { prefix: 'Werkjaar' }, () => 'Alle leden'),
        },
    });

    const main = screen.container.querySelector('main')!;
    expect(main.querySelector(':scope > aside.style-title-prefix:first-child + h1')?.textContent?.trim()).toBe('Alle leden');
    expect(main.querySelectorAll('h1')).toHaveLength(1);
});

test('renders a toolbar only when it has content and applies the width', () => {
    const screen = render(STView, {
        props: { title: 'Nieuwe groep', width: 'small', showTitle: false },
        slots: {
            'toolbar-right': () => h('button', { type: 'button', class: 'button primary' }, 'Opslaan'),
        },
    });

    expect(screen.container.querySelector('main.small')).not.toBeNull();
    expect(screen.container.querySelector('main h1')).toBeNull();
    expect(screen.container.querySelector('.st-toolbar .button.primary')?.textContent).toBe('Opslaan');
});

test('passes navigation slots to the navigation bar and supports the full width', () => {
    const screen = render(STView, {
        props: { title: 'Leden', width: 'full' },
        slots: {
            'navigation-right': () => h('button', { type: 'button', class: 'button icon add navigation' }),
            'navigation-footer': () => h('input', { type: 'search' }),
        },
    });

    expect(screen.container.querySelector('.st-view.full-width')).not.toBeNull();
    expect(screen.container.querySelector('.st-navigation-bar .right .button.add')).not.toBeNull();
    expect(screen.container.querySelector('.st-navigation-bar .footer input[type=search]')).not.toBeNull();
});
