import '../../.storybook/preview.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, nextTick } from 'vue';
import STMessageBox from '../feedback/STMessageBox.vue';
import STTitle from '../typography/STTitle.vue';
import STSection from './STSection.vue';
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
        props: { title: 'Nieuwe groep', width: 'small', hideTitle: true },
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

test('knows the height of its navigation bar as soon as it is mounted', async () => {
    // A NavigationController measures a pushed view in the first frame, before a ResizeObserver reports any size
    const screen = render(STView, {
        props: { title: 'Groepsleiding' },
        slots: {
            'navigation-right': () => h('button', { type: 'button', class: 'button navigation' }, 'Opslaan'),
        },
    });

    await nextTick();

    const view = screen.container.querySelector<HTMLElement>('.st-view')!;
    const bar = screen.container.querySelector<HTMLElement>('.st-navigation-bar')!;
    expect(bar.offsetHeight).toBeGreaterThan(0);
    expect(view.style.getPropertyValue('--st-navigation-bar-height')).toBe(`${bar.offsetHeight.toFixed(2)}px`);
});

test('lets taps through the empty header of a navigation bar without buttons', () => {
    const screen = render(STView, { props: { title: 'Filters' }, slots: { default: () => 'Inhoud' } });
    const header = screen.container.querySelector<HTMLElement>('.st-navigation-bar > .header')!;
    expect(getComputedStyle(header).pointerEvents).toBe('none');

    const withButton = render(STView, { props: { title: 'Filters' }, slots: { 'default': () => 'Inhoud', 'navigation-right': () => h('button', 'Wissen') } });
    const headers = withButton.container.querySelectorAll<HTMLElement>('.st-navigation-bar > .header');
    expect(getComputedStyle(headers[headers.length - 1]).pointerEvents).toBe('all');
});

test('shows the description below the title with 20 px of space below it', () => {
    const { container } = render(STView, {
        props: { title: 'Beveiligingssleutels', description: 'Alleen wie een sleutel heeft, kan die data openen.' },
        slots: { default: () => h('div', { class: 'content' }, 'Inhoud') },
    });
    const main = container.querySelector('main')!;
    const description = main.querySelector('.st-secondary-text')!;

    expect([...main.children].map(child => child.tagName)).toEqual(['H1', 'SPAN', 'DIV']);
    expect(description.textContent).toBe('Alleen wie een sleutel heeft, kan die data openen.');

    const text = description.querySelector('span')!.getBoundingClientRect();
    const content = main.querySelector('.content')!.getBoundingClientRect();
    expect(content.top - text.bottom).toBe(20);
});

test('renders no description element without a description', () => {
    const { container } = render(STView, { props: { title: 'Instellingen' } });

    expect(container.querySelector('.st-secondary-text')).toBeNull();
});

test.each([
    ['a section title', 40, () => h(STSection, { title: 'Beheerders' }, () => h('div', 'Inhoud')), 'h2'],
    ['a message box in a section without title', 20, () => h(STSection, null, () => h(STMessageBox, null, () => 'Melding')), '.info-box'],
] as const)('puts %s %i px below the description', (_, distance, section, selector) => {
    const { container } = render(STView, {
        props: { title: 'Toegang', description: 'Bepaal wie de gegevens kan zien.' },
        slots: { default: section },
    });
    const main = container.querySelector('main')!;
    const text = main.querySelector('.st-secondary-text > span')!.getBoundingClientRect();
    const content = main.querySelector(selector)!.getBoundingClientRect();

    expect(Math.round(content.top - text.bottom)).toBe(distance);
});
