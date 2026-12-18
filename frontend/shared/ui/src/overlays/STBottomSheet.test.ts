import { afterEach, beforeEach, expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';
import STBottomSheet from './STBottomSheet.vue';

const viewport = { width: 390, height: 844 };
const handleBand = 20;
const spaceTop = 40;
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
    expect(surface.querySelector('.handle-band')?.getAttribute('aria-hidden')).toBe('true');
});

test('has no label when none is given', () => {
    const screen = render(STBottomSheet, { slots: { default: content(100) } });
    expect(getParts(screen.container).surface.hasAttribute('aria-label')).toBe(false);
});

test('rests at the bottom of the screen and is as high as short content plus the handle band', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(200) } });
    const rect = getParts(screen.container).surface.getBoundingClientRect();

    expect(rect.bottom).toBe(viewport.height);
    expect(rect.height).toBe(200 + handleBand);
    expect(rect.width).toBe(viewport.width);
});

test('puts the handle in its own band above the content', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(200) } });
    const { surface, scroller } = getParts(screen.container);
    const handle = surface.querySelector<HTMLElement>('.handle')!.getBoundingClientRect();
    const band = surface.querySelector<HTMLElement>('.handle-band')!;

    expect(handle.top - surface.getBoundingClientRect().top).toBe(7);
    expect(handle.bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().top);
    expect(getComputedStyle(band).touchAction).toBe('none');
});

test('leaves a fixed space below the top safe area above long content, which scrolls', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(2000) } });
    screen.container.style.setProperty('--st-safe-area-top', '47px');
    const { surface, scroller } = getParts(screen.container);

    expect(surface.getBoundingClientRect().top).toBe(47 + spaceTop);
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
    expect(surface.getBoundingClientRect().top).toBe(viewport.height - 300 - handleBand + 120);
    expect({ top: surface.offsetTop, height: surface.offsetHeight }).toEqual(before);
});

test('fades the backdrop while the sheet moves down, and keeps it when pulled up', async () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', offset: 0 }, slots: { default: content(400 - handleBand) } });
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
    expect(surface.getBoundingClientRect().height).toBe(134 + handleBand);
});

test('exposes the moving surface for the drag logic', () => {
    const exposed = ref<{ surface: HTMLElement | null } | null>(null);
    const Host = defineComponent({
        setup: () => () => h(STBottomSheet, { ref: exposed, label: 'Leeftijdsgroep' }, { default: content(100) }),
    });
    const screen = render(Host);

    expect(exposed.value?.surface).toBe(getParts(screen.container).surface);
});

test('sizes a view inside it to its content, up to the room the sheet has', async () => {
    // The parts of .st-view in @stamhoofd/scss that matter here: a full height without the sheet
    const style = document.createElement('style');
    style.textContent = '.st-view { display: flex; flex-direction: column; contain: strict; height: calc(var(--vh, 1vh) * 100); } .st-view > main { min-height: 0; overflow-y: auto; }';
    document.head.append(style);
    onTestFinished(() => style.remove());
    const view = (height: number) => () => h('div', { class: 'st-view' }, [
        h('main', [h('div', { style: { height: `${height}px` } })]),
    ]);
    const short = render(STBottomSheet, { slots: { default: view(150) } });
    expect(short.container.querySelector<HTMLElement>('.st-view')!.getBoundingClientRect().height).toBe(150);
    await short.unmount();

    const long = render(STBottomSheet, { slots: { default: view(3000) } });
    const surface = getParts(long.container).surface.getBoundingClientRect();
    expect(surface.top).toBe(spaceTop);
    expect(long.container.querySelector<HTMLElement>('.st-view')!.getBoundingClientRect().height).toBe(viewport.height - spaceTop - handleBand);
});

test('stays above the virtual keyboard: the sheet and a view inside it shrink', async () => {
    const style = document.createElement('style');
    style.textContent = '.st-view { display: flex; flex-direction: column; contain: strict; height: calc(var(--vh, 1vh) * 100); } .st-view > main { min-height: 0; overflow-y: auto; }';
    document.head.append(style);
    onTestFinished(() => style.remove());
    const view = () => h('div', { class: 'st-view' }, [h('main', [h('div', { style: { height: '3000px' } })])]);
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 0, bottom: 300 } }, slots: { default: view } });
    screen.container.style.setProperty('--st-safe-area-bottom', '34px');
    const { surface, scroller } = getParts(screen.container);

    const visibleBottom = viewport.height - 300;
    expect(surface.getBoundingClientRect().bottom).toBe(visibleBottom);
    expect(surface.getBoundingClientRect().top).toBe(spaceTop);
    expect(screen.container.querySelector<HTMLElement>('.st-view')!.getBoundingClientRect().height).toBe(visibleBottom - spaceTop - handleBand);
    // The keyboard covers the bottom safe area, and views inside should not make room for the keyboard again
    expect(getComputedStyle(scroller).paddingBottom).toBe('0px');
    expect(getComputedStyle(scroller).getPropertyValue('--keyboard-height')).toBe('0px');

    await screen.rerender({ label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 0, bottom: 0 } });
    expect(surface.getBoundingClientRect().bottom).toBe(viewport.height);
    expect(getComputedStyle(scroller).paddingBottom).toBe('34px');
});

test('follows the visible part of the screen when it is scrolled down', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 100, bottom: 200 } }, slots: { default: content(2000) } });
    const { surface, backdrop } = getParts(screen.container);

    expect(surface.getBoundingClientRect().top).toBe(100 + spaceTop);
    expect(surface.getBoundingClientRect().bottom).toBe(viewport.height - 200);
    expect(backdrop.getBoundingClientRect().top).toBe(100);
    expect(backdrop.getBoundingClientRect().bottom).toBe(viewport.height - 200);
});

test('uses the screen height it gets, not --vh, which leaves out the keyboard in browsers without dvh', () => {
    const style = document.createElement('style');
    style.textContent = '.st-view { display: flex; flex-direction: column; contain: strict; height: calc(var(--vh, 1vh) * 100); } .st-view > main { min-height: 0; overflow-y: auto; }';
    document.head.append(style);
    onTestFinished(() => style.remove());
    const view = () => h('div', { class: 'st-view' }, [h('main', [h('div', { style: { height: '3000px' } })])]);
    const screen = render(STBottomSheet, { props: { viewport: { height: viewport.height, top: 0, bottom: 300 } }, slots: { default: view } });
    // ViewportHelper sets --vh from visualViewport.height when the browser has no dvh
    screen.container.style.setProperty('--vh', `${(viewport.height - 300) / 100}px`);

    expect(screen.container.querySelector<HTMLElement>('.st-view')!.getBoundingClientRect().height).toBe(viewport.height - 300 - spaceTop - handleBand);
});

test('stays above the keyboard the app reports in --keyboard-height', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(2000) } });
    screen.container.style.setProperty('--keyboard-height', '320px');
    const { surface, scroller } = getParts(screen.container);

    expect(surface.getBoundingClientRect().bottom).toBe(viewport.height - 320);
    expect(getComputedStyle(scroller).getPropertyValue('--keyboard-height')).toBe('0px');
});
