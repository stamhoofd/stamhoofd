import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { drawnColor } from '../../tests/color.ts';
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

const sizes = [
    ['small', 'tiny', 16],
    ['medium', 'small', 20],
    ['large', '', 24],
    [undefined, '', 24],
] as const;

// Clock has a bold glyph, which the smallest size uses
test.each(['calendar', 'clock'].flatMap(name => sizes.map(([size, legacySize, pixels]) => ({ name, size, legacySize, pixels }))))('maps $name with size $size to the legacy icon size $legacySize', ({ name, size, legacySize, pixels }) => {
    const { container } = render(STIcon, { props: { name, size } });
    const icon = container.querySelector('.icon')!;

    const legacy = document.createElement('span');
    legacy.className = `icon ${name} ${legacySize}`;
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

    expect(drawnColor(getComputedStyle(screen.container.querySelector('.icon')!).color)).toBe(accent);
});

test.each([
    ['primary', 'primary', '--color-primary'],
    ['secondary', 'secundary', '--color-secundary'],
    ['tertiary', 'tertiary', '--color-tertiary'],
    ['success', 'green', '--color-success'],
    ['error', 'red', '--color-error'],
    ['warning', 'yellow', '--color-warning'],
] as const)('makes the %s variant darker by the same step as every color, like the legacy %s class', (variant, legacyClass, token) => {
    const { container } = render(STIcon, { props: { name: 'clock', variant } });
    const legacy = document.createElement('span');
    legacy.className = 'icon clock ' + legacyClass;
    container.append(legacy);
    container.style.setProperty('--on-background-lightness-factor', '0.5');
    container.style.setProperty('--on-background-max-lightness', '0.4');

    const lightness = (color: string) => {
        container.style.setProperty(token, color);
        const icon = getComputedStyle(container.querySelector('.st-icon')!).color;
        expect(getComputedStyle(legacy).color).toBe(icon);
        return Number(/^oklch\(([\d.]+) /.exec(icon)?.[1]);
    };

    expect(lightness('oklch(0.6 0.1 80)')).toBeCloseTo(0.3);
    // A very light color goes down to the maximum
    expect(lightness('oklch(0.9 0.1 80)')).toBeCloseTo(0.4);
});

test.each([
    ['small', 'tiny'],
    ['medium', 'small'],
] as const)('draws the outline of the legacy stroke class at size %s', (size, legacySize) => {
    const { container } = render(STIcon, { props: { name: 'clock', size, outlined: true } });
    container.style.setProperty('--color-background', 'rgb(1, 2, 3)');
    const legacy = document.createElement('span');
    legacy.className = 'icon clock stroke ' + legacySize;
    container.append(legacy);

    const outline = getComputedStyle(container.querySelector('.st-icon')!, '::after');
    const legacyOutline = getComputedStyle(legacy, '::after');
    expect(outline.content).toMatch(/^".+"$/);
    expect(outline.getPropertyValue('-webkit-text-stroke-color')).toBe('rgb(1, 2, 3)');
    for (const property of ['content', 'font-family', 'font-size', 'line-height', 'color', 'z-index', '-webkit-text-stroke-color', '-webkit-text-stroke-width']) {
        expect(outline.getPropertyValue(property)).toBe(legacyOutline.getPropertyValue(property));
    }
});

test('the outline follows the glyph of a platform', () => {
    const { container } = render(STIcon, { props: { name: 'more', outlined: true } });
    const icon = container.querySelector('.icon')!;
    const defaultGlyph = getComputedStyle(icon, '::before').content;

    document.body.classList.add('web-iOS');
    try {
        expect(getComputedStyle(icon, '::before').content).not.toBe(defaultGlyph);
        expect(getComputedStyle(icon, '::after').content).toBe(getComputedStyle(icon, '::before').content);
    } finally {
        document.body.classList.remove('web-iOS');
    }
});

test('has no outline by default', () => {
    const { container } = render(STIcon, { props: { name: 'clock', size: 'small' } });

    expect(getComputedStyle(container.querySelector('.icon')!, '::after').content).toBe('none');
});
