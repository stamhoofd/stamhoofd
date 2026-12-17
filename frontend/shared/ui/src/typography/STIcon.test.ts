import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STIcon from './STIcon.vue';

test('hides a decorative icon from assistive technology', () => {
    const { container } = render(STIcon, { props: { name: 'calendar' } });
    const icon = container.querySelector('.icon.calendar')!;

    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.hasAttribute('role')).toBe(false);
    expect(icon.hasAttribute('aria-label')).toBe(false);
});

test('exposes an independently meaningful icon as a named image', () => {
    const screen = render(STIcon, { props: { name: 'lock', label: 'Vergrendeld' } });
    const icon = screen.getByRole('img', { name: 'Vergrendeld' }).element();

    expect(icon.hasAttribute('aria-hidden')).toBe(false);
});

test.each([
    ['small', 'tiny', 16],
    ['medium', 'small', 20],
    ['large', '', 24],
    [undefined, '', 24],
] as const)('maps size %s to the legacy icon size %s', (size, legacySize, pixels) => {
    const { container } = render(STIcon, { props: { name: 'calendar', size } });
    const icon = container.querySelector('.icon')!;

    const legacy = document.createElement('span');
    legacy.className = 'icon calendar ' + legacySize;
    container.append(legacy);

    const glyph = getComputedStyle(icon, '::before');
    expect(glyph.content).toMatch(/^".+"$/);
    expect(glyph.content).toBe(getComputedStyle(legacy, '::before').content);
    expect(getComputedStyle(legacy).width).toBe(pixels + 'px');
    expect(getComputedStyle(icon).width).toBe(getComputedStyle(legacy).width);
    expect(glyph.fontSize).toBe(getComputedStyle(legacy, '::before').fontSize);
});

test('keeps the color of the surrounding text without a variant', () => {
    const screen = render(STIcon, { props: { name: 'clock' } });
    screen.container.style.color = 'rgb(1, 2, 3)';

    expect(screen.container.querySelector('.icon')!.hasAttribute('data-variant')).toBe(false);
    expect(getComputedStyle(screen.container.querySelector('.icon')!).color).toBe('rgb(1, 2, 3)');
});

test.each([
    ['primary', '--color-primary'],
    ['secondary', '--color-secundary'],
    ['tertiary', '--color-tertiary'],
    ['success', '--color-success'],
    ['error', '--color-error'],
    ['warning', '--color-warning'],
] as const)('colors the %s variant with its token', (variant, token) => {
    const screen = render(STIcon, { props: { name: 'clock', variant } });
    const accent = 'rgb(67, 45, 205)';
    screen.container.style.setProperty(token, accent);

    expect(getComputedStyle(screen.container.querySelector('.icon')!).color).toBe(accent);
});
