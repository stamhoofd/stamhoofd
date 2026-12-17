import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STBottomSheet from './STBottomSheet.vue';

const viewport = { width: 390, height: 844 };
const original = { width: window.innerWidth, height: window.innerHeight };

beforeEach(async () => {
    await page.viewport(viewport.width, viewport.height);
});

afterEach(async () => {
    await page.viewport(original.width, original.height);
});

function content(height: number) {
    return () => h('div', { 'style': { height: `${height}px` }, 'data-testid': 'content' }, 'Inhoud');
}

function getParts(container: HTMLElement) {
    return {
        surface: container.querySelector<HTMLElement>('[role=dialog]')!,
        backdrop: container.querySelector<HTMLElement>('[data-testid=bottom-sheet-backdrop]')!,
        scroller: container.querySelector<HTMLElement>('.content')!,
    };
}

test('shows the content in a labelled modal dialog with a decorative handle', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(100) } });
    const { surface } = getParts(screen.container);

    expect(surface.getAttribute('aria-modal')).toBe('true');
    expect(surface.getAttribute('aria-label')).toBe('Leeftijdsgroep');
    expect(surface.querySelector('[data-testid=content]')?.textContent).toBe('Inhoud');
    expect(surface.querySelector('.handle')?.getAttribute('aria-hidden')).toBe('true');
});

test('rests at the bottom of the screen and is as high as short content', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(200) } });
    const rect = getParts(screen.container).surface.getBoundingClientRect();

    expect(rect.bottom).toBe(viewport.height);
    expect(rect.height).toBe(200);
    expect(rect.width).toBe(viewport.width);
});

test('leaves a quarter of the screen free above long content, which scrolls', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(2000) } });
    const { surface, scroller } = getParts(screen.container);

    expect(surface.getBoundingClientRect().top).toBe(viewport.height / 4);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(getComputedStyle(scroller).overflowY).toBe('auto');
    expect(getComputedStyle(scroller).overscrollBehaviorY).toBe('contain');
});

test('draws the offset with a transform, without changing the layout', async () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', offset: 0 }, slots: { default: content(300) } });
    const { surface } = getParts(screen.container);
    const before = { top: surface.offsetTop, height: surface.offsetHeight };

    await screen.rerender({ label: 'Leeftijdsgroep', offset: 120 });

    expect(surface.style.transform).toBe('translate3d(0px, 120px, 0px)');
    expect(surface.getBoundingClientRect().top).toBe(viewport.height - 300 + 120);
    expect({ top: surface.offsetTop, height: surface.offsetHeight }).toEqual(before);
});

test('fades the backdrop while the sheet moves down, and keeps it when pulled up', async () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', offset: 0 }, slots: { default: content(400) } });
    const { backdrop } = getParts(screen.container);
    expect(Number(getComputedStyle(backdrop).opacity)).toBe(1);

    await screen.rerender({ label: 'Leeftijdsgroep', offset: 100 });
    await expect.poll(() => Number(backdrop.style.opacity)).toBe(0.75);

    await screen.rerender({ label: 'Leeftijdsgroep', offset: 500 });
    expect(Number(backdrop.style.opacity)).toBe(0);

    await screen.rerender({ label: 'Leeftijdsgroep', offset: -20 });
    expect(Number(backdrop.style.opacity)).toBe(1);
});

test('fills the gap below the sheet when it is pulled up', async () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', offset: -30 }, slots: { default: content(200) } });
    const { surface } = getParts(screen.container);
    const filler = getComputedStyle(surface, '::after');

    expect(filler.content).toBe('""');
    expect(filler.backgroundColor).toBe(getComputedStyle(surface).backgroundColor);
    expect(parseFloat(filler.height)).toBeGreaterThanOrEqual(30);
});

test('emits close on a tap next to the sheet, not on a tap in the sheet', async () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(200) } });
    const { surface, backdrop } = getParts(screen.container);

    surface.click();
    expect(screen.emitted('close')).toBeUndefined();

    backdrop.click();
    expect(screen.emitted('close')).toHaveLength(1);
});

test('pads the bottom safe area once, in the scrolling content', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(100) } });
    screen.container.style.setProperty('--st-safe-area-bottom', '34px');
    screen.container.style.setProperty('--st-safe-area-top', '47px');
    const { surface, scroller } = getParts(screen.container);
    const inner = scroller.querySelector<HTMLElement>('[data-testid=content]')!;

    expect(getComputedStyle(scroller).paddingBottom).toBe('34px');
    expect(getComputedStyle(inner).getPropertyValue('--st-safe-area-bottom')).toBe('0px');
    expect(getComputedStyle(inner).getPropertyValue('--st-safe-area-top')).toBe('0px');
    expect(surface.getBoundingClientRect().height).toBe(134);
});
