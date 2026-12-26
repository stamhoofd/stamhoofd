import { afterEach, describe, expect, test, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, onMounted, onUnmounted, ref, type App } from 'vue';

import { ComponentWithProperties } from './ComponentWithProperties.js';
import ComponentWithPropertiesInstance from './ComponentWithPropertiesInstance.js';
import NavigationController from './NavigationController.vue';
import { useAnimateHeightChange, useContentState } from './utils/navigationHooks.js';

const VIEW_WIDTH = 320;
const INITIAL_HEIGHT = 240;
const CONTENT_HEIGHT = 360;
const RESIZED_HEIGHT = 420;
const MID_NAVIGATION_HEIGHT = 300;
const RETARGETED_HEIGHT = 800;
const FLUID_CONTENT_WIDTH = 200;

const CONTENT_ANIMATION_DURATION = 1_000;
const NAVIGATION_ANIMATION_DURATION = 1_000;
const MAX_CHANGE_FRACTION = 0.1;

let app: App<Element> | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
    vi.restoreAllMocks();
    app?.unmount();
    host?.remove();
    app = null;
    host = null;
});
function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

describe('NavigationController size animations', () => {
    test('keeps an intentional loading freeze beyond the recovery timer', async () => {
        let setHasContent!: (value: boolean) => void;
        const LoadingView = defineComponent({
            setup() {
                setHasContent = useContentState();
                return () => h('div', { style: viewStyle(INITIAL_HEIGHT) });
            },
        });
        await mountController(new ComponentWithProperties(LoadingView));
        setHasContent(false);
        await nextTick();

        const element = getControllerElement();
        expect(element.style.height).not.toBe('');
        await sleep(1_200);
        expect(element.style.height).not.toBe('');
    });

    test('does not collapse while content loads and grows smoothly when it arrives', async () => {
        let revealContent!: (() => Promise<void>);
        let abruptResizeContent!: (() => Promise<void>);

        const InitialView = fixedHeightView('Initial view', INITIAL_HEIGHT);
        const AsyncView = defineComponent({
            name: 'AsyncView',
            setup() {
                const hasContent = ref(false);
                const height = ref(CONTENT_HEIGHT);
                const setHasContent = useContentState();
                let text = ref('Loading...');

                setHasContent(false);
                revealContent = async () => {
                    hasContent.value = true;
                    text.value = 'Loaded content';
                    await nextTick();
                    setHasContent(true);
                };
                abruptResizeContent = async () => {
                    text.value = 'Resized content';
                    height.value = RESIZED_HEIGHT;
                    await nextTick();
                };

                return () => h('div', {
                    'data-testid': 'async-view',
                    'style': viewStyle(hasContent.value ? height.value : 0),
                }, text.value);
            },
        });

        const initial = new ComponentWithProperties(InitialView);
        const asyncView = new ComponentWithProperties(AsyncView);
        const controller = await mountController(initial);
        const element = getControllerElement();

        expect(element.getBoundingClientRect().width).toBeCloseTo(VIEW_WIDTH, 0);
        expect(element.getBoundingClientRect().height).toBeCloseTo(INITIAL_HEIGHT, 0);

        const pushPromise = controller.push({
            components: [asyncView],
            animated: true,
            adjustHistory: false,
        });
        const loadingFrames = await sampleSizes(element, NAVIGATION_ANIMATION_DURATION + 200);
        await pushPromise;

        expect(Math.min(...loadingFrames.map(frame => frame.height))).toBeGreaterThanOrEqual(INITIAL_HEIGHT - 1);
        expect(Math.max(...loadingFrames.map(frame => frame.height))).toBeLessThanOrEqual(INITIAL_HEIGHT + 1);
        expect(element.getBoundingClientRect().height).toBeCloseTo(INITIAL_HEIGHT, 0);

        await revealContent();
        const revealFrames = await sampleSizes(element, CONTENT_ANIMATION_DURATION + 150);
        const revealHeights = revealFrames.map(frame => frame.height);

        expect(Math.min(...revealHeights)).toBeGreaterThanOrEqual(INITIAL_HEIGHT - 1);
        expect(Math.max(...revealHeights)).toBeLessThanOrEqual(CONTENT_HEIGHT + 1);
        expect(revealHeights.some(height => height > INITIAL_HEIGHT + 10 && height < CONTENT_HEIGHT - 10)).toBe(true);
        expectMaximumHeightChange(
            revealFrames,
            CONTENT_ANIMATION_DURATION * MAX_CHANGE_FRACTION,
            (CONTENT_HEIGHT - INITIAL_HEIGHT) * MAX_CHANGE_FRACTION,
        );
        expect(element.getBoundingClientRect().height).toBeCloseTo(CONTENT_HEIGHT, 0);

        // This is not animated
        await abruptResizeContent();
        await nextFrame();
        expect(element.getBoundingClientRect().width).toBeCloseTo(VIEW_WIDTH, 0);
        expect(element.getBoundingClientRect().height).toBeCloseTo(RESIZED_HEIGHT, 0);
    });

    test('retargets an in-progress navigation height animation', async () => {
        let animateToRetargetedHeight!: () => Promise<void>;
        const InitialView = fixedHeightView('Initial view', INITIAL_HEIGHT);
        const RetargetingView = defineComponent({
            name: 'RetargetingView',
            setup() {
                const height = ref(MID_NAVIGATION_HEIGHT);
                const animateHeightChange = useAnimateHeightChange();

                animateToRetargetedHeight = async () => {
                    await animateHeightChange(() => {
                        height.value = RETARGETED_HEIGHT;
                    });
                };

                return () => h('div', {
                    'data-testid': 'retargeting-view',
                    'style': viewStyle(height.value),
                }, 'Retargeting view');
            },
        });

        const controller = await mountController(new ComponentWithProperties(InitialView));
        const element = getControllerElement();
        expect(element.getBoundingClientRect().width).toBeCloseTo(VIEW_WIDTH, 0);
        const pushPromise = controller.push({
            components: [new ComponentWithProperties(RetargetingView)],
            animated: true,
            adjustHistory: false,
        });

        await sleep(CONTENT_ANIMATION_DURATION / 2);
        const heightBeforeRetarget = await waitForHeightChange(element, INITIAL_HEIGHT);
        expect(heightBeforeRetarget).toBeGreaterThan(INITIAL_HEIGHT);
        expect(heightBeforeRetarget).toBeLessThan(MID_NAVIGATION_HEIGHT);

        await animateToRetargetedHeight();
        const retargetedFrames = await sampleSizes(element, CONTENT_ANIMATION_DURATION + 150);
        const retargetedHeights = retargetedFrames.map(frame => frame.height);
        await pushPromise;

        expect(Math.min(...retargetedHeights)).toBeGreaterThanOrEqual(INITIAL_HEIGHT - 1);
        expect(Math.max(...retargetedHeights)).toBeLessThanOrEqual(RETARGETED_HEIGHT + 1);
        expect(retargetedHeights.some(height => height > MID_NAVIGATION_HEIGHT && height < RETARGETED_HEIGHT)).toBe(true);
        expectMaximumHeightChange(
            retargetedFrames,
            CONTENT_ANIMATION_DURATION * MAX_CHANGE_FRACTION,
            (RETARGETED_HEIGHT - heightBeforeRetarget) * MAX_CHANGE_FRACTION,
        );
        expect(element.getBoundingClientRect().width).toBeCloseTo(VIEW_WIDTH, 0);
        expect(element.getBoundingClientRect().height).toBeCloseTo(RETARGETED_HEIGHT, 0);
    });

    test('animates to the size a pushed view gets in a container that is as wide as its content, without a jump at the end', async () => {
        // Like a popover: the view fills the width of the controller, its content is narrower
        const FluidView = defineComponent({
            name: 'FluidView',
            setup() {
                return () => h('div', { 'data-testid': 'fluid-view', 'style': { background: 'white' } }, [
                    h('div', { style: { width: `${FLUID_CONTENT_WIDTH}px`, height: `${CONTENT_HEIGHT}px` } }, 'Fluid view'),
                ]);
            },
        });

        const controller = await mountController(new ComponentWithProperties(fixedHeightView('Initial view', INITIAL_HEIGHT)), { asWideAsContent: true });
        const element = getControllerElement();
        expect(element.getBoundingClientRect().width).toBeCloseTo(VIEW_WIDTH, 0);

        const pushPromise = controller.push({
            components: [new ComponentWithProperties(FluidView)],
            animated: true,
            adjustHistory: false,
        });
        const frames = await sampleSizes(element, NAVIGATION_ANIMATION_DURATION + 300);
        await pushPromise;
        await waitUntilUnfrozen(element);
        frames.push(measureFrame(element, frames[frames.length - 1].time + 1));

        expectMonotonic(frames.map(frame => frame.width), -1);
        expectMonotonic(frames.map(frame => frame.height), 1);
        expectEndsAtUnfrozenSize(frames);
        expect(frames.some(frame => frame.width > FLUID_CONTENT_WIDTH + 10 && frame.width < VIEW_WIDTH - 10)).toBe(true);
        expect(element.getBoundingClientRect().width).toBeCloseTo(FLUID_CONTENT_WIDTH, 0);
        expect(element.getBoundingClientRect().height).toBeCloseTo(CONTENT_HEIGHT, 0);
    });

    test('animates on to the new height when the pushed view grows during the animation, without a jump at the end', async () => {
        let grow!: () => void;
        const GrowingView = defineComponent({
            name: 'GrowingView',
            setup() {
                const height = ref(CONTENT_HEIGHT);
                grow = () => {
                    height.value = RESIZED_HEIGHT;
                };
                return () => h('div', { 'data-testid': 'growing-view', 'style': viewStyle(height.value) }, 'Growing view');
            },
        });

        const controller = await mountController(new ComponentWithProperties(fixedHeightView('Initial view', INITIAL_HEIGHT)));
        const element = getControllerElement();

        const pushPromise = controller.push({
            components: [new ComponentWithProperties(GrowingView)],
            animated: true,
            adjustHistory: false,
        });
        // Items that load while the view slides in
        setTimeout(() => grow(), NAVIGATION_ANIMATION_DURATION / 2);
        const frames = await sampleSizes(element, NAVIGATION_ANIMATION_DURATION + CONTENT_ANIMATION_DURATION + 300);
        await pushPromise;
        await waitUntilUnfrozen(element);
        frames.push(measureFrame(element, frames[frames.length - 1].time + 1));

        expectMonotonic(frames.map(frame => frame.height), 1);
        expectEndsAtUnfrozenSize(frames);
        expect(frames.some(frame => frame.height > CONTENT_HEIGHT + 10 && frame.height < RESIZED_HEIGHT - 10), frames.map(frame => `${frame.time.toFixed(0)}: ${frame.height.toFixed(1)}`).join(', ')).toBe(true);
        expect(element.getBoundingClientRect().height).toBeCloseTo(RESIZED_HEIGHT, 0);
    });
    test('animates from where it is when a pop interrupts a push, without a jump', async () => {
        const controller = await mountController(new ComponentWithProperties(fixedHeightView('Initial view', INITIAL_HEIGHT)));
        const element = getControllerElement();

        const pushPromise = controller.push({
            components: [new ComponentWithProperties(fixedHeightView('Pushed view', CONTENT_HEIGHT))],
            animated: true,
            adjustHistory: false,
        });
        await sleep(NAVIGATION_ANIMATION_DURATION / 2);
        const heightBeforePop = element.getBoundingClientRect().height;
        expect(heightBeforePop).toBeGreaterThan(INITIAL_HEIGHT + 10);
        expect(heightBeforePop).toBeLessThan(CONTENT_HEIGHT - 10);

        const popPromise = controller.pop({ animated: true });
        const frames = await sampleSizes(element, NAVIGATION_ANIMATION_DURATION + 300);
        await pushPromise;
        await popPromise;
        await waitUntilUnfrozen(element);
        frames.push(measureFrame(element, frames[frames.length - 1].time + 1));

        expectMonotonic(frames.map(frame => frame.height), -1);
        // Linear from where it was to the initial height takes about 0.06 px per ms
        expectNoJumps(frames, 0.5);
        expectEndsAtUnfrozenSize(frames);
        expect(element.getBoundingClientRect().height).toBeCloseTo(INITIAL_HEIGHT, 0);
    });

    test('keeps its size for a view that loads in a navigation controller inside its main view', async () => {
        // Like the filter sheet of a table, in a modal stack inside the navigation controller of the app
        const errors = vi.spyOn(console, 'error');
        let setHasContent!: (value: boolean) => void;
        const SheetView = defineComponent({
            setup() {
                setHasContent = useContentState();
                return () => h('div', { style: viewStyle(INITIAL_HEIGHT) });
            },
        });
        const sheet = new ComponentWithProperties(NavigationController, { root: new ComponentWithProperties(SheetView) });
        const AppView = defineComponent({
            setup() {
                return () => h('div', { style: viewStyle(INITIAL_HEIGHT) }, [h(ComponentWithPropertiesInstance, { component: sheet })]);
            },
        });
        await mountController(new ComponentWithProperties(AppView));
        const element = getControllerElement();

        setHasContent(false);
        await sleep(100);
        setHasContent(true);
        // Past the timer that unfreezes a size that stayed frozen, which logs an error
        await sleep(NAVIGATION_ANIMATION_DURATION * 2 + 200);

        expect(errors.mock.calls.filter(([message]) => String(message).includes('still frozen'))).toEqual([]);
        expect(element.style.height).toBe('');
    });
});

describe('NavigationController keep-alive', () => {
    test('keeps a covered view mounted while another view is pushed and popped', async () => {
        let mounts = 0;
        let unmounts = 0;
        const RootView = defineComponent({
            name: 'RootView',
            setup() {
                onMounted(() => mounts++);
                onUnmounted(() => unmounts++);
                return () => h('div', { 'data-testid': 'root-view', 'style': viewStyle(INITIAL_HEIGHT) }, 'Root view');
            },
        });

        const controller = await mountController(new ComponentWithProperties(RootView));
        const rootElement = host!.querySelector('[data-testid="root-view"]');
        expect(rootElement).not.toBeNull();

        await controller.push({
            components: [new ComponentWithProperties(fixedHeightView('Pushed view', INITIAL_HEIGHT))],
            animated: false,
            adjustHistory: false,
        });
        await controller.pop({ animated: false });
        await nextTick();

        expect(unmounts).toBe(0);
        expect(mounts).toBe(1);
        expect(host!.querySelector('[data-testid="root-view"]')).toBe(rootElement);
    });

    test.each([
        { action: 'pop', destroy: true },
        { action: 'replace', destroy: true },
        { action: 'pop', destroy: false },
        { action: 'replace', destroy: false },
    ])('unmounts a covered view that is removed together with the visible view, unless it may not be destroyed ($action, destroy: $destroy)', async ({ action, destroy }) => {
        const onUnmount = vi.fn();
        const CoveredView = defineComponent({
            name: 'CoveredView',
            setup() {
                onUnmounted(onUnmount);
                return () => h('div', { style: viewStyle(INITIAL_HEIGHT) }, 'Covered view');
            },
        });
        const push = (component: ReturnType<typeof defineComponent>, replace = 0) => controller.push({
            components: [new ComponentWithProperties(component)],
            animated: false,
            adjustHistory: false,
            replace,
            destroy,
        });

        const controller = await mountController(new ComponentWithProperties(fixedHeightView('Root view', INITIAL_HEIGHT)));
        await push(CoveredView);
        await push(fixedHeightView('Visible view', INITIAL_HEIGHT));
        expect(onUnmount).not.toHaveBeenCalled();

        if (action === 'pop') {
            await controller.pop({ count: 2, animated: false, destroy });
        } else {
            await push(fixedHeightView('Replacement', INITIAL_HEIGHT), 2);
        }
        await nextTick();

        expect(onUnmount).toHaveBeenCalledTimes(destroy ? 1 : 0);
        expect(host!.querySelector(`[data-testid="${action === 'pop' ? 'root-view' : 'replacement'}"]`)).not.toBeNull();
    });
});

function fixedHeightView(name: string, height: number) {
    return defineComponent({
        name: name.replaceAll(' ', ''),
        setup() {
            return () => h('div', {
                'data-testid': name.toLowerCase().replaceAll(' ', '-'),
                'style': viewStyle(height),
            }, name);
        },
    });
}

function viewStyle(height: number) {
    return {
        boxSizing: 'border-box',
        height: `${height}px`,
        width: `${VIEW_WIDTH}px`,
        border: '5px solid black',
        background: 'white',
    };
}

/**
 * `asWideAsContent` places the controller in a container that is as wide as its content, like the positionable
 * sheet and the popover of a filter group.
 */
async function mountController(root: ComponentWithProperties, options: { asWideAsContent?: boolean } = {}) {
    let resolveController: (controller: InstanceType<typeof NavigationController>) => void;
    const mounted = new Promise<InstanceType<typeof NavigationController>>((resolve) => {
        resolveController = resolve;
    });

    const TestApp = defineComponent({
        setup() {
            const controller = ref<InstanceType<typeof NavigationController> | null>(null);
            onMounted(() => resolveController(controller.value!));
            return () => h(NavigationController, {
                ref: controller,
                root,
            });
        },
    });

    host = document.createElement('div');
    // eslint-disable-next-line no-unsanitized/property -- Test-owned CSS fixture interpolating only numeric animation/layout constants.
    host.innerHTML = `
        <style>
            .mount {
                width: ${VIEW_WIDTH}px;
            }

            .mount.as-wide-as-content {
                position: absolute;
                top: 0;
                left: 0;
                width: auto;
            }

            .navigation-controller {
                --navigation-transition-duration: ${NAVIGATION_ANIMATION_DURATION}ms;
                --navigation-pop-transition-duration: ${NAVIGATION_ANIMATION_DURATION}ms;
                transition: height ${CONTENT_ANIMATION_DURATION}ms linear, width ${CONTENT_ANIMATION_DURATION}ms linear;
                outline: 5px solid red;
                overflow: hidden;
            }
        </style>
        <div class="mount${options.asWideAsContent ? ' as-wide-as-content' : ''}"></div>
    `;
    document.body.append(host);
    app = createApp(TestApp);
    app.mount(host.querySelector('.mount')!);

    await nextTick();
    await nextFrame();

    // Wait for navigation finished
    await sleep(2_000);
    return await mounted;
}

async function waitForHeightChange(element: HTMLElement, initialHeight: number) {
    const timeoutAt = performance.now() + NAVIGATION_ANIMATION_DURATION;
    while (performance.now() < timeoutAt) {
        const height = element.getBoundingClientRect().height;
        if (height > initialHeight + 1) {
            return height;
        }
        await nextFrame();
    }
    throw new Error('NavigationController height did not start changing');
}

function getControllerElement() {
    const element = host?.querySelector<HTMLElement>('.navigation-controller');
    if (!element) {
        throw new Error('NavigationController did not render');
    }
    return element;
}

/** `target` is the frozen size the controller animates to, null when it is not frozen. */
type SizeFrame = { time: number; width: number; height: number; target: { width: number; height: number } | null };

function measureFrame(element: HTMLElement, time: number): SizeFrame {
    const rect = element.getBoundingClientRect();
    const frozen = element.style.height !== '' || element.style.width !== '';
    return {
        time,
        width: rect.width,
        height: rect.height,
        target: frozen ? { width: parseFloat(element.style.width), height: parseFloat(element.style.height) } : null,
    };
}

/** Measures the controller in every animation frame, timed with the time of the frame so a slow test runner does not show jumps that are not there. */
async function sampleSizes(element: HTMLElement, duration: number) {
    const frames: SizeFrame[] = [measureFrame(element, 0)];
    let startedAt: number | null = null;
    let time = 0;

    do {
        const frameTime = await nextFrame();
        startedAt ??= frameTime;
        time = frameTime - startedAt;
        frames.push(measureFrame(element, time));
    } while (time < duration);

    return frames;
}

/**
 * While its size is frozen, the controller animates to the size it gets once it is unfrozen. Otherwise the size
 * jumps when the animation ends.
 */
function expectEndsAtUnfrozenSize(frames: SizeFrame[]) {
    const lastFrozen = frames.findLastIndex(frame => frame.target);
    const unfrozen = frames.findIndex((frame, index) => index > lastFrozen && !frame.target);
    expect(lastFrozen, 'the size was frozen during the animation').toBeGreaterThanOrEqual(0);
    expect(unfrozen, 'the size was unfrozen after the animation').toBeGreaterThan(lastFrozen);
    const description = frames.map(frame => `${frame.time.toFixed(0)}: ${frame.width.toFixed(1)}x${frame.height.toFixed(1)}${frame.target ? ` (to ${frame.target.width}x${frame.target.height})` : ''}`).join(', ');
    expect(frames[lastFrozen].target!.width, description).toBeCloseTo(frames[unfrozen].width, 0);
    expect(frames[lastFrozen].target!.height, description).toBeCloseTo(frames[unfrozen].height, 0);
}

/** The controller no longer pins its size, so its size is the one its views give it. */
async function waitUntilUnfrozen(element: HTMLElement) {
    await expect.poll(() => element.style.height === '' && element.style.width === '', { timeout: CONTENT_ANIMATION_DURATION * 3 }).toBe(true);
}

/** The height never changes faster than `max` px per ms between two frames. */
function expectNoJumps(frames: SizeFrame[], max: number) {
    for (let i = 1; i < frames.length; i++) {
        const speed = Math.abs(frames[i].height - frames[i - 1].height) / Math.max(1, frames[i].time - frames[i - 1].time);
        expect(speed, `frame ${i} of ${frames.map(frame => `${frame.time.toFixed(0)}: ${frame.height.toFixed(1)}`).join(', ')}`).toBeLessThanOrEqual(max);
    }
}

/** The values only increase (1) or only decrease (-1), allowing for subpixel rounding. */
function expectMonotonic(values: number[], direction: 1 | -1) {
    for (let i = 1; i < values.length; i++) {
        expect((values[i] - values[i - 1]) * direction, `frame ${i} of ${values.map(v => v.toFixed(1)).join(', ')}`).toBeGreaterThanOrEqual(-0.5);
    }
}

function expectMaximumHeightChange(
    frames: SizeFrame[],
    period: number,
    maximumChange: number,
) {
    const renderingTolerance = 1;
    let largestChange = 0;

    for (let startIndex = 0; startIndex < frames.length; startIndex++) {
        const start = frames[startIndex];
        for (let endIndex = startIndex + 1; endIndex < frames.length; endIndex++) {
            const end = frames[endIndex];
            if (end.time - start.time > period) {
                break;
            }
            largestChange = Math.max(largestChange, Math.abs(end.height - start.height));
        }
    }

    expect(largestChange).toBeLessThanOrEqual(maximumChange + renderingTolerance);
}

function nextFrame() {
    return new Promise<number>(resolve => requestAnimationFrame(time => resolve(time)));
}
