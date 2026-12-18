import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { cdp, page } from 'vitest/browser';
import { createApp, defineComponent, h, nextTick, ref, type App, type Component, type PropType } from 'vue';

import { bottomSheetSurfaceKey } from './BottomSheetSurface.js';
import { ComponentWithProperties } from './ComponentWithProperties.js';
import { HistoryManager } from './HistoryManager.js';
import ModalStackComponent from './ModalStackComponent.vue';
import { useDismiss } from './utils/navigationHooks.js';

const phone = { width: 390, height: 700 };
const headerHeight = 60;
const scrollerHeight = 400;
const sheetHeight = headerHeight + scrollerHeight;

let app: App<Element> | null = null;
let host: HTMLElement | null = null;

/** Stands in for STBottomSheet from @stamhoofd/ui, which depends on this package. Same contract, no styling. */
const TestSurface = defineComponent({
    props: {
        offset: { type: Number, default: 0 },
        viewport: { type: Object as PropType<{ height: number; top: number; bottom: number }>, required: true },
        label: { type: String, default: undefined },
    },
    emits: ['close'],
    setup(props, { emit, slots, expose }) {
        const surface = ref<HTMLElement | null>(null);
        expose({ surface });
        return () => h('div', { 'data-testid': 'bottom-sheet', 'style': { position: 'fixed', left: '0', right: '0', top: `${props.viewport.top}px`, bottom: `${props.viewport.bottom}px` } }, [
            h('div', {
                'data-testid': 'backdrop',
                'style': { position: 'absolute', inset: '0', background: 'rgba(0, 0, 0, 0.25)', touchAction: 'none', opacity: String(Math.max(0, 1 - Math.max(0, props.offset) / sheetHeight)) },
                'onClick': () => emit('close'),
            }),
            h('div', {
                'ref': surface,
                'data-testid': 'surface',
                'role': 'dialog',
                'style': { position: 'absolute', left: '0', right: '0', bottom: '0', maxHeight: '100%', display: 'flex', flexDirection: 'column', background: 'white', transform: `translate3d(0, ${props.offset}px, 0)` },
            }, [
                // Scrolls when the sheet has less room than its content, like the surface in @stamhoofd/ui
                h('div', { 'data-testid': 'content', 'style': { flex: '1 1 auto', minHeight: '0', overflowY: 'auto' } }, slots.default?.()),
            ]),
        ]);
    },
});

const SheetView = defineComponent({
    props: {
        allowClose: { type: Boolean, default: true },
    },
    setup(props, { expose }) {
        const dismiss = useDismiss();
        expose({ shouldNavigateAway: () => props.allowClose });
        return () => h('div', { 'data-testid': 'sheet-view', 'onDismissWithoutAnimation': () => dismiss({ animated: false }) }, [
            h('div', { 'data-testid': 'header', 'style': { height: `${headerHeight}px` } }, 'Leeftijdsgroep'),
            h('div', { 'data-testid': 'scroller', 'style': { height: `${scrollerHeight}px`, overflowY: 'auto', overscrollBehavior: 'contain' } }, [
                h('div', { style: { height: '1500px', background: 'linear-gradient(white, gray)' } }, 'Lange lijst'),
            ]),
        ]);
    },
});

const fieldTop = 400;
const fieldHeight = 40;

/** A form with a text field near the bottom of the sheet: a virtual keyboard would cover it. */
const FormView = defineComponent({
    setup: () => () => h('div', { 'data-testid': 'form-view' }, [
        h('div', { style: { height: `${fieldTop}px` } }, 'Leeftijdsgroep'),
        h('input', { 'data-testid': 'field', 'type': 'text', 'style': { display: 'block', boxSizing: 'border-box', height: `${fieldHeight}px`, width: '100%' } }),
        h('div', { style: { height: '20px' } }),
    ]),
});

const RootView = defineComponent({
    setup: () => () => h('div', { 'data-testid': 'root-view', 'style': { height: '100vh' } }, 'Leden'),
});

// Trace events from the DevTools protocol. Vitest cannot remove CDP listeners, so they are added once.
const traceEvents: { [key: string]: unknown }[] = [];
let onTracingComplete: (() => void) | null = null;

beforeAll(async () => {
    const session = cdp();
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    session.on('Tracing.dataCollected', (data: { value: { [key: string]: unknown }[] }) => {
        traceEvents.push(...data.value);
    });
    session.on('Tracing.tracingComplete', () => onTracingComplete?.());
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
    app?.unmount();
    host?.remove();
    app = null;
    host = null;
});

let restoreVisualViewport: (() => void) | null = null;
let restoreVirtualKeyboard: (() => void) | null = null;

/** Stands in for navigator.virtualKeyboard of Chrome on Android, where the keyboard lies over the page. */
function fakeVirtualKeyboard() {
    const original = Object.getOwnPropertyDescriptor(navigator, 'virtualKeyboard');
    const keyboard = Object.assign(new EventTarget(), { boundingRect: new DOMRect(0, 0, 0, 0), overlaysContent: true });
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
        /** Like iOS: the keyboard shrinks the visual viewport, and the browser can scroll it down to show the field. */
        keyboard(height: number, offsetTop = 0) {
            viewport.offsetTop = offsetTop;
            viewport.height = window.innerHeight - height - offsetTop;
            viewport.dispatchEvent(new Event('resize'));
            viewport.dispatchEvent(new Event('scroll'));
        },
    };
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

function getOffset() {
    const surface = query('surface');
    if (!surface) {
        return null;
    }
    const match = /translate3d\(0px, ([\d.e-]+)px, 0px\)/.exec(surface.style.transform);
    return match ? Number(match[1]) : null;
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

    test('scrolls the content to its top first, then moves the sheet in the same movement', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const scroller = query('scroller')!;
        scroller.scrollTop = 120;
        await nextFrame();
        const start = pointIn('scroller', 50);

        const y = await swipe(start, 200, 20);
        expect(scroller.scrollTop).toBe(0);
        // The finger moved 200px: the first 120px scrolled the content, the rest (minus the slop) moved the sheet
        expect(getOffset()).toBeGreaterThan(50);
        expect(getOffset()).toBeLessThanOrEqual(80);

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
        expect(getOffset()).toBeGreaterThan(50);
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

        await flick(start, 100);

        await expect.poll(getOffset).toBeGreaterThan(100);
        await waitForOffset(0);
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

    test('closes with the back button of the browser', async () => {
        const stack = await mount();
        await presentSheet(stack);
        await expect.poll(() => history.state?.counter).toBe(HistoryManager.counter);

        history.back();

        await waitUntilClosed();
    });

    test('shrinks above the virtual keyboard and keeps the focused field visible', async () => {
        const keyboard = fakeVisualViewport();
        const stack = await mount();
        await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();
        await waitForOffset(0);
        const field = query('field')! as HTMLInputElement;
        field.focus();
        expect(query('surface')!.getBoundingClientRect().bottom).toBe(phone.height);

        keyboard.keyboard(300);

        // The sheet ends where the keyboard starts and its content scrolls to the field
        const visibleBottom = phone.height - 300;
        await expect.poll(() => query('surface')!.getBoundingClientRect().bottom).toBe(visibleBottom);
        expect(query('surface')!.getBoundingClientRect().height).toBe(visibleBottom);
        await expect.poll(() => field.getBoundingClientRect().bottom).toBeLessThanOrEqual(visibleBottom);
        expect(field.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
        expect(query('content')!.scrollTop).toBeGreaterThan(0);
        expect(document.activeElement).toBe(field);
        expect(getOffset()).toBe(0);

        // Closing the keyboard gives the sheet its full height back, without moving it
        keyboard.keyboard(0);
        await expect.poll(() => query('surface')!.getBoundingClientRect().bottom).toBe(phone.height);
        expect(getOffset()).toBe(0);
    });

    test('follows the visual viewport when the browser scrolls it to show the field', async () => {
        const keyboard = fakeVisualViewport();
        const stack = await mount();
        await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();
        await waitForOffset(0);
        query('field')!.focus();

        keyboard.keyboard(300, 100);

        await expect.poll(() => query('bottom-sheet')!.getBoundingClientRect().top).toBe(100);
        const visibleBottom = phone.height - 300;
        expect(query('surface')!.getBoundingClientRect().bottom).toBe(visibleBottom);
        await expect.poll(() => query('field')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(visibleBottom);
        expect(query('field')!.getBoundingClientRect().top).toBeGreaterThanOrEqual(100);
    });

    test('stays above a keyboard that lies over the page (VirtualKeyboard API)', async () => {
        const keyboard = fakeVirtualKeyboard();
        const stack = await mount();
        await stack.present({ components: [new ComponentWithProperties(FormView)], modalDisplayStyle: 'bottom-sheet' });
        await nextTick();
        await waitForOffset(0);
        const field = query('field')!;
        field.focus();

        keyboard.open(300);

        const visibleBottom = phone.height - 300;
        await expect.poll(() => query('surface')!.getBoundingClientRect().bottom).toBe(visibleBottom);
        await expect.poll(() => field.getBoundingClientRect().bottom).toBeLessThanOrEqual(visibleBottom);

        keyboard.open(0);
        await expect.poll(() => query('surface')!.getBoundingClientRect().bottom).toBe(phone.height);
    });

    test('handles all viewport events of a frame at once', async () => {
        const keyboard = fakeVisualViewport();
        const stack = await mount();
        await presentSheet(stack);
        const sheet = query('bottom-sheet')!;
        const updates: string[] = [];
        const observer = new MutationObserver(() => updates.push(sheet.style.bottom));
        observer.observe(sheet, { attributes: true, attributeFilter: ['style'] });

        keyboard.keyboard(100);
        keyboard.keyboard(200);
        keyboard.keyboard(300);
        expect(sheet.style.bottom).toBe('0px');
        await nextFrame();
        await nextFrame();
        observer.disconnect();

        expect(updates).toEqual(['300px']);
    });

    test('only changes transform and opacity while dragging: no layout', async () => {
        const stack = await mount();
        await presentSheet(stack);
        const scroller = query('scroller')!;
        const start = pointIn('scroller', 50);
        const session = cdp();

        await touch('touchStart', start.x, start.y);
        // The first moves decide the direction; measure once the sheet follows the finger
        for (let step = 1; step <= 3; step++) {
            await touch('touchMove', start.x, start.y + step * 10);
            await nextFrame();
        }
        traceEvents.length = 0;
        await session.send('Tracing.start', {
            traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] },
            transferMode: 'ReportEvents',
        });
        let y = start.y + 30;
        for (let step = 0; step < 20; step++) {
            y += 8;
            await touch('touchMove', start.x, y);
            await nextFrame();
        }
        const complete = new Promise<void>((resolve) => {
            onTracingComplete = resolve;
        });
        await session.send('Tracing.end');
        await complete;
        const events = traceEvents.slice();
        const count = (name: string) => events.filter(event => event.name === name && event.ph !== 'E').length;
        const styleUpdates = events
            .filter(event => event.name === 'UpdateLayoutTree' && event.ph !== 'B')
            .map((event) => {
                const args = event.args as { elementCount?: number; endData?: { elementCount?: number } } | undefined;
                return args?.elementCount ?? args?.endData?.elementCount ?? 0;
            });

        expect(getOffset()).toBeGreaterThan(150);
        expect(scroller.scrollTop).toBe(0);
        expect(count('FireAnimationFrame')).toBeGreaterThanOrEqual(20);
        expect(count('Layout')).toBe(0);
        // One style update per frame, for the transform of the sheet and the opacity of the backdrop only
        expect(styleUpdates.length).toBeGreaterThan(0);
        expect(styleUpdates.length).toBeLessThanOrEqual(count('FireAnimationFrame'));
        expect(Math.max(...styleUpdates)).toBeLessThanOrEqual(2);

        await sleep(150);
        await touch('touchEnd', start.x, y);
    });
});
