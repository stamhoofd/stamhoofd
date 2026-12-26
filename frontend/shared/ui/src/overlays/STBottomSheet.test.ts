import { afterEach, beforeEach, expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { defineComponent, h, provide, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STInheritComponent from '../containers/STInheritComponent.vue';
import STView from '../layout/STView.vue';
import STBottomSheet from './STBottomSheet.vue';

const viewport = { width: 390, height: 844 };
const handleBand = 20;
const spaceTop = 40;
const original = { width: window.innerWidth, height: window.innerHeight };
// The parts of .st-view in @stamhoofd/scss that matter here, which STView gets from there: a full height without the
// sheet, main scrolls and pads the bottom safe area or the keyboard at its end
const viewStyle = '.st-view { display: flex; flex-direction: column; contain: strict; height: calc(var(--vh, 1vh) * 100); } .st-view > main { min-height: 0; overflow-y: auto; padding-bottom: max(var(--st-safe-area-bottom, 0px), var(--keyboard-height, 0px)); }';

function addViewStyle() {
    const style = document.createElement('style');
    style.textContent = viewStyle;
    document.head.append(style);
    onTestFinished(() => style.remove());
}

beforeEach(async () => {
    await page.viewport(viewport.width, viewport.height);
});

afterEach(async () => {
    await page.viewport(original.width, original.height);
});

function content(height: number) {
    return () => h('div', { 'style': { height: `${height}px` }, 'data-testid': 'content' }, 'Inhoud');
}

/** The length a custom property resolves to inside `element`. Unregistered properties keep their calc() as text. */
function resolveLength(element: HTMLElement, property: string) {
    const probe = document.createElement('div');
    probe.style.position = 'absolute';
    probe.style.height = `var(${property})`;
    element.append(probe);
    const height = probe.getBoundingClientRect().height;
    probe.remove();
    return `${height}px`;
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

test('rests at the bottom of the screen and is as high as short content', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(200) } });
    const rect = getParts(screen.container).surface.getBoundingClientRect();

    expect(rect.bottom).toBe(viewport.height);
    expect(rect.height).toBe(200);
    expect(rect.width).toBe(viewport.width);
});

test('lays the handle over the top of the content, which pads it as its top safe area', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(200) } });
    screen.container.style.setProperty('--st-safe-area-top', '47px');
    const { surface, scroller } = getParts(screen.container);
    const inner = scroller.querySelector<HTMLElement>('[data-testid=content]')!;
    const handle = surface.querySelector<HTMLElement>('.handle')!.getBoundingClientRect();
    const band = surface.querySelector<HTMLElement>('.handle-band')!;

    // The content starts at the top of the sheet, so the navigation bar of a view continues below the handle
    expect(scroller.getBoundingClientRect().top).toBe(surface.getBoundingClientRect().top);
    expect(handle.top - surface.getBoundingClientRect().top).toBe(7);
    expect(band.getBoundingClientRect().height).toBe(handleBand);
    expect(getComputedStyle(inner).getPropertyValue('--st-safe-area-top')).toBe(`${handleBand}px`);
    expect(document.elementFromPoint(handle.left + 1, handle.top + 1)?.closest('.handle-band')).toBe(band);
    expect(getComputedStyle(band).touchAction).toBe('none');
    expect(getComputedStyle(band).userSelect).toBe('none');
    expect(getComputedStyle(band).cursor).toBe('grab');
    expect(getComputedStyle(scroller).borderTopLeftRadius).toBe(getComputedStyle(surface).borderTopLeftRadius);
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

test('leaves the transform and the opacity alone without an offset, so BottomSheet.vue can move the sheet', async () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(300) } });
    const { surface, backdrop } = getParts(screen.container);
    surface.style.transform = 'translate3d(0px, 50px, 0px)';
    backdrop.style.opacity = '0.5';

    await screen.rerender({ label: 'Filters' });

    expect(surface.getAttribute('aria-label')).toBe('Filters');
    expect(surface.style.transform).toBe('translate3d(0px, 50px, 0px)');
    expect(backdrop.style.opacity).toBe('0.5');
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

test('leaves the bottom safe area to the content, like a screen does', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(100) } });
    screen.container.style.setProperty('--st-safe-area-bottom', '34px');
    screen.container.style.setProperty('--st-safe-area-top', '47px');
    const { surface, scroller } = getParts(screen.container);
    const inner = scroller.querySelector<HTMLElement>('[data-testid=content]')!;

    expect(getComputedStyle(scroller).paddingBottom).toBe('0px');
    expect(getComputedStyle(inner).getPropertyValue('--st-safe-area-bottom')).toBe('34px');
    expect(resolveLength(inner, '--keyboard-height')).toBe('0px');
    expect(getComputedStyle(inner).getPropertyValue('--st-safe-area-top')).toBe(`${handleBand}px`);
    expect(surface.getBoundingClientRect().height).toBe(100);
});

test('keeps the handle above a view with a background and a z-index, such as a view that slides in', () => {
    // Like a view in a navigation controller during a push, which is positioned with z-index 1000
    const slidingView = () => h('div', { style: { position: 'relative', zIndex: '1000', height: '200px', background: 'white' } }, 'Inhoud');
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: slidingView } });
    const band = screen.container.querySelector<HTMLElement>('.handle-band')!;
    const handle = band.querySelector<HTMLElement>('.handle')!.getBoundingClientRect();

    expect(document.elementFromPoint(handle.left + 1, handle.top + 1)?.closest('.handle-band')).toBe(band);
});

test('exposes the moving surface and the handle for the drag logic', () => {
    const exposed = ref<{ surface: HTMLElement | null; handle: HTMLElement | null } | null>(null);
    const Host = defineComponent({
        setup: () => () => h(STBottomSheet, { ref: exposed, label: 'Leeftijdsgroep' }, { default: content(100) }),
    });
    const screen = render(Host);

    expect(exposed.value?.surface).toBe(getParts(screen.container).surface);
    expect(exposed.value?.handle).toBe(screen.container.querySelector('.handle-band'));
});

test('sizes a view inside it to its content, up to the room the sheet has', async () => {
    addViewStyle();
    const view = (height: number) => () => h(STView, null, () => h('div', { style: { height: `${height}px` } }));
    const short = render(STBottomSheet, { slots: { default: view(150) } });
    expect(short.container.querySelector<HTMLElement>('.st-view')!.getBoundingClientRect().height).toBe(150);
    await short.unmount();

    const long = render(STBottomSheet, { slots: { default: view(3000) } });
    const surface = getParts(long.container).surface.getBoundingClientRect();
    expect(surface.top).toBe(spaceTop);
    expect(long.container.querySelector<HTMLElement>('.st-view')!.getBoundingClientRect().height).toBe(viewport.height - spaceTop);
    await long.unmount();

    // Outside a sheet, a view keeps the full height
    const alone = render(view(150));
    expect(alone.container.querySelector<HTMLElement>('.st-view')!.getBoundingClientRect().height).toBe(viewport.height);
});

test('stays in place when the virtual keyboard opens: a view inside it pads the keyboard like a safe area', async () => {
    addViewStyle();
    const view = () => h(STView, null, () => [h('div', { style: { height: '3000px' } }), h('div', { 'data-testid': 'last', 'style': { height: '20px' } })]);
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 0, bottom: 0 } }, slots: { default: view } });
    screen.container.style.setProperty('--st-safe-area-bottom', '34px');
    const { surface, scroller } = getParts(screen.container);
    const before = surface.getBoundingClientRect().toJSON();
    const main = screen.container.querySelector<HTMLElement>('main')!;
    expect(getComputedStyle(main).paddingBottom).toBe('34px');

    await screen.rerender({ label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 0, bottom: 300 } });

    // The sheet runs on below the keyboard; the view gets the keyboard as --keyboard-height and can scroll further
    expect(surface.getBoundingClientRect().toJSON()).toEqual(before);
    expect(screen.container.querySelector<HTMLElement>('.st-view')!.getBoundingClientRect().height).toBe(viewport.height - spaceTop);
    expect(resolveLength(scroller, '--keyboard-height')).toBe('300px');
    expect(getComputedStyle(main).paddingBottom).toBe('300px');
    main.scrollTop = main.scrollHeight;
    expect(screen.container.querySelector<HTMLElement>('[data-testid=last]')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.height - 300);

    await screen.rerender({ label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 0, bottom: 0 } });
    expect(surface.getBoundingClientRect().toJSON()).toEqual(before);
    expect(getComputedStyle(main).paddingBottom).toBe('34px');
});

test('stays in place on the screen when iOS scrolls the page up to show a field', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 100, bottom: 300 } }, slots: { default: content(2000) } });
    const { surface, backdrop, scroller } = getParts(screen.container);

    // Moves down as far as the page moved up, and runs on below the keyboard
    expect(surface.getBoundingClientRect().top).toBe(100 + spaceTop);
    expect(surface.getBoundingClientRect().bottom).toBe(viewport.height + 100);
    expect(backdrop.getBoundingClientRect().top).toBe(100);
    expect(backdrop.getBoundingClientRect().bottom).toBe(viewport.height + 100);
    // The part of the screen the keyboard covers
    expect(resolveLength(scroller, '--keyboard-height')).toBe('300px');
});

test('uses the screen height it gets, not --vh, which leaves out the keyboard in browsers without dvh', () => {
    addViewStyle();
    const view = () => h(STView, null, () => [h('div', { style: { height: '3000px' } })]);
    const screen = render(STBottomSheet, { props: { viewport: { height: viewport.height, top: 0, bottom: 300 } }, slots: { default: view } });
    // ViewportHelper sets --vh from visualViewport.height when the browser has no dvh
    screen.container.style.setProperty('--vh', `${(viewport.height - 300) / 100}px`);

    expect(screen.container.querySelector<HTMLElement>('.st-view')!.getBoundingClientRect().height).toBe(viewport.height - spaceTop);
});

test('gives its content the keyboard the app reports in --keyboard-height', () => {
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: content(2000) } });
    screen.container.style.setProperty('--keyboard-height', '320px');
    const { surface, scroller } = getParts(screen.container);

    expect(surface.getBoundingClientRect().bottom).toBe(viewport.height);
    expect(resolveLength(scroller, '--keyboard-height')).toBe('320px');
});

test('grows a sheet shorter than the screen by the keyboard, so its last element lies above the keyboard', async () => {
    addViewStyle();
    const view = () => h(STView, null, () => [h('div', { style: { height: '280px' } }), h('div', { 'data-testid': 'last', 'style': { height: '20px' } })]);
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 0, bottom: 0 } }, slots: { default: view } });
    const { surface } = getParts(screen.container);
    expect(surface.getBoundingClientRect().height).toBe(300);

    await screen.rerender({ label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 0, bottom: 300 } });

    // The bottom stays at the bottom of the screen; the padding for the keyboard makes it higher
    expect(surface.getBoundingClientRect().bottom).toBe(viewport.height);
    expect(surface.getBoundingClientRect().height).toBe(600);
    expect(screen.container.querySelector<HTMLElement>('[data-testid=last]')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.height - 300);
});

test('pads only the keyboard in its viewport, so it stays in place when the page scrolls, also with the --keyboard-height of the app', async () => {
    addViewStyle();
    const view = () => h(STView, null, () => [h('div', { style: { height: '300px' } })]);
    // The native app reports the keyboard in --keyboard-height, which BottomSheet.vue also passes in the viewport
    document.documentElement.style.setProperty('--keyboard-height', '300px');
    onTestFinished(() => {
        document.documentElement.style.removeProperty('--keyboard-height');
    });
    const screen = render(STBottomSheet, { props: { label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 0, bottom: 300 } }, slots: { default: view } });
    const { surface, scroller } = getParts(screen.container);
    const before = surface.getBoundingClientRect().top;
    expect(resolveLength(scroller, '--keyboard-height')).toBe('300px');

    // The web view scrolls the page up 100px to show the field. The keyboard covers as much of the screen as before.
    await screen.rerender({ label: 'Leeftijdsgroep', viewport: { height: viewport.height, top: 100, bottom: 300 } });

    expect(surface.getBoundingClientRect().top - 100).toBe(before);
    expect(resolveLength(scroller, '--keyboard-height')).toBe('300px');
});

test('does not pass the top bar of the app on to its content, like a popup', async () => {
    const TopBar = defineComponent({ setup: () => () => h('div', { 'data-testid': 'top-bar' }, 'Organisatie') });
    const Footer = defineComponent({ setup: () => () => h('div', { 'data-testid': 'other' }, 'Ander') });
    const screen = render(defineComponent({
        setup() {
            provide('reactive_components', ref(new Map([
                ['tabbar-replacement', new ComponentWithProperties(TopBar)],
                ['other', new ComponentWithProperties(Footer)],
            ])));
            return () => h(STBottomSheet, null, {
                default: () => [h(STInheritComponent, { name: 'tabbar-replacement' }), h(STInheritComponent, { name: 'other' })],
            });
        },
    }));

    expect(screen.container.querySelector('[data-testid="top-bar"]')).toBeNull();
    expect(screen.container.querySelector('[data-testid="other"]')).not.toBeNull();
});

test('sizes only the outermost view to its content, not a view inside it', () => {
    addViewStyle();
    const screen = render(STBottomSheet, { slots: { default: () => h(STView, null, () => h(STView, null, () => h('div', { style: { height: '150px' } }))) } });
    const [outer, inner] = screen.container.querySelectorAll<HTMLElement>('.st-view');

    // The inner view keeps the full height of a view (--vh is the room the sheet has), instead of the 150px of its content
    expect(inner.getBoundingClientRect().height).toBe(viewport.height - spaceTop);
    expect(outer.getBoundingClientRect().height).toBe(viewport.height - spaceTop);
});

test('starts the title of a view without navigation buttons just below the handle, and lets taps through the empty bar', () => {
    const view = () => h(STView, { title: 'Filters' }, () => h('div', { style: { height: '150px' } }));
    const inSheet = render(STBottomSheet, { slots: { default: view } });
    const main = inSheet.container.querySelector<HTMLElement>('main')!;
    main.style.setProperty('--current-view-safe-area-top', '20px');

    // The handle band and some extra space
    expect(resolveLength(main, '--st-navigation-bar-correction')).toBe('28px');
    expect(getComputedStyle(inSheet.container.querySelector('.st-navigation-bar-background')!).pointerEvents).toBe('none');

    // Outside a sheet, main leaves room for the bar
    const alone = render(view);
    const aloneMain = alone.container.querySelector<HTMLElement>('main')!;
    aloneMain.style.setProperty('--current-view-safe-area-top', '20px');
    expect(resolveLength(aloneMain, '--st-navigation-bar-correction')).not.toBe('28px');
    expect(getComputedStyle(alone.container.querySelector('.st-navigation-bar-background')!).pointerEvents).toBe('auto');
});

test.each([
    { platform: 'web' as const, radius: '16px', scrim: 0.25, edgeShadow: true, largeShadow: true, handle: { top: 7, width: 36, height: 5 }, band: 20 },
    { platform: 'iOS' as const, radius: '38px', scrim: 0.2, edgeShadow: true, largeShadow: false, handle: { top: 6, width: 36, height: 5 }, band: 20 },
    { platform: 'android' as const, radius: '28px', scrim: 0.32, edgeShadow: false, largeShadow: false, handle: { top: 16, width: 32, height: 4 }, band: 28 },
])('looks like a bottom sheet of the platform on $platform', ({ platform, radius, scrim, edgeShadow, largeShadow, handle, band }) => {
    setTestDevice({ platform, phone: true });
    const screen = render(STBottomSheet, { slots: { default: content(200) } });
    const { surface, backdrop } = getParts(screen.container);
    const surfaceTop = surface.getBoundingClientRect().top;
    const handleRect = surface.querySelector('.handle')!.getBoundingClientRect();

    expect(getComputedStyle(surface).borderTopLeftRadius).toBe(radius);
    expect(getComputedStyle(backdrop).backgroundColor).toBe(`rgba(0, 0, 0, ${scrim})`);
    expect(getComputedStyle(surface).boxShadow !== 'none').toBe(edgeShadow);
    expect(getComputedStyle(surface.querySelector('.shadow')!).boxShadow !== 'none').toBe(largeShadow);
    expect({ top: handleRect.top - surfaceTop, width: handleRect.width, height: handleRect.height }).toEqual(handle);
    expect(surface.querySelector('.handle-band')!.getBoundingClientRect().height).toBe(band);
});

test.each([
    { platform: 'iOS' as const, top: '2px' },
    { platform: 'android' as const, top: '28px' },
])('puts the buttons of a navigation bar next to the handle on iOS, and below it on Android: $platform', ({ platform, top }) => {
    setTestDevice({ platform, phone: true });
    const screen = render(STBottomSheet, {
        slots: {
            default: () => h(STView, { title: 'Meldingen' }, {
                'navigation-right': () => h('button', { class: 'button navigation', type: 'button' }, 'Meer'),
            }),
        },
    });

    expect(getComputedStyle(screen.container.querySelector('.st-navigation-bar')!).paddingTop).toBe(top);
    // The handle does not lie over the button
    const button = screen.container.querySelector<HTMLElement>('.right button')!;
    button.style.pointerEvents = 'auto';
    const rect = button.getBoundingClientRect();
    expect(document.elementFromPoint(rect.left + rect.width / 2, rect.top + 1)?.closest('button')).toBe(button);
});
