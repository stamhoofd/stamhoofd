import '@stamhoofd/scss/components/icons.scss';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { drawnColor } from '../../tests/color.ts';
import STTag from './STTag.vue';

test('keeps the full label and hides the decorative icon from assistive technology', () => {
    const label = 'Afhalen aan de hoofdingang van het ontmoetingscentrum';
    const { container } = render(STTag, { props: { icon: 'location', label } });

    expect(container.textContent).toBe(label);
    expect(container.querySelector('.text')?.getAttribute('title')).toBe(label);
    expect(container.querySelector('.icon.location')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('[data-variant]')).toBeNull();
});

test('names an icon that adds something to the label', () => {
    const screen = render(STTag, { props: { icon: 'truck', iconLabel: 'Levering', label: 'za 13 feb' } });
    expect(screen.getByRole('img', { name: 'Levering' }).element()).toBeTruthy();
    expect(screen.container.textContent).toBe('za 13 feb');
});

test('shows the progress of a busy status instead of an icon', async () => {
    const screen = render(STTag, { props: { label: 'Bezig met verzenden', progress: 0 } });
    const ring = screen.container.querySelector('.st-progress-ring')!;
    expect(ring.getAttribute('data-loading')).toBe('');
    expect(screen.container.querySelector('.icon')).toBeNull();

    await screen.rerender({ label: 'Bezig met verzenden', progress: 0.5 });
    await vi.waitFor(() => expect(ring.hasAttribute('data-loading')).toBe(false));
    expect(screen.container.querySelector('.st-tag')!.getBoundingClientRect().height).toBe(24);
});

test.each([
    ['primary', '--color-primary'],
    ['secondary', '--color-secundary'],
    ['tertiary', '--color-tertiary'],
    ['success', '--color-success'],
    ['error', '--color-error'],
    ['warning', '--color-warning'],
] as const)('uses the %s token only for the icon', async (variant, token) => {
    const props: InstanceType<typeof STTag>['$props'] = { icon: 'clock', label: 'In behandeling' };
    const screen = render(STTag, { props });
    const text = 'rgb(90, 91, 92)';
    const accent = 'rgb(67, 45, 205)';
    screen.container.style.setProperty('--color-dark-lighter', text);
    screen.container.style.setProperty(token, accent);
    const icon = screen.container.querySelector('.icon.clock')!;
    const label = screen.container.querySelector('.text')!;
    // Gray is too light for the small text and icon
    expect(getComputedStyle(icon).color).toBe(text);
    expect(getComputedStyle(label).color).toBe(text);

    await screen.rerender({ ...props, variant });

    expect(drawnColor(getComputedStyle(icon).color)).toBe(accent);
    expect(getComputedStyle(label).color).toBe(text);
});

test('filled: colors the background, text and icon in the variant', async () => {
    const props: InstanceType<typeof STTag>['$props'] = { icon: 'success', label: 'Je komt', variant: 'success' };
    const screen = render(STTag, { props });
    const accent = 'rgb(67, 45, 205)';
    const text = 'rgb(20, 40, 60)';
    screen.container.style.setProperty('--color-success', accent);
    screen.container.style.setProperty('--color-success-dark', text);
    const tag = screen.container.querySelector('.st-tag')!;
    const { width, height } = tag.getBoundingClientRect();
    expect(getComputedStyle(tag).backgroundColor).toBe('rgba(0, 0, 0, 0)');

    await screen.rerender({ ...props, filled: true });

    expect(getComputedStyle(tag).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(tag).color).toBe(text);
    expect(getComputedStyle(tag.querySelector('.icon')!).color).toBe(accent);
    expect(tag.getBoundingClientRect().height).toBe(height);
    // Only the text is bolder
    expect(Math.abs(tag.getBoundingClientRect().width - width)).toBeLessThan(6);
});

test.each([[1280, 280], [390, 200]])('truncates the text without shrinking the icon at %i px', async (width, cap) => {
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(width, 800);
        const { container } = render(STTag, { props: {
            icon: 'location',
            label: 'Afhalen aan de hoofdingang van het ontmoetingscentrum',
        } });
        const tag = container.querySelector('.st-tag')!;
        const text = tag.querySelector('.text')!;
        const icon = tag.querySelector('.icon')!;

        expect(tag.getBoundingClientRect().width).toBe(cap);
        expect(tag.getBoundingClientRect().height).toBe(24);
        expect(icon.getBoundingClientRect().width).toBe(14);
        expect(getComputedStyle(icon, '::before').fontSize).toBe('14px');
        expect(getComputedStyle(text).fontSize).toBe('12px');
        expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
        expect(getComputedStyle(text).textOverflow).toBe('ellipsis');
        expect(getComputedStyle(text).overflow).toBe('hidden');
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});
