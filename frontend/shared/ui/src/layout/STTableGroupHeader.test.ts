import '@stamhoofd/scss/base/dark-modus.scss';
import '@stamhoofd/scss/base/fonts.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import STTableGroupHeader from './STTableGroupHeader.vue';

test('omitting expanded and count gives a static label without an arrow', async () => {
    const { container } = render(STTableGroupHeader, { props: { label: 'Afhalen' } });
    await expect.element(page.getByRole('heading', { name: 'Afhalen', level: 2 })).toBeVisible();
    expect(container.textContent).toBe('Afhalen');
    expect(container.querySelector('button, .icon, [aria-expanded]')).toBeNull();
});

test('requests a change by pointer and keyboard and keeps the count visible', async () => {
    const update = vi.fn();
    const props = { 'label': 'Nieuw', 'count': 3, 'expanded': true, 'onUpdate:expanded': update };
    const screen = render(STTableGroupHeader, { props });
    const button = page.getByRole('button', { name: 'Nieuw 3' });
    await button.click();
    expect(update).toHaveBeenCalledExactlyOnceWith(false);
    await expect.element(button).toHaveAttribute('aria-expanded', 'true');
    await screen.rerender({ ...props, expanded: false });
    await expect.element(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.container.querySelector('.arrow-right-small')).toBeTruthy();
    await userEvent.keyboard('{Enter}');
    expect(update).toHaveBeenLastCalledWith(true);
});

test('distinguishes loading from a zero count', async () => {
    const props: InstanceType<typeof STTableGroupHeader>['$props'] = { label: 'Nieuw', count: null };
    const screen = render(STTableGroupHeader, { props });
    expect(screen.container.querySelector('[aria-busy]')).toBeTruthy();
    await screen.rerender({ label: 'Nieuw', count: 0 });
    expect(screen.container.querySelector('[aria-busy]')).toBeNull();
    expect(screen.container.textContent).toContain('0');
});

test('keeps the count inside a narrow grid cell with a long label', async () => {
    const label = 'Een lange groepsnaam die nooit helemaal kan passen';
    const { container } = render(STTableGroupHeader, { props: { expanded: true, icon: 'success', label, count: '1.234.567' } });
    container.style.display = 'grid';
    container.style.width = '240px';
    await expect.element(container.querySelector<HTMLElement>('.icon.success')).toBeVisible();
    const title = page.getByText(label);
    await expect.element(title).toBeVisible();
    const text = title.element();
    expect(text.clientWidth).toBeGreaterThan(0);
    expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
    expect(getComputedStyle(text).textOverflow).toBe('ellipsis');

    const count = page.getByText('1.234.567');
    await expect.element(count).toBeVisible();
    const element = count.element();
    const header = page.getByRole('button').element().getBoundingClientRect();
    expect(element.getBoundingClientRect().left).toBeGreaterThanOrEqual(header.left);
    expect(element.getBoundingClientRect().right).toBeLessThanOrEqual(header.right);
    expect(element.scrollWidth).toBe(element.clientWidth);
    expect(container.scrollWidth).toBe(240);
});

function baseline(element: Element) {
    const marker = document.createElement('span');
    marker.style.display = 'inline-block';
    element.prepend(marker);
    const top = marker.getBoundingClientRect().top;
    marker.remove();
    return top;
}

test('centres the visible title and count on the icons with one baseline', async () => {
    const { container } = render(STTableGroupHeader, { props: { expanded: true, label: 'Nieuw', icon: 'dot', count: 3 } });
    container.style.fontFamily = 'Metropolis';
    const button = page.getByRole('button').element();
    const label = page.getByText('Nieuw').element();
    const count = page.getByText('3').element();
    const context = document.createElement('canvas').getContext('2d')!;

    for (const element of [label, count]) {
        const style = getComputedStyle(element);
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        expect((await document.fonts.load(context.font)).length).toBeGreaterThan(0);
        const metrics = context.measureText(element.textContent!);
        const centre = baseline(element) + (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2;
        expect(Math.abs(centre - button.getBoundingClientRect().top - 17)).toBeLessThanOrEqual(1);
    }
    expect(baseline(label)).toBe(baseline(count));
});

test.each([[390, 30], [550, 30], [551, 42], [768, 42], [1280, 42]])('aligns the indicator and content at %i px', async (width, inset) => {
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(width, 800);
        const props = { expanded: true, label: 'Nieuw', icon: 'dot' };
        const screen = render(STTableGroupHeader, { props });
        const header = page.getByRole('button').element().getBoundingClientRect();
        const arrow = screen.container.querySelector('.arrow-down-small')!.getBoundingClientRect();
        expect(header.height).toBe(34);
        expect(arrow.left + arrow.width / 2 - header.left).toBe(18);
        for (const icon of [arrow, screen.container.querySelector('.dot')!.getBoundingClientRect()]) {
            expect(icon.top + icon.height / 2 - header.top).toBe(17);
        }
        expect(screen.container.querySelector('.dot')!.getBoundingClientRect().left - header.left).toBe(inset);
        await screen.rerender({ ...props, expanded: false, icon: '' });
        expect(page.getByText('Nieuw').element().getBoundingClientRect().left - header.left).toBe(inset);
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test.each([
    ['light', 'rgba(0, 0, 0, 0.1)'],
    ['dark', 'rgba(255, 255, 255, 0.05)'],
])('tints loading counts on every group background in the %s theme', async (theme, overlay) => {
    const original = document.body.className;
    try {
        document.body.classList.remove('light', 'dark');
        document.body.classList.add(theme);
        const props: InstanceType<typeof STTableGroupHeader>['$props'] = { label: 'Afhalen', count: null };
        const screen = render(STTableGroupHeader, { props });
        const header = page.getByRole('heading').element();
        const skeleton = header.querySelector('[aria-busy]')!;
        const backgrounds = new Set<string>();
        for (const variant of [undefined, 'primary', 'secondary', 'tertiary', 'success', 'error'] as const) {
            await screen.rerender({ ...props, variant });
            const background = getComputedStyle(header).backgroundColor;
            expect(background).not.toBe('rgba(0, 0, 0, 0)');
            expect(backgrounds.has(background)).toBe(false);
            backgrounds.add(background);
            expect(getComputedStyle(skeleton).backgroundColor).toBe(overlay);
        }
    } finally {
        document.body.className = original;
    }
});
