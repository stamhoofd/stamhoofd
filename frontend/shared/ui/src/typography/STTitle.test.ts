import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STTitle from './STTitle.vue';

test('renders a heading without class attribute, so the automatic view styles apply', () => {
    const screen = render(STTitle, { slots: { default: () => 'Leden' } });
    const heading = screen.container.querySelector('h1')!;

    expect(heading.textContent).toBe('Leden');
    expect(heading.hasAttribute('class')).toBe(false);
});

test('renders the prefix before the heading and the suffix inside it', () => {
    const screen = render(STTitle, {
        props: { level: 2, prefix: 'Groep' },
        slots: { default: () => 'Kapoenen', suffix: () => '24' },
    });

    const prefix = screen.container.querySelector('aside.style-title-prefix')!;
    expect(prefix.textContent?.trim()).toBe('Groep');
    expect(prefix.nextElementSibling?.tagName).toBe('H2');
    expect(screen.container.querySelector('h2 > .title-suffix')?.textContent).toBe('24');
});

test('puts actions next to the title', () => {
    const screen = render(STTitle, {
        props: { level: 2, size: 'larger' },
        attrs: { 'data-testid': 'title' },
        slots: {
            default: () => 'Verantwoordelijkheden',
            actions: () => h('button', { type: 'button' }, 'Toevoegen'),
        },
    });

    const heading = screen.getByTestId('title').element();
    expect(heading.className).toBe('larger style-with-button');
    expect(heading.querySelector(':scope > div:last-child > button')).not.toBeNull();
});

test('ignores the actions slot outside level 2, because only h2 has styles for it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const screen = render(STTitle, {
        props: { level: 1 },
        slots: {
            default: () => 'Leden',
            actions: () => h('button', { type: 'button' }, 'Toevoegen'),
        },
    });

    const heading = screen.container.querySelector('h1')!;
    expect(heading.hasAttribute('class')).toBe(false);
    expect(heading.querySelector('button')).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
});
