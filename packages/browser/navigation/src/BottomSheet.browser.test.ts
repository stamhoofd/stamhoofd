import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { cdp, page } from 'vitest/browser';
import { createApp, defineComponent, h, nextTick, ref, type App, type Component, type PropType } from 'vue';

import { bottomSheetSurfaceKey } from './BottomSheetSurface.js';
import { ComponentWithProperties } from './ComponentWithProperties.js';
import { HistoryManager } from './HistoryManager.js';
import { NativeKeyboard } from './KeyboardViewport.js';
import ModalStackComponent from './ModalStackComponent.vue';
import { useContentState, useDismiss, usePop, useShow } from './utils/navigationHooks.js';

const phone = { width: 390, height: 700 };
const headerHeight = 60;
const scrollerHeight = 400;
const sheetHeight = headerHeight + scrollerHeight;
const stackInset = 20;

let app: App<Element> | null = null;
let host: HTMLElement | null = null;

/** How often the surface rendered. BottomSheet.vue moves it without rendering it again. */
let surfaceRenders = 0;

/** Stands in for STBottomSheet from @stamhoofd/ui, which depends on this package. Same contract, no styling. */
const TestSurface = defineComponent({
    props: {
        viewport: { type: Object as PropType<{ height: number; top: number; bottom: number }>, required: true },
        label: { type: String, default: undefined },
    },
    emits: ['close'],
    setup(props, { emit, slots, expose }) {
        const surface = ref<HTMLElement | null>(null);
        const backdrop = ref<HTMLElement | null>(null);
        const handle = ref<HTMLElement | null>(null);
        const stack = ref<HTMLElement | null>(null);
        const shade = ref<HTMLElement | null>(null);
        const shadow = ref<HTMLElement | null>(null);
        expose({ surface, backdrop, handle, stack, shade, shadow, stackInset });
        // Like the surface in @stamhoofd/ui: the sheet stays where it is on the screen when the keyboard opens (iOS
        // scrolls the page down by viewport.top), and the content gets the part the keyboard covers (viewport.bottom) as
        // bottom padding.
        return () => (surfaceRenders++, h('div', { 'data-testid': 'bottom-sheet', 'style': { position: 'fixed', left: '0', right: '0', top: `${props.viewport.top}px`, bottom: `${-props.viewport.top}px` } }, [
            h('div', {
                'ref': backdrop,
                'data-testid': 'backdrop',
                'style': { position: 'absolute', inset: '0', background: 'rgba(0, 0, 0, 0.25)', touchAction: 'none' },
                'onClick': () => emit('close'),
            }),
            h('div', { 'ref': stack, 'data-testid': 'stack', 'style': { position: 'absolute', inset: '0', transformOrigin: '50% 100%', pointerEvents: 'none' } }, [
                h('div', {
                    'ref': surface,
                    'data-testid': 'surface',
                    'role': 'dialog',
                    'style': { position: 'absolute', left: '0', right: '0', bottom: '0', maxHeight: '100%', display: 'flex', flexDirection: 'column', background: 'white', willChange: 'transform', pointerEvents: 'auto' },
                }, [
                    h('div', { 'ref': shadow, 'data-testid': 'shadow', 'style': { position: 'absolute', inset: '0', pointerEvents: 'none' } }),
                    // Scrolls when the sheet has less room than its content, like the surface in @stamhoofd/ui
                    h('div', { 'data-testid': 'content', 'style': { flex: '1 1 auto', minHeight: '0', overflowY: 'auto', paddingBottom: `${props.viewport.bottom}px` } }, slots.default?.()),
                    // Lies over the top of the content
                    h('div', { 'ref': handle, 'data-testid': 'handle', 'style': { position: 'absolute', top: '0', left: '0', right: '0', height: '20px', touchAction: 'none' } }),
                    h('div', { 'ref': shade, 'data-testid': 'shade', 'style': { position: 'absolute', inset: '0', pointerEvents: 'none', opacity: '0' } }),
                ]),
            ]),
        ]));
    },
});

/** Answers of views that ask before they close, like a dialog about unsaved changes. */
let confirmations: ((allowed: boolean) => void)[] = [];

const detailHeight = { short: 200, tall: 600 };

const DetailView = defineComponent({
    props: {
        height: { type: Number, required: true },
    },
    setup(props) {
        const pop = usePop();
        return () => h('div', { 'data-testid': 'detail-view', 'style': { height: `${props.height}px`, background: 'white' }, 'onPopDetail': () => pop() }, 'Detail');
    },
});

/** Shows its content when the test calls it: a view that loads, like an async component. */
let showLoadedContent: (() => void) | null = null;

/** Has no content until showLoadedContent: only a short placeholder, which the sheet must not shrink to. */
const LoadingDetailView = defineComponent({
    setup() {
        const setHasContent = useContentState();
        const loaded = ref(false);
        setHasContent(false);
        showLoadedContent = () => {
            loaded.value = true;
            setHasContent(true);
        };
        return () => h('div', { 'data-testid': 'detail-view', 'style': { height: loaded.value ? `${detailHeight.tall}px` : '50px', background: 'white' } }, 'Detail');
    },
});

const SheetView = defineComponent({
    props: {
        allowClose: { type: Boolean, default: true },
        confirm: { type: Boolean, default: false },
    },
    setup(props, { expose }) {
        const dismiss = useDismiss();
        const show = useShow();
        expose({
            shouldNavigateAway: () => props.confirm
                ? new Promise<boolean>(resolve => confirmations.push(resolve))
                : props.allowClose,
        });
        return () => h('div', {
            'data-testid': 'sheet-view',
            'style': { background: 'white' },
            'onDismissWithoutAnimation': () => dismiss({ animated: false }),
            'onShowDetail': (event: CustomEvent<number>) => show(new ComponentWithProperties(DetailView, { height: event.detail })),
            'onShowLoadingDetail': () => show(new ComponentWithProperties(LoadingDetailView)),
        }, [
            h('div', { 'data-testid': 'header', 'style': { height: `${headerHeight}px` } }, 'Leeftijdsgroep'),
            h('div', { 'data-testid': 'scroller', 'style': { height: `${scrollerHeight}px`, overflowY: 'auto', overscrollBehavior: 'contain' } }, [
                h('div', { style: { height: '1500px', background: 'linear-gradient(white, gray)' } }, 'Lange lijst'),
            ]),
        ]);
    },
});

const fieldTop = 500;
const fieldHeight = 40;

/** A form higher than the screen, with a text field that a virtual keyboard would cover. */
const FormView = defineComponent({
    setup: () => () => h('div', { 'data-testid': 'form-view' }, [
        h('div', { style: { height: `${fieldTop}px` } }, 'Leeftijdsgroep'),
        h('input', { 'data-testid': 'field', 'type': 'text', 'style': { display: 'block', boxSizing: 'border-box', height: `${fieldHeight}px`, width: '100%' } }),
        h('div', { style: { height: '300px' } }),
        h('div', { 'data-testid': 'last', 'style': { height: '20px' } }, 'Einde'),
    ]),
});

const RootView = defineComponent({
    setup: () => () => h('div', { 'data-testid': 'root-view', 'style': { height: '100vh' } }, 'Leden'),
});

beforeAll(async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    // Like in the apps: presented modals get a history state, and only the topmost one has the focus
    HistoryManager.activate();
});

beforeEach(async () => {
    await page.viewport(phone.width, phone.height);
});

afterEach(async () => {
    // Lifts a finger that a failed test left on the screen
    await touch('touchEnd').catch(() => undefined);
    restoreVisualViewport?.();
    restoreVisualViewport = null;
    restoreVirtualKeyboard?.();
    restoreVirtualKeyboard = null;
    NativeKeyboard.setHeight(0);
    confirmations = [];
    showLoadedContent = null;
    app?.unmount();
    host?.remove();
    app = null;
    host = null;
});

let restoreVisualViewport: (() => void) | null = null;
let restoreVirtualKeyboard: (() => void) | null = null;

/** Stands in for navigator.virtualKeyboard of Chrome on Android, where the keyboard lies over the page. */
function fakeVirtualKeyboard(overlaysContent = true) {
    const original = Object.getOwnPropertyDescriptor(navigator, 'virtualKeyboard');
    const keyboard = Object.assign(new EventTarget(), { boundingRect: new DOMRect(0, 0, 0, 0), overlaysContent });
    Object.defineProperty(navigator, 'virtualKeyboard', { configurable: true, get: () => keyboard });
    restoreVirtualKeyboard = () => {
        if (original) {
            Object.defineProperty(navigator, 'virtualKeyboard', original);
        } else {
            delete (navigator as { virtualKeyboard?: unknown }).virtualKeyboard;
        }
    };
    return {
        open(height: number) {
            keyboard.boundingRect = new DOMRect(0, window.innerHeight - height, window.innerWidth, height);
            keyboard.dispatchEvent(new Event('geometrychange'));
        },
    };
}

/**
 * Stands in for window.visualViewport, because a headless browser has no virtual keyboard. Must be installed before
 * the sheet opens: the sheet listens to the object it finds when it opens.
 */
function fakeVisualViewport() {
    const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const viewport = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: window.innerHeight, width: window.innerWidth, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => viewport });
    restoreVisualViewport = () => {
        if (original) {
            Object.defineProperty(window, 'visualViewport', original);
        } else {
            delete (window as { visualViewport?: unknown }).visualViewport;
        }
    };
    return {
        /**
         * Hides `height` at the bottom of the visual viewport: the keyboard on iOS, which can also scroll it down to show
         * the field, or the autofill bar of Chrome on Android above a keyboard that overlays the page.
         */
        keyboard(height: number, offsetTop = 0) {
            viewport.offsetTop = offsetTop;
            viewport.height = window.innerHeight - height - offsetTop;
            viewport.dispatchEvent(new Event('resize'));
            viewport.dispatchEvent(new Event('scroll'));
        },
        /** iOS moves the visible part of the page down to show the focused field, without resizing it yet. */
        scroll(offsetTop: number) {
            viewport.offsetTop = offsetTop;
            viewport.dispatchEvent(new Event('scroll'));
        },
        /** The visible part of the page gets `height` high, like on iOS during the keyboard animation. */
        resize(height: number) {
            viewport.height = height;
            viewport.dispatchEvent(new Event('resize'));
        },
    };
}

/**
 * Where the top of the sheet is drawn on the screen, once per frame until the returned function is called. Measured
 * after the frame, when the sheet handled the viewport events of that frame. iOS draws the page `offsetTop` higher.
 */
function recordSheetTops() {
    const frames: { time: number; top: number }[] = [];
    let running = true;
    // Vitest resizes the iframe around the test, which gets its new height one frame before its resize event. The page in
    // a browser tab gets both in the same frame, so that frame does not count.
    let pageHeight = document.documentElement.clientHeight;
    const onResize = () => {
        pageHeight = document.documentElement.clientHeight;
    };
    window.addEventListener('resize', onResize);
    const sample = (time: number) => {
        setTimeout(() => {
            const surface = query('surface');
            if (running && surface && document.documentElement.clientHeight === pageHeight) {
                frames.push({ time, top: surface.getBoundingClientRect().top - (window.visualViewport?.offsetTop ?? 0) });
            }
        });
        if (running) {
            requestAnimationFrame(sample);
        }
    };
    requestAnimationFrame(sample);
    return () => {
        running = false;
        window.removeEventListener('resize', onResize);
        return frames;
    };
}

/**
 * While the keyboard opens, the top of the sheet only moves up: never down and back up. It follows changes of the
 * keyboard height as one smooth movement, also when they arrive halfway: no jumps, and it moves over several frames.
 */
function expectMovesUpSmoothly(frames: { time: number; top: number }[], from: number, to: number) {
    const tops = frames.map(frame => frame.top);
    const trace = tops.map(top => top.toFixed(1)).join(', ');
    expect(tops[0], trace).toBeCloseTo(from, 0);
    expect(tops.at(-1), trace).toBeCloseTo(to, 0);
    expectMonotonic(tops, -1);
    for (let i = 1; i < frames.length; i++) {
        const speed = Math.abs(tops[i] - tops[i - 1]) / Math.max(1, frames[i].time - frames[i - 1].time);
        // The spring moves at most about 1.5 px per ms here; a jump of a whole keyboard in one frame is 10 px per ms
        expect(speed, `frame ${i} of ${trace}`).toBeLessThanOrEqual(2.5);
    }
    expect(tops.filter((top, i) => i > 0 && Math.abs(top - tops[i - 1]) > 0.5).length, trace).toBeGreaterThanOrEqual(5);
}

/** Waits `count` frames, and a task after the last one. */
async function frames(count: number) {
    for (let i = 0; i < count; i++) {
        await nextFrame();
    }
    await sleep(0);
}

function nextFrame() {
    return new Promise<number>(resolve => requestAnimationFrame(resolve));
}

function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function mount(options: { surface?: Component | null } = {}) {
    let stack: InstanceType<typeof ModalStackComponent> | null = null;
    const TestApp = defineComponent({
        setup() {
            const stackRef = ref<InstanceType<typeof ModalStackComponent> | null>(null);
            return () => h(ModalStackComponent, {
                ref: (instance: any) => {
                    stack = instance;
                    stackRef.value = instance;
                },
                root: new ComponentWithProperties(RootView),
            });
        },
    });
    host = document.createElement('div');
    document.body.append(host);
    app = createApp(TestApp);
    const surface = options.surface === undefined ? TestSurface : options.surface;
    if (surface) {
        app.provide(bottomSheetSurfaceKey, surface);
    }
    app.mount(host);
    await nextTick();
    return stack! as InstanceType<typeof ModalStackComponent>;
}

async function presentSheet(stack: InstanceType<typeof ModalStackComponent>, properties: Record<string, unknown> = {}) {
    await stack.present({
        components: [new ComponentWithProperties(SheetView, properties)],
        modalDisplayStyle: 'bottom-sheet',
    });
    await nextTick();
    await waitForOffset(0);
}

function query(testId: string) {
    return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

/** Where the sheet is drawn, also halfway through an animation of the browser. */
function getOffset() {
    const surface = query('surface');
    if (!surface) {
        return null;
    }
    const transform = getComputedStyle(surface).transform;
    if (transform === 'none') {
        return 0;
    }
    const match = /^matrix\(1, 0, 0, 1, 0, ([\d.e-]+)\)$/.exec(transform);
    return match ? Math.round(Number(match[1]) * 1000) / 1000 : null;
}

async function waitForOffset(expected: number, timeout = 2_000) {
    await expect.poll(getOffset, { timeout }).toBe(expected);
}

async function waitUntilClosed() {
    await expect.poll(() => query('bottom-sheet'), { timeout: 2_000 }).toBeNull();
}

/**
 * Real touches through the DevTools protocol, so the browser scrolls natively like on a phone.
 * The protocol uses coordinates of the top page, and the tests run in a scaled iframe of Vitest.
 */
async function touch(type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0, time?: number) {
    const frame = window.frameElement?.getBoundingClientRect();
    const scale = frame ? frame.width / window.innerWidth : 1;
    await cdp().send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: (frame?.left ?? 0) + x * scale, y: (frame?.top ?? 0) + y * scale }],
        // In seconds since the epoch; becomes the timeStamp of the event
        ...(time === undefined ? {} : { timestamp: (performance.timeOrigin + time) / 1000 }),
    });
}

/** Moves the finger in steps, one per frame. Returns the last position. */
async function swipe(from: { x: number; y: number }, distance: number, steps: number) {
    await touch('touchStart', from.x, from.y);
    let y = from.y;
    for (let step = 1; step <= steps; step++) {
        y = from.y + distance * step / steps;
        await touch('touchMove', from.x, y);
        await nextFrame();
    }
    return y;
}

/**
 * A quick flick of 64ms. Each call to the DevTools protocol takes longer than a frame, so the events get the
 * timestamps of a real finger instead of the time they arrive.
 */
async function flick(from: { x: number; y: number }, distance: number) {
    const start = performance.now();
    await touch('touchStart', from.x, from.y, start);
    for (let step = 1; step <= 4; step++) {
        await touch('touchMove', from.x, from.y + distance * step / 4, start + step * 16);
    }
    await touch('touchEnd', from.x, from.y + distance, start + 5 * 16);
}

function pointIn(testId: string, offsetY = 0) {
    const rect = query(testId)!.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + offsetY };
}

/** A mouse through the DevTools protocol, with the left button. */
async function mouse(type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number, time?: number) {
    const frame = window.frameElement?.getBoundingClientRect();
    const scale = frame ? frame.width / window.innerWidth : 1;
    await cdp().send('Input.dispatchMouseEvent', {
        type,
        x: (frame?.left ?? 0) + x * scale,
        y: (frame?.top ?? 0) + y * scale,
        button: 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        clickCount: type === 'mouseMoved' ? 0 : 1,
        ...(time === undefined ? {} : { timestamp: (performance.timeOrigin + time) / 1000 }),
    });
}

type FrameSample = { time: number; offset: number | null; top: number; height: number; scrollbars: boolean; scrollTop: number };

/** Measures the sheet in every animation frame until the returned function is called. */
function recordFrames() {
    const frames: FrameSample[] = [];
    let request = 0;
    const sample = (time: number) => {
        const surface = query('surface');
        const content = query('content');
        if (surface && content) {
            const rect = surface.getBoundingClientRect();
            frames.push({
                time,
                offset: getOffset(),
                top: rect.top,
                height: rect.height,
                scrollbars: content.scrollHeight > content.clientHeight || content.scrollWidth > content.clientWidth,
                scrollTop: content.scrollTop,
            });
        }
        request = requestAnimationFrame(sample);
    };
    request = requestAnimationFrame(sample);
    return () => {
        cancelAnimationFrame(request);
        return frames;
    };
}

/**
 * Counts calls to the APIs that read the layout, which force the browser to lay out the page in the middle of a frame
 * after a style change. `scrollTop` is left out: the sheet reads it before it writes anything in a frame.
 */
function spyOnLayoutReads() {
    const reads: Record<string, number> = {};
    const restores: (() => void)[] = [];
    const targets: [object, string[]][] = [
        [Element.prototype, ['getBoundingClientRect', 'getClientRects', 'clientTop', 'clientLeft', 'clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight']],
        [HTMLElement.prototype, ['offsetTop', 'offsetLeft', 'offsetWidth', 'offsetHeight']],
        [window, ['getComputedStyle']],
    ];
    for (const [target, names] of targets) {
        for (const name of names) {
            const descriptor = Object.getOwnPropertyDescriptor(target, name);
            if (!descriptor) {
                throw new Error(`Cannot spy on ${name}`);
            }
            const count = () => {
                reads[name] = (reads[name] ?? 0) + 1;
            };
            const original = descriptor.value as ((...args: unknown[]) => unknown) | undefined;
            const get = descriptor.get;
            if (original) {
                Object.defineProperty(target, name, {
                    ...descriptor,
                    value(this: unknown, ...args: unknown[]) {
                        count();
                        return original.apply(this, args);
                    },
                });
            } else {
                Object.defineProperty(target, name, {
                    ...descriptor,
                    get(this: unknown) {
                        count();
                        return get!.call(this);
                    },
                });
            }
            restores.push(() => Object.defineProperty(target, name, descriptor));
        }
    }
    return {
        restore() {
            for (const restore of restores) {
                restore();
            }
            return reads;
        },
    };
}

/** The values only increase (1) or only decrease (-1), allowing for subpixel rounding. */
function expectMonotonic(values: number[], direction: 1 | -1) {
    for (let i = 1; i < values.length; i++) {
        expect((values[i] - values[i - 1]) * direction, `frame ${i} of ${values.map(v => v.toFixed(1)).join(', ')}`).toBeGreaterThanOrEqual(-0.5);
    }
}

/** The top of the sheet never moves faster than `max` px per ms between two frames, so it does not jump. */
function expectNoJumpsOfTop(frames: { time: number; top: number }[], max: number) {
    for (let i = 1; i < frames.length; i++) {
        const speed = Math.abs(frames[i].top - frames[i - 1].top) / Math.max(1, frames[i].time - frames[i - 1].time);
        expect(speed, `frame ${i} of ${frames.map(frame => frame.top.toFixed(1)).join(', ')}`).toBeLessThanOrEqual(max);
    }
}

/** The offset never changes faster than `max` px per ms between two frames. Frames can be skipped in the test runner. */
function expectNoJumps(frames: FrameSample[], max: number) {
    for (let i = 1; i < frames.length; i++) {
        const speed = Math.abs(frames[i].offset! - frames[i - 1].offset!) / Math.max(1, frames[i].time - frames[i - 1].time);
        expect(speed, `frame ${i} of ${frames.map(frame => frame.offset!.toFixed(1)).join(', ')}`).toBeLessThanOrEqual(max);
    }
}

describe('BottomSheet', () => {
    test('opens from below at the bottom of a phone screen', async () => {
        const stack = await mount();
        const present = stack.present({
            components: [new ComponentWithProperties(SheetView)],
            modalDisplayStyle: 'bottom-sheet',
        });
        await present;
        await nextTick();

        // Starts moved out and animates up
        const first = getOffset()!;
        expect(first).toBeGreaterThan(0);
        await waitForOffset(0);

        const surface = query('surface')!.getBoundingClientRect();
        expect(surface.bottom).toBe(phone.height);
        expect(surface.height).toBe(sheetHeight);
        expect(query('sheet-view')).not.toBeNull();
    });

    test('opens as a sheet on screens wider than 800px', async () => {
        await page.viewport(1000, 700);
        const stack = await mount();
        await stack.present({ components: [new ComponentWithProperties(SheetView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();

        expect(query('bottom-sheet')).toBeNull();
        expect(query('sheet-view')?.closest('.sheet')).not.toBeNull();
    });

    test('falls back to the sheet behaviour when the app provides no surface', async () => {
        const stack = await mount({ surface: null });
        await stack.present({ components: [new ComponentWithProperties(SheetView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();

        expect(query('bottom-sheet')).toBeNull();
        await expect.poll(() => query('sheet-view')).not.toBeNull();
    });

    test('springs back after a short, slow drag', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const start = pointIn('header', 20);

        const y = await swipe(start, 80, 10);
        expect(getOffset()).toBeGreaterThan(40);
        await sleep(150); // Release without speed
        await touch('touchEnd', start.x, y);

        await waitForOffset(0);
        expect(query('bottom-sheet')).not.toBeNull();
    });

    test('closes when swiped down quickly', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const start = pointIn('header', 20);

        await flick(start, 100);

        await waitUntilClosed();
        expect(query('sheet-view')).toBeNull();
    });

    test('closes when dragged past a quarter of its height, even slowly', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const start = pointIn('header', 20);

        const y = await swipe(start, sheetHeight * 0.4, 12);
        await sleep(150);
        await touch('touchEnd', start.x, y);

        await waitUntilClosed();
    });

    test('scrolls the content to its top first, then bounces the sheet with resistance in the same movement', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const scroller = query('scroller')!;
        scroller.scrollTop = 120;
        await nextFrame();
        const start = pointIn('scroller', 50);

        const y = await swipe(start, 200, 20);
        expect(scroller.scrollTop).toBe(0);
        // The finger moved 200px: the first 120px scrolled the content, the rest (minus the slop) bounces the sheet
        expect(getOffset()).toBeGreaterThan(10);
        expect(getOffset()).toBeLessThan((200 - 120 - 8) * 0.6);

        await sleep(150);
        await touch('touchEnd', start.x, y);
        await waitForOffset(0);
        expect(scroller.scrollTop).toBe(0);
    });

    test('keeps the content at its top when the finger turns back after the sheet took over', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const scroller = query('scroller')!;
        scroller.scrollTop = 120;
        await nextFrame();
        const start = pointIn('scroller', 50);

        let y = await swipe(start, 200, 20);
        expect(getOffset()).toBeGreaterThan(20);
        for (let step = 1; step <= 4; step++) {
            y -= 10;
            await touch('touchMove', start.x, y);
            await nextFrame();
            expect(getOffset()).toBeGreaterThan(0);
            expect(scroller.scrollTop).toBe(0);
        }

        await sleep(150);
        await touch('touchEnd', start.x, y);
        await waitForOffset(0);
    });

    test('only scrolls the content when dragging up', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const scroller = query('scroller')!;
        const start = pointIn('scroller', 300);

        const y = await swipe(start, -150, 15);
        await touch('touchEnd', start.x, y);

        await expect.poll(() => scroller.scrollTop).toBeGreaterThan(100);
        expect(getOffset()).toBe(0);
    });

    test('resists when pulled up past its top', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const start = pointIn('header', 30);

        const y = await swipe(start, -200, 10);
        const offset = getOffset()!;
        expect(offset).toBeLessThan(-10);
        expect(offset).toBeGreaterThan(-40);

        await touch('touchEnd', start.x, y);
        await waitForOffset(0);
    });

    test('closes on a tap next to the sheet', async () => {
        const stack = await mount();
        await presentSheet(stack);

        query('backdrop')!.click();

        await waitUntilClosed();
    });

    test('closes with Escape', async () => {
        const stack = await mount();
        await presentSheet(stack);

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

        await waitUntilClosed();
    });

    test('comes back when the view refuses to close', async () => {
        const stack = await mount();
        await presentSheet(stack, { allowClose: false });
        const start = pointIn('header', 20);

        const stop = recordFrames();
        await flick(start, 100);

        await waitForOffset(0);
        const offsets = stop().map(frame => frame.offset!);
        expect(Math.max(...offsets)).toBeGreaterThan(50);
        expect(query('sheet-view')).not.toBeNull();

        query('backdrop')!.click();
        await sleep(400);
        expect(getOffset()).toBe(0);
    });

    test('hides at once when it closes without animation', async () => {
        const stack = await mount();
        await presentSheet(stack);

        const sheet = query('bottom-sheet')!;
        query('sheet-view')!.dispatchEvent(new CustomEvent('dismiss-without-animation', { bubbles: true }));

        // Well before the 300ms leave duration of the stack
        await expect.poll(() => getComputedStyle(sheet).visibility, { timeout: 150, interval: 10 }).toBe('hidden');
        expect(getOffset()).toBe(0);
        await waitUntilClosed();
    });

    test('presents views from inside the sheet above it', async () => {
        const stack = await mount();
        await presentSheet(stack);

        await stack.present({ components: [new ComponentWithProperties(RootView)], modalDisplayStyle: 'cover' });
        await nextTick();

        const sheet = query('bottom-sheet')!;
        const views = document.querySelectorAll('[data-testid="root-view"]');
        expect(views).toHaveLength(2);
        // The second view is shown in the stack after the sheet, so it lies on top of it
        expect(sheet.compareDocumentPosition(views[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(views[1].closest('.popup')).not.toBeNull();
    });

    describe('stacked', () => {
        /** How every sheet is drawn, from the lowest to the top one. */
        function drawn() {
            const all = (testId: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)];
            const opacities = (testId: string) => all(testId).map(element => Number(getComputedStyle(element).opacity));
            return {
                rects: all('surface').map(surface => surface.getBoundingClientRect()),
                visible: opacities('stack'),
                backdrops: opacities('backdrop'),
                shades: opacities('shade'),
                shadows: opacities('shadow'),
            };
        }

        async function presentDetail(stack: InstanceType<typeof ModalStackComponent>, height: number) {
            await stack.present({ components: [new ComponentWithProperties(DetailView, { height })], modalDisplayStyle: 'bottom-sheet' });
            await waitUntilStill();
        }

        async function waitUntilStill() {
            await frames(3);
            await expect.poll(() => document.getAnimations().length, { timeout: 2_000 }).toBe(0);
        }

        test('shows at most two covered sheets above the top one, narrower and darker, with one backdrop and one shadow', async () => {
            const stack = await mount();
            await presentSheet(stack);
            expect(drawn()).toMatchObject({ visible: [1], backdrops: [1], shades: [0], shadows: [1] });

            // Lower and higher than the sheet below it
            await presentDetail(stack, detailHeight.short);
            const two = drawn();
            expect(two.rects[1].top).toBe(phone.height - detailHeight.short);
            expect(two.rects[0].top).toBeCloseTo(two.rects[1].top - 10, 1);
            expect(two.rects[0].width).toBeCloseTo(phone.width - 2 * stackInset, 1);
            expect(two).toMatchObject({ visible: [1, 1], backdrops: [1, 0], shades: [0.5, 0], shadows: [1, 0] });

            await presentDetail(stack, detailHeight.tall);
            await presentDetail(stack, detailHeight.short);
            const four = drawn();
            const top = four.rects[3].top;
            expect(top).toBe(phone.height - detailHeight.short);
            expect(four.rects[2].top).toBeCloseTo(top - 10, 1);
            expect(four.rects[1].top).toBeCloseTo(top - 20, 1);
            expect(four.rects[1].width).toBeCloseTo(phone.width - 4 * stackInset, 1);
            expect(four).toMatchObject({ visible: [0, 1, 1, 1], backdrops: [1, 0, 0, 0], shades: [1, 1, 0.5, 0], shadows: [1, 1, 0, 0] });
        });

        test('moves the sheet below along with the finger and back to its place when the top one closes', async () => {
            const stack = await mount();
            await presentSheet(stack);
            await presentDetail(stack, detailHeight.short);
            const before = drawn();
            const start = { x: phone.width / 2, y: before.rects[1].top + 30 };

            const y = await swipe(start, 100, 10);
            const dragged = drawn();
            expect(dragged.rects[1].top).toBeGreaterThan(before.rects[1].top + 40);
            // Comes back up to its own height, and gets wider and lighter
            expect(dragged.rects[0].top).toBeLessThan(before.rects[0].top);
            expect(dragged.rects[0].top).toBeGreaterThan(phone.height - sheetHeight);
            expect(dragged.rects[0].width).toBeGreaterThan(before.rects[0].width);
            expect(dragged.shades[0]).toBeLessThan(0.5);
            expect(dragged.backdrops).toEqual([1, 0]);

            await sleep(150);
            await touch('touchEnd', start.x, y);
            await expect.poll(() => drawn().rects.length, { timeout: 2_000 }).toBe(1);
            await waitUntilStill();
            const after = drawn();
            expect(after.rects[0].top).toBe(phone.height - sheetHeight);
            expect(after.rects[0].width).toBe(phone.width);
            expect(after).toMatchObject({ visible: [1], backdrops: [1], shades: [0], shadows: [1] });
        });

        /** Per frame, how far the covered sheet sticks out above the top one, until the returned function is called. */
        function recordPeeks() {
            const peeks: { peek: number; top: number }[] = [];
            let running = true;
            const sample = () => {
                // After the frame, when the sheets handled its events
                setTimeout(() => {
                    const { rects } = drawn();
                    if (running && rects.length === 2) {
                        peeks.push({ peek: rects[1].top - rects[0].top, top: rects[1].top });
                    }
                });
                if (running) {
                    requestAnimationFrame(sample);
                }
            };
            requestAnimationFrame(sample);
            return () => {
                running = false;
                return peeks;
            };
        }

        /** The covered sheet stuck out equally far while the top one moved. */
        function expectMovedTogether(peeks: { peek: number; top: number }[]) {
            const trace = peeks.map(({ peek, top }) => `${peek.toFixed(1)} at ${top.toFixed(0)}`).join(', ');
            expect(new Set(peeks.map(({ top }) => Math.round(top))).size, trace).toBeGreaterThanOrEqual(5);
            for (const { peek } of peeks) {
                expect(Math.abs(peek - 10), trace).toBeLessThanOrEqual(2);
            }
        }

        test.each([
            { to: 'higher', from: detailHeight.short, height: detailHeight.tall },
            { to: 'lower', from: detailHeight.tall, height: detailHeight.short },
        ])('moves the sheet below along while the top one shows a $to view', async ({ from, height }) => {
            const stack = await mount();
            await presentDetail(stack, from);
            await presentSheet(stack);
            await waitUntilStill();

            const stop = recordPeeks();
            query('sheet-view')!.dispatchEvent(new CustomEvent('show-detail', { detail: height }));
            await expect.poll(() => drawn().rects[1].top, { timeout: 2_000 }).toBe(phone.height - height);
            await waitUntilStill();
            expectMovedTogether(stop());
        });

        test('moves the sheet below along while the keyboard opens and closes', async () => {
            const visualViewport = fakeVisualViewport();
            const stack = await mount();
            // At its maximum height, so the keyboard only changes the height of the sheet on top of it
            await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
            await presentDetail(stack, detailHeight.short);

            const stopOpening = recordPeeks();
            visualViewport.keyboard(250);
            await expect.poll(() => drawn().rects[1].top, { timeout: 2_000 }).toBe(phone.height - detailHeight.short - 250);
            await waitUntilStill();
            expectMovedTogether(stopOpening());

            const stopClosing = recordPeeks();
            visualViewport.keyboard(0);
            await expect.poll(() => drawn().rects[1].top, { timeout: 2_000 }).toBe(phone.height - detailHeight.short);
            await waitUntilStill();
            expectMovedTogether(stopClosing());
        });

        test('scrolls the focused field of a covered sheet as far above the keyboard as without a sheet on top of it', async () => {
            const visualViewport = fakeVisualViewport();
            const stack = await mount();
            const scrolled = async (covered: boolean) => {
                await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
                await waitUntilStill();
                if (covered) {
                    await presentDetail(stack, detailHeight.short);
                }
                query('field')!.focus({ preventScroll: true });
                visualViewport.keyboard(300);
                await waitUntilStill();
                const { scrollTop } = query('content')!;
                visualViewport.keyboard(0);
                for (let open = drawn().rects.length; open > 0; open--) {
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
                    await expect.poll(() => drawn().rects.length, { timeout: 2_000 }).toBe(open - 1);
                }
                return scrollTop;
            };

            const alone = await scrolled(false);
            expect(alone).toBeGreaterThan(0);
            expect(Math.abs(await scrolled(true) - alone)).toBeLessThanOrEqual(1);
        });

        test('stays right when the keyboard closes while the top one shows a lower view', async () => {
            const visualViewport = fakeVisualViewport();
            const stack = await mount();
            await presentDetail(stack, detailHeight.tall);
            await presentSheet(stack);
            visualViewport.keyboard(100);
            await waitUntilStill();

            query('sheet-view')!.dispatchEvent(new CustomEvent('show-detail', { detail: detailHeight.short }));
            await sleep(100);
            visualViewport.keyboard(0);
            await expect.poll(() => drawn().rects[1].height, { timeout: 2_000 }).toBe(detailHeight.short);
            await waitUntilStill();

            const { rects } = drawn();
            expect(rects[1].top).toBe(phone.height - detailHeight.short);
            expect(rects[0].top).toBeCloseTo(rects[1].top - 10, 1);
        });

        test('keeps the sheet below against the top one when the content changes its height', async () => {
            const stack = await mount();
            await presentSheet(stack);
            await presentDetail(stack, detailHeight.short);

            query('detail-view')!.style.height = '320px';
            await waitUntilStill();

            const { rects } = drawn();
            expect(rects[1].top).toBe(phone.height - 320);
            expect(rects[0].top).toBeCloseTo(phone.height - 320 - 10, 1);
        });

        test('keeps the space next to the sheet below when the screen gets wider', async () => {
            const stack = await mount();
            await presentDetail(stack, detailHeight.short);
            await presentDetail(stack, detailHeight.short);

            await page.viewport(700, phone.height);

            await expect.poll(() => drawn().rects[0].width).toBeCloseTo(700 - 2 * stackInset, 1);
        });

        test('restores the sheet below when the top one closes without animation', async () => {
            const stack = await mount();
            await presentDetail(stack, detailHeight.tall);
            await presentSheet(stack);

            query('sheet-view')!.dispatchEvent(new CustomEvent('dismiss-without-animation'));

            await expect.poll(() => drawn().rects.length, { timeout: 2_000 }).toBe(1);
            const { rects, ...rest } = drawn();
            expect(rects[0].top).toBe(phone.height - detailHeight.tall);
            expect(rects[0].width).toBe(phone.width);
            expect(rest).toEqual({ visible: [1], backdrops: [1], shades: [0], shadows: [1] });
        });

        test('keeps one backdrop when the lowest sheet closes first', async () => {
            const stack = await mount();
            await presentSheet(stack);
            await presentDetail(stack, detailHeight.short);

            query('sheet-view')!.dispatchEvent(new CustomEvent('dismiss-without-animation'));

            await expect.poll(() => drawn().rects.length, { timeout: 2_000 }).toBe(1);
            const { rects, ...rest } = drawn();
            expect(rects[0].top).toBe(phone.height - detailHeight.short);
            expect(rest).toEqual({ visible: [1], backdrops: [1], shades: [0], shadows: [1] });
        });

        test('starts a new stack above a popup, with its own backdrop', async () => {
            const stack = await mount();
            await presentSheet(stack);
            await stack.present({ components: [new ComponentWithProperties(RootView)], modalDisplayStyle: 'popup' });
            await presentDetail(stack, detailHeight.short);

            const { rects, ...rest } = drawn();
            expect(rects[0].top).toBe(phone.height - sheetHeight);
            expect(rects[0].width).toBe(phone.width);
            expect(rest).toEqual({ visible: [1, 1], backdrops: [1, 1], shades: [0, 0], shadows: [1, 1] });
        });
    });

    test('closes with the back button of the browser', async () => {
        const stack = await mount();
        await presentSheet(stack);
        await expect.poll(() => history.state?.counter).toBe(HistoryManager.counter);

        history.back();

        await waitUntilClosed();
    });

    test('stays in place when the virtual keyboard opens and scrolls the focused field above it', async () => {
        const keyboard = fakeVisualViewport();
        const stack = await mount();
        await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();
        await waitForOffset(0);
        const field = query('field')! as HTMLInputElement;
        field.focus();
        const before = query('surface')!.getBoundingClientRect();
        expect(before.bottom).toBe(phone.height);

        keyboard.keyboard(300);

        // The sheet runs on below the keyboard; its content pads the keyboard like a bottom safe area
        const visibleBottom = phone.height - 300;
        await expect.poll(() => query('content')!.style.paddingBottom).toBe('300px');
        expect(query('surface')!.getBoundingClientRect().toJSON()).toEqual(before.toJSON());
        await expect.poll(() => field.getBoundingClientRect().bottom).toBeLessThanOrEqual(visibleBottom);
        expect(field.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
        expect(query('content')!.scrollTop).toBeGreaterThan(0);
        expect(document.activeElement).toBe(field);
        expect(getOffset()).toBe(0);

        // At the end of the content, the last element lies above the keyboard
        const content = query('content')!;
        content.scrollTop = content.scrollHeight;
        await nextFrame();
        expect(query('last')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(visibleBottom);

        keyboard.keyboard(0);
        await expect.poll(() => query('content')!.style.paddingBottom).toBe('0px');
        expect(query('surface')!.getBoundingClientRect().toJSON()).toEqual(before.toJSON());
    });

    test('stays in place on the screen when the browser scrolls the page to show the field', async () => {
        const keyboard = fakeVisualViewport();
        const stack = await mount();
        await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();
        await waitForOffset(0);
        const before = query('surface')!.getBoundingClientRect();
        query('field')!.focus();

        keyboard.keyboard(300, 100);

        // iOS moves the page up by 100px: the sheet moves down as much, so it stays in place on the screen
        await expect.poll(() => query('bottom-sheet')!.getBoundingClientRect().top).toBe(100);
        expect(query('surface')!.getBoundingClientRect().top).toBe(before.top + 100);
        // The visible part is 300px high: the keyboard covers the other 400px of the screen
        expect(query('content')!.style.paddingBottom).toBe('400px');
        const visibleBottom = phone.height - 300;
        await expect.poll(() => query('field')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(visibleBottom);
        expect(query('field')!.getBoundingClientRect().top).toBeGreaterThanOrEqual(100);
    });

    test('pads a keyboard that lies over the page (VirtualKeyboard API)', async () => {
        const keyboard = fakeVirtualKeyboard();
        const stack = await mount();
        await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();
        await waitForOffset(0);
        const before = query('surface')!.getBoundingClientRect();
        const field = query('field')!;
        field.focus();

        keyboard.open(300);

        const visibleBottom = phone.height - 300;
        await expect.poll(() => query('content')!.style.paddingBottom).toBe('300px');
        expect(query('surface')!.getBoundingClientRect().toJSON()).toEqual(before.toJSON());
        await expect.poll(() => field.getBoundingClientRect().bottom).toBeLessThanOrEqual(visibleBottom);

        keyboard.open(0);
        await expect.poll(() => query('content')!.style.paddingBottom).toBe('0px');
    });

    test('pads the autofill bar of Chrome on Android above a keyboard that lies over the page', async () => {
        const keyboard = fakeVirtualKeyboard();
        const viewport = fakeVisualViewport();
        const stack = await mount();
        await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();
        await waitForOffset(0);
        const field = query('field')!;
        field.focus();

        keyboard.open(300);
        await expect.poll(() => query('content')!.style.paddingBottom).toBe('300px');
        // After the keyboard animation, Chrome shrinks the visual viewport by its autofill bar above the keyboard,
        // without moving it (offsetTop 0) and without changing innerHeight
        const autofillBar = 48;
        viewport.keyboard(autofillBar);
        expect(window.innerHeight).toBe(phone.height);

        const visibleBottom = phone.height - 300 - autofillBar;
        await expect.poll(() => query('content')!.style.paddingBottom).toBe(`${300 + autofillBar}px`);
        await expect.poll(() => field.getBoundingClientRect().bottom).toBeLessThanOrEqual(visibleBottom);

        const content = query('content')!;
        content.scrollTop = content.scrollHeight;
        await nextFrame();
        expect(query('last')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(visibleBottom);

        keyboard.open(0);
        viewport.keyboard(0);
        await expect.poll(() => query('content')!.style.paddingBottom).toBe('0px');
    });

    test('only follows the visual viewport when the keyboard does not overlay the page', async () => {
        const keyboard = fakeVirtualKeyboard(false);
        const viewport = fakeVisualViewport();
        const stack = await mount();
        await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();
        await waitForOffset(0);
        query('field')!.focus();

        // The browser resizes the page for the keyboard itself, so its rect is not a part the page has to pad
        keyboard.open(300);
        viewport.keyboard(48);

        await expect.poll(() => query('content')!.style.paddingBottom).toBe('48px');
        await nextFrame();
        expect(query('content')!.style.paddingBottom).toBe('48px');
    });

    describe('follows the keyboard smoothly, without moving down and back up', () => {
        // The sheet is shorter than the screen, so the padding for the keyboard makes it higher
        const restTop = phone.height - sheetHeight;

        test('a keyboard that overlays the page, with an autofill bar that appears halfway (Chrome on Android)', async () => {
            const keyboard = fakeVirtualKeyboard();
            const viewport = fakeVisualViewport();
            const stack = await mount();
            await presentSheet(stack);
            const stop = recordSheetTops();
            await frames(2);

            keyboard.open(150);
            await frames(3);
            viewport.keyboard(48);
            await frames(45);

            expectMovesUpSmoothly(stop(), restTop, restTop - 150 - 48);
        });

        test('iOS scrolls the visual viewport first and resizes it over a few frames, then QuickType appears', async () => {
            const viewport = fakeVisualViewport();
            const stack = await mount();
            await presentSheet(stack);
            const stop = recordSheetTops();
            await frames(2);

            viewport.scroll(60);
            await frames(1);
            for (const height of [650, 600, 550]) {
                viewport.resize(height);
                await frames(1);
            }
            await frames(2);
            // The QuickType bar above the keyboard
            viewport.resize(506);
            await frames(45);

            expectMovesUpSmoothly(stop(), restTop, restTop - (phone.height - 506));
        });

        test('the native app reports the keyboard height while the web view scrolls and resizes, then QuickType appears', async () => {
            const viewport = fakeVisualViewport();
            const stack = await mount();
            await presentSheet(stack);
            const stop = recordSheetTops();
            await frames(2);

            NativeKeyboard.setHeight(150);
            await frames(2);
            // The web view scrolls the page to show the field, and later also leaves the keyboard out of its visual
            // viewport. Neither changes the part of the screen the keyboard covers.
            viewport.scroll(60);
            await frames(2);
            viewport.resize(phone.height - 150);
            await frames(1);
            NativeKeyboard.setHeight(194);
            await frames(45);

            expectMovesUpSmoothly(stop(), restTop, restTop - 194);
        });

        test('the browser makes the page shorter for the keyboard (interactive-widget=resizes-content)', async () => {
            const stack = await mount();
            await presentSheet(stack);
            const stop = recordSheetTops();
            await frames(2);

            await page.viewport(phone.width, phone.height - 150);
            await frames(45);

            expectMovesUpSmoothly(stop(), restTop, restTop - 150);
            expect(query('content')!.style.paddingBottom).toBe('0px');
        });

        test('keeps its height when innerHeight leaves out the keyboard for a moment (Safari 27)', async () => {
            const viewport = fakeVisualViewport();
            const stack = await mount();
            await presentSheet(stack);
            const surface = query('surface')!;
            const innerHeight = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(phone.height - 150);

            // The page is back, but innerHeight only follows later, without an event
            viewport.resize(phone.height - 150);
            await frames(3);
            innerHeight.mockRestore();
            await frames(45);

            expect(surface.getBoundingClientRect().bottom).toBeCloseTo(phone.height, 0);
            expect(surface.getBoundingClientRect().top).toBeCloseTo(restTop - 150, 0);
        });

        test('moves down as soon as no field has the focus, before Safari reports that the keyboard closed', async () => {
            const viewport = fakeVisualViewport();
            const stack = await mount();
            await presentSheet(stack);
            const surface = query('surface')!;
            const field = document.createElement('input');
            field.style.position = 'absolute';
            surface.append(field);
            field.focus();
            viewport.keyboard(150);
            await expect.poll(() => surface.getBoundingClientRect().top).toBeCloseTo(restTop - 150, 0);

            field.blur();
            await expect.poll(() => surface.getBoundingClientRect().top).toBeCloseTo(restTop, 0);

            // The button of a dialog gets the focus while the keyboard still closes
            const button = document.createElement('button');
            button.style.position = 'absolute';
            surface.append(button);
            button.focus();
            await frames(10);
            expect(surface.getBoundingClientRect().top).toBeCloseTo(restTop, 0);

            // The keyboard opens again before Safari reported that it closed
            field.focus();
            await expect.poll(() => surface.getBoundingClientRect().top).toBeCloseTo(restTop - 150, 0);
        });

        test('opens at its place when the keyboard of the page below still closes', async () => {
            const viewport = fakeVisualViewport();
            const stack = await mount();
            viewport.keyboard(300);
            const stop = recordSheetTops();
            await presentSheet(stack);
            viewport.keyboard(0);
            await frames(20);

            const tops = stop().map(({ top }) => top);
            expect(tops.at(-1)).toBeCloseTo(restTop, 0);
            // The opening animation goes a few pixels too far
            expect(Math.min(...tops)).toBeGreaterThan(restTop - 30);
        });

        test('a push and a pop that interrupts it, while the sheet follows the keyboard', async () => {
            const keyboard = fakeVirtualKeyboard();
            const stack = await mount();
            await presentSheet(stack);
            const stop = recordSheetTops();
            await frames(2);

            keyboard.open(150);
            await frames(2);
            query('sheet-view')!.dispatchEvent(new CustomEvent('show-detail', { detail: detailHeight.short }));
            await expect.poll(() => query('detail-view')).not.toBeNull();
            await sleep(100);
            query('detail-view')!.dispatchEvent(new CustomEvent('pop-detail'));
            await frames(45);

            const samples = stop();
            expect(samples.at(-1)!.top).toBeCloseTo(restTop - 150, 0);
            // The keyboard spring and the height animation add up, at most about 4 px per ms
            expectNoJumpsOfTop(samples, 5);
        });

        test('keeps a field that gets the focus while the sheet opens right above the keyboard', async () => {
            const keyboard = fakeVisualViewport();
            const stack = await mount();
            await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
            await nextTick();
            await expect.poll(() => getOffset() ?? 0).toBeGreaterThan(0);
            expect(getOffset()).toBeGreaterThan(50);

            query('field')!.focus();
            keyboard.keyboard(300);
            await waitForOffset(0);
            await frames(30);

            // Scrolled as far as needed for the keyboard, not as far as the sheet was still moving up
            const visibleBottom = phone.height - 300;
            const field = query('field')!.getBoundingClientRect();
            expect(field.bottom).toBeLessThanOrEqual(visibleBottom);
            expect(field.bottom).toBeGreaterThan(visibleBottom - 40);
        });
    });

    test('handles all viewport events of a frame at once', async () => {
        const keyboard = fakeVisualViewport();
        const stack = await mount();
        await presentSheet(stack);
        const content = query('content')!;
        const updates: string[] = [];
        const observer = new MutationObserver(() => updates.push(content.style.paddingBottom));
        observer.observe(content, { attributes: true, attributeFilter: ['style'] });

        keyboard.keyboard(100);
        keyboard.keyboard(200);
        keyboard.keyboard(300);
        expect(content.style.paddingBottom).toBe('0px');
        await nextFrame();
        await nextFrame();
        observer.disconnect();

        expect(updates).toEqual(['300px']);
    });

    test('only changes transform and opacity while dragging, once per frame, without reading the layout', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const scroller = query('scroller')!;
        const surface = query('surface')!;
        const start = pointIn('scroller', 50);

        await touch('touchStart', start.x, start.y);
        // The first moves decide the direction; measure once the sheet follows the finger
        for (let step = 1; step <= 3; step++) {
            await touch('touchMove', start.x, start.y + step * 10);
            await nextFrame();
        }
        const renders = surfaceRenders;
        const staticStyle = () => surface.style.cssText.replace(/transform: [^;]+;/, '');
        const before = staticStyle();
        const writes: string[][] = [];
        let frameWrites: string[] = [];
        const observer = new MutationObserver((records) => {
            frameWrites.push(...records.map(record => `${(record.target as HTMLElement).dataset?.testid ?? record.target.nodeName} ${record.attributeName ?? record.type}`));
        });
        observer.observe(query('bottom-sheet')!, { subtree: true, attributes: true, childList: true, characterData: true });
        const reads = spyOnLayoutReads();
        let y = start.y + 30;
        for (let step = 0; step < 20; step++) {
            y += 8;
            await touch('touchMove', start.x, y);
            await nextFrame();
            frameWrites.push(...observer.takeRecords().map(record => `${(record.target as HTMLElement).dataset?.testid ?? record.target.nodeName} ${record.attributeName ?? record.type}`));
            writes.push(frameWrites);
            frameWrites = [];
        }
        const layoutReads = reads.restore();
        observer.disconnect();

        expect(getOffset()).toBeGreaterThan(150);
        expect(scroller.scrollTop).toBe(0);
        // Nothing reads the layout while the finger moves, so no frame forces a layout
        expect(layoutReads).toEqual({});
        // Only the style attributes of the sheet and the backdrop change, at most once per frame. The content can only
        // get its scroll locked, when the browser started scrolling it natively before the sheet took over.
        expect(new Set(writes.flat().filter(write => write !== 'scroller style'))).toEqual(new Set(['surface style', 'backdrop style']));
        for (const frame of writes) {
            expect(frame.filter(write => write === 'surface style').length).toBeLessThanOrEqual(1);
            expect(frame.filter(write => write === 'backdrop style').length).toBeLessThanOrEqual(1);
        }
        // Of the sheet, only the transform changed
        expect(staticStyle()).toBe(before);
        // Writes the styles itself instead of rendering the surface again in every frame
        expect(surfaceRenders).toBe(renders);

        await sleep(150);
        await touch('touchEnd', start.x, y);
    });

    test('springs back as one animation of the browser, without writing styles in every frame', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const surface = query('surface')!;
        const backdrop = query('backdrop')!;
        const start = pointIn('header', 30);

        const y = await swipe(start, 80, 10);
        await sleep(150);
        const renders = surfaceRenders;
        const animate = { surface: vi.spyOn(surface, 'animate'), backdrop: vi.spyOn(backdrop, 'animate') };
        const writes: string[] = [];
        const observer = new MutationObserver(records => writes.push(...records.map(record => (record.target as HTMLElement).dataset.testid!)));
        observer.observe(surface, { attributes: true, attributeFilter: ['style'] });
        observer.observe(backdrop, { attributes: true, attributeFilter: ['style'] });

        await touch('touchEnd', start.x, y);
        await waitForOffset(0);
        await expect.poll(() => surface.getAnimations()).toHaveLength(0);
        await nextFrame();
        observer.disconnect();

        // The browser animates the transform and the opacity of the backdrop off the main thread
        expect(animate.surface).toHaveBeenCalledTimes(1);
        expect(animate.backdrop).toHaveBeenCalledTimes(1);
        // The inline style only gets where the sheet came to rest
        expect(writes.filter(id => id === 'surface')).toHaveLength(1);
        expect(writes.filter(id => id === 'backdrop')).toHaveLength(1);
        expect(surface.style.transform).toBe('translate3d(0px, 0px, 0px)');
        expect(backdrop.style.opacity).toBe('1');
        expect(surfaceRenders).toBe(renders);
    });

    test('lets a finger catch the sheet where it is drawn while it springs back', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const surface = query('surface')!;
        const start = pointIn('header', 30);

        const y = await swipe(start, 100, 10);
        await sleep(150);
        await touch('touchEnd', start.x, y);
        await nextFrame();
        const drawn = getOffset()!;
        expect(drawn).toBeGreaterThan(5);

        // The middle of the header where it is drawn now; the sheet moves on a little until the touch arrives
        const grab = pointIn('header', headerHeight / 2);
        await touch('touchStart', grab.x, grab.y);
        // The animation stops and the inline style holds where the sheet was, moving up: no jump back down or past the top
        expect(surface.getAnimations()).toHaveLength(0);
        const caught = getOffset()!;
        expect(caught).toBeLessThanOrEqual(drawn);
        expect(caught).toBeGreaterThan(-20);

        // The sheet follows the finger from there
        await touch('touchMove', grab.x, grab.y + 30);
        await nextFrame();
        expect(getOffset()).toBeCloseTo(caught + 30 - 8, 0);

        await sleep(150);
        await touch('touchEnd', grab.x, grab.y + 30);
        await waitForOffset(0);
    });

    test('closes from where it springs back on Escape, with one animation at a time', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const surface = query('surface')!;
        const start = pointIn('header', 30);

        const y = await swipe(start, 100, 10);
        await sleep(150);
        await touch('touchEnd', start.x, y);
        const animate = vi.spyOn(surface, 'animate');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

        await expect.poll(() => animate.mock.calls.length).toBe(1);
        expect(surface.getAnimations().length).toBeLessThanOrEqual(1);
        await waitUntilClosed();
    });

    test.each([
        ['a shorter view', detailHeight.short],
        ['a taller view', detailHeight.tall],
    ])('pushes and pops %s without scrollbars or jumps', async (_, height) => {
        const stack = await mount();
        await presentSheet(stack);
        // The sheet moves its top edge in one direction: up when it grows, down when it shrinks
        const direction = height > sheetHeight ? -1 : 1;

        let stop = recordFrames();
        query('sheet-view')!.dispatchEvent(new CustomEvent('show-detail', { detail: height }));
        await expect.poll(() => query('surface')!.getBoundingClientRect().height).toBe(height);
        await sleep(400);
        let frames = stop();
        expect(query('sheet-view')).toBeNull();
        // The animation was measured, even when a busy machine skips frames
        expect(frames.length).toBeGreaterThan(5);
        expect(frames.filter(frame => frame.scrollbars)).toEqual([]);
        expect(frames.every(frame => frame.scrollTop === 0 && frame.offset === 0)).toBe(true);
        expectMonotonic(frames.map(frame => frame.top), direction);

        stop = recordFrames();
        query('detail-view')!.dispatchEvent(new CustomEvent('pop-detail'));
        await expect.poll(() => query('surface')!.getBoundingClientRect().height).toBe(sheetHeight);
        await sleep(400);
        frames = stop();
        expect(query('detail-view')).toBeNull();
        expect(query('sheet-view')).not.toBeNull();
        expect(frames.filter(frame => frame.scrollbars)).toEqual([]);
        expect(frames.every(frame => frame.scrollTop === 0 && frame.offset === 0)).toBe(true);
        expectMonotonic(frames.map(frame => frame.top), -direction as 1 | -1);
    });

    test.each([
        ['a shorter view', detailHeight.short],
        ['a taller view', detailHeight.tall],
    ])('moves to the height of %s as one animation of the browser, without reading the layout or writing styles in between', async (_, height) => {
        const stack = await mount();
        await presentSheet(stack);
        const surface = query('surface')!;
        const controller = surface.querySelector<HTMLElement>('.navigation-controller')!;
        const animate = vi.spyOn(surface, 'animate');

        query('sheet-view')!.dispatchEvent(new CustomEvent('show-detail', { detail: height }));
        await expect.poll(() => animate.mock.results.length).toBe(1);
        const animation = animate.mock.results[0].value as Animation;
        const observer = new MutationObserver(() => undefined);
        observer.observe(surface, { attributes: true });
        observer.observe(controller, { attributes: true });
        let frames = 0;
        const writes: string[] = [];
        const reads: Record<string, number> = {};
        // Everything that happens before a frame in which the animation still runs, happened while it ran
        for (;;) {
            const spy = spyOnLayoutReads();
            await nextFrame();
            const frameReads = spy.restore();
            const frameWrites = observer.takeRecords().map(record => `${(record.target as HTMLElement).dataset.testid ?? 'controller'} ${record.attributeName}`);
            if (animation.playState !== 'running') {
                break;
            }
            frames++;
            writes.push(...frameWrites);
            for (const [name, count] of Object.entries(frameReads)) {
                reads[name] = (reads[name] ?? 0) + count;
            }
        }
        observer.disconnect();

        // At least one frame was measured while the animation ran; headless browsers draw few frames
        expect(frames).toBeGreaterThan(0);
        expect(reads).toEqual({});
        expect(writes).toEqual([]);
        // Only the translate of the sheet moves, from where its top was to where it ends
        const keyframes = animate.mock.calls[0][0] as Keyframe[];
        expect(keyframes.map(keyframe => keyframe.translate)).toEqual(height > sheetHeight
            ? [`0 ${height - sheetHeight}px`, '0 0']
            : ['0 0', `0 ${sheetHeight - height}px`]);

        await expect.poll(() => controller.style.height).toBe('');
        expect(animate).toHaveBeenCalledTimes(1);
        expect(surface.getAnimations()).toEqual([]);
        expect(surface.getBoundingClientRect().height).toBe(height);
        expect(surface.getBoundingClientRect().bottom).toBe(phone.height);
    });

    test.each([
        ['a shorter view', detailHeight.short],
        ['a taller view', detailHeight.tall],
        ['a view taller than the sheet can get', phone.height + 200],
    ])('stays where it is drawn when a pop interrupts the height animation of a push to %s', async (_, height) => {
        const stack = await mount();
        await presentSheet(stack);
        const surface = query('surface')!;
        const controller = surface.querySelector<HTMLElement>('.navigation-controller')!;
        const animate = vi.spyOn(surface, 'animate');

        const stop = recordFrames();
        query('sheet-view')!.dispatchEvent(new CustomEvent('show-detail', { detail: height }));
        await expect.poll(() => animate.mock.results.length).toBe(1);
        await sleep(100);
        const topBefore = surface.getBoundingClientRect().top;
        const heightBefore = controller.style.height;
        query('detail-view')!.dispatchEvent(new CustomEvent('pop-detail'));
        // The pop freezes the height that is drawn before the next frame, so the sheet is still where it was
        for (let i = 0; i < 100 && controller.style.height === heightBefore; i++) {
            await Promise.resolve();
        }
        expect(controller.style.height).not.toBe(heightBefore);
        expect(Math.abs(surface.getBoundingClientRect().top - topBefore)).toBeLessThan(1);
        await expect.poll(() => query('detail-view')).toBeNull();
        await expect.poll(() => surface.getAnimations()).toEqual([]);
        await nextFrame();
        const frames = stop();

        expect(surface.getBoundingClientRect().height).toBe(sheetHeight);
        expect(frames.every(frame => frame.offset === 0)).toBe(true);
        // The height animates by at most 260px in 250ms, at most about 2.5 px per ms on this curve
        expectNoJumpsOfTop(frames, 4);
    });

    test('pushes and pops a view of the same height without animating the sheet', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const surface = query('surface')!;
        const controller = surface.querySelector<HTMLElement>('.navigation-controller')!;
        const animate = vi.spyOn(surface, 'animate');
        const errors: unknown[] = [];
        const onError = (event: ErrorEvent) => errors.push(event.error);
        window.addEventListener('error', onError);

        query('sheet-view')!.dispatchEvent(new CustomEvent('show-detail', { detail: sheetHeight }));
        await expect.poll(() => query('sheet-view')).toBeNull();
        await expect.poll(() => controller.style.height).toBe('');
        expect(surface.getBoundingClientRect().height).toBe(sheetHeight);

        query('detail-view')!.dispatchEvent(new CustomEvent('pop-detail'));
        await expect.poll(() => query('detail-view')).toBeNull();
        await expect.poll(() => controller.style.height).toBe('');
        window.removeEventListener('error', onError);

        expect(errors).toEqual([]);
        expect(animate).not.toHaveBeenCalled();
        expect(surface.getBoundingClientRect().height).toBe(sheetHeight);
    });

    test('keeps its height while a pushed view loads, and moves up to its content when it arrives', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const surface = query('surface')!;
        const controller = surface.querySelector<HTMLElement>('.navigation-controller')!;

        const stop = recordFrames();
        query('sheet-view')!.dispatchEvent(new CustomEvent('show-loading-detail'));
        await expect.poll(() => query('detail-view')).not.toBeNull();
        // The content arrives while the view slides in
        await sleep(150);
        showLoadedContent!();
        await expect.poll(() => query('sheet-view')).toBeNull();
        await expect.poll(() => controller.style.height).toBe('');
        await nextFrame();
        const frames = stop();

        expect(surface.getBoundingClientRect().height).toBe(detailHeight.tall);
        expect(Math.min(...frames.map(frame => frame.height))).toBeGreaterThanOrEqual(sheetHeight);
        expect(frames.every(frame => frame.offset === 0)).toBe(true);
        expectMonotonic(frames.map(frame => frame.top), -1);
        expectNoJumpsOfTop(frames, 4);
    });

    test('springs back from a stretch at the end of the content without a jump', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const scroller = query('scroller')!;
        scroller.scrollTop = scroller.scrollHeight;
        await nextFrame();
        const start = pointIn('scroller', 300);

        const y = await swipe(start, -150, 15);
        const released = getOffset()!;
        expect(released).toBeLessThan(-10);

        const stop = recordFrames();
        await touch('touchEnd', start.x, y);
        await waitForOffset(0);
        await nextFrame();
        const frames = stop();
        const offsets = frames.map(frame => frame.offset!);

        // From where the finger let go back into place: no drop at the release, no bounce below the resting place
        expect(offsets[0]).toBeLessThanOrEqual(released * 0.8);
        expectMonotonic(offsets, 1);
        expectNoJumps(frames, Math.abs(released) * 0.03);
        expect(offsets.every(offset => offset <= 0)).toBe(true);
    });

    test('springs back after a short drag without a jump', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const start = pointIn('header', 30);

        const y = await swipe(start, 80, 10);
        const released = getOffset()!;
        await sleep(150);
        const stop = recordFrames();
        await touch('touchEnd', start.x, y);
        await waitForOffset(0);
        const frames = stop();
        const offsets = frames.map(frame => frame.offset!);

        expect(offsets[0]).toBeGreaterThanOrEqual(released * 0.8);
        // Moves up until it reaches its place, then may overshoot a little
        const first = offsets.findIndex(offset => offset <= 0);
        expectMonotonic(offsets.slice(0, first + 1), -1);
        expectNoJumps(frames, released * 0.03);
        expect(Math.min(...offsets)).toBeGreaterThan(-20);
    });

    test('springs back while the view asks to confirm a swipe, and closes after confirmation', async () => {
        const stack = await mount();
        await presentSheet(stack, { confirm: true });
        const start = pointIn('header', 30);

        await flick(start, 100);
        await expect.poll(() => confirmations.length).toBe(1);
        // The sheet comes back up while the dialog is open
        await waitForOffset(0);
        await sleep(200);
        expect(getOffset()).toBe(0);
        expect(query('sheet-view')).not.toBeNull();

        const stop = recordFrames();
        confirmations[0](true);
        await waitUntilClosed();
        const offsets = stop().map(frame => frame.offset).filter(offset => offset !== null);

        // Closes with an animation that starts where the sheet is
        expect(offsets.length).toBeGreaterThan(4);
        expect(offsets[0]).toBeLessThan(sheetHeight * 0.35);
        expectMonotonic(offsets, 1);
        expect(confirmations).toHaveLength(1);
    });

    test('stays open when the view refuses after asking, and asks again on the next swipe', async () => {
        const stack = await mount();
        await presentSheet(stack, { confirm: true });
        const start = pointIn('header', 30);

        await flick(start, 100);
        await expect.poll(() => confirmations.length).toBe(1);
        confirmations[0](false);
        await waitForOffset(0);
        await sleep(200);
        expect(getOffset()).toBe(0);
        expect(query('sheet-view')).not.toBeNull();

        await flick(start, 100);
        await expect.poll(() => confirmations.length).toBe(2);
        confirmations[1](true);
        await waitUntilClosed();
    });

    test.each([
        ['a tap next to the sheet', () => query('backdrop')!.click()],
        ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))],
        ['the back button', () => history.back()],
    ])('asks before closing with %s, and closes with an animation after confirmation', async (_, close) => {
        const stack = await mount();
        await presentSheet(stack, { confirm: true });
        await expect.poll(() => history.state?.counter).toBe(HistoryManager.counter);

        close();
        await expect.poll(() => confirmations.length).toBe(1);
        await sleep(200);
        expect(getOffset()).toBe(0);
        // A second tap while the dialog is open does not ask again
        query('backdrop')!.click();
        await sleep(50);
        expect(confirmations).toHaveLength(1);

        const stop = recordFrames();
        confirmations[0](true);
        await waitUntilClosed();
        const offsets = stop().map(frame => frame.offset).filter(offset => offset !== null);
        expect(offsets.length).toBeGreaterThan(4);
        expectMonotonic(offsets, 1);
    });

    test('closes when the handle is dragged down with a mouse past a quarter of its height', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const start = pointIn('handle', 10);

        await mouse('mousePressed', start.x, start.y);
        let y = start.y;
        for (let step = 0; step < 12; step++) {
            y += 12;
            await mouse('mouseMoved', start.x, y);
            await nextFrame();
        }
        expect(getOffset()).toBeGreaterThan(sheetHeight * 0.25);
        // Dragging does not select text
        expect(window.getSelection()?.toString()).toBe('');
        await sleep(150);
        await mouse('mouseReleased', start.x, y);

        await waitUntilClosed();
    });

    test('springs back after a short drag of the handle with a mouse', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const start = pointIn('handle', 10);

        await mouse('mousePressed', start.x, start.y);
        let y = start.y;
        for (let step = 0; step < 6; step++) {
            y += 10;
            await mouse('mouseMoved', start.x, y);
            await nextFrame();
        }
        expect(getOffset()).toBeGreaterThan(30);
        await sleep(150);
        await mouse('mouseReleased', start.x, y);

        await waitForOffset(0);
        expect(query('bottom-sheet')).not.toBeNull();
    });

    test('does not move the sheet when the mouse drags the content', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const start = pointIn('header', 30);

        await mouse('mousePressed', start.x, start.y);
        for (let step = 1; step <= 6; step++) {
            await mouse('mouseMoved', start.x, start.y + step * 20);
            await nextFrame();
        }
        await mouse('mouseReleased', start.x, start.y + 120);

        expect(getOffset()).toBe(0);
    });
});
