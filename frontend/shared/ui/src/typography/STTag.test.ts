import '@stamhoofd/scss/components/icons.scss';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import STTag from './STTag.vue';

test('keeps the full label and hides the decorative icon from assistive technology', () => {
    const label = 'Afhalen aan de hoofdingang van het ontmoetingscentrum';
    const { container } = render(STTag, { props: { icon: 'location', label } });

    expect(container.textContent).toBe(label);
    expect(container.querySelector('.text')?.getAttribute('title')).toBe(label);
    expect(container.querySelector('.icon.location')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('[data-variant]')).toBeNull();
});

test('emphasizes only the icon when a variant is set', async () => {
    const props: InstanceType<typeof STTag>['$props'] = { icon: 'clock', label: 'In behandeling' };
    const screen = render(STTag, { props });
    const dark = 'rgb(35, 38, 51)';
    screen.container.style.setProperty('--color-dark', dark);
    const icon = screen.container.querySelector('.icon.clock')!;
    const text = screen.container.querySelector('.text')!;
    const iconColor = getComputedStyle(icon).color;
    expect(getComputedStyle(text).color).toBe(dark);

    await screen.rerender({ ...props, variant: 'secondary' });

    expect(getComputedStyle(icon).color).not.toBe(iconColor);
    expect(getComputedStyle(text).color).toBe(dark);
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
    }
    finally {
        await page.viewport(innerWidth, innerHeight);
    }
});
