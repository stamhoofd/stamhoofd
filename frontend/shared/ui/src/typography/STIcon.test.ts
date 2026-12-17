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

test.each([['small', 14], ['medium', 20], ['large', 24]] as const)('sizes the %s glyph and its container together', (size, pixels) => {
    const { container } = render(STIcon, { props: { name: 'calendar', size } });
    const icon = container.querySelector('.icon')!;

    expect(getComputedStyle(icon).width).toBe(pixels + 'px');
    expect(getComputedStyle(icon, '::before').fontSize).toBe(pixels + 'px');
});
