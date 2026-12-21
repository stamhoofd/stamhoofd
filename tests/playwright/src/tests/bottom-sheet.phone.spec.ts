// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect } from '@playwright/test';
import { WorkerData } from '../helpers/index.js';

/**
 * The bottom sheet of @stamhoofd/browser-navigation with the surface of @stamhoofd/ui, on a phone in WebKit and
 * Chromium (projects phone-webkit and phone-chromium). Animations are measured in every frame: the sheet must move in
 * one direction, without scrollbars. No view uses it yet, so the tests open it on a test page of the
 * Playwright build of the web app (frontend/app/web-app/playwright).
 *
 * Playwright has no touch gestures, so the tests dispatch touch events. They do not scroll the page natively like a
 * real finger does: the content is scrolled with scrollTop before a gesture starts.
 */
test.describe('Bottom sheet on a phone @bottom-sheet', () => {
    test.beforeEach(async ({ page }) => {
        await page.addInitScript(installKeyboard);
        await page.goto(WorkerData.urls.dashboard + '/playwright/bottom-sheet.html');
        await page.getByRole('button', { name: 'Open de bottom sheet' }).click();
        await waitForOffset(page, 0);
    });

    test('opens from below and closes on a quick swipe down', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const box = (await sheet.boundingBox())!;
        expect(box.y + box.height).toBe(await innerHeight(page));
        expect(box.y).toBeGreaterThanOrEqual(40);

        await flick(sheet, { x: box.x + box.width / 2, y: box.y + 10 }, 120);

        await expect(sheet).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Open de bottom sheet' })).toBeVisible();
    });

    test('springs back after a short, slow drag', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const box = (await sheet.boundingBox())!;

        const finger = new Finger(page, sheet, { x: box.x + box.width / 2, y: box.y + 10 });
        await finger.down();
        for (let step = 0; step < 10; step++) {
            await finger.move(10);
            await nextFrame(page);
        }
        expect(await getOffset(page)).toBeGreaterThan(50);
        await page.waitForTimeout(150); // Lift the finger without speed
        await finger.up();

        await waitForOffset(page, 0);
        await expect(sheet).toBeVisible();
    });

    test('scrolls the content to its top first, then only bounces the sheet in the same movement', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const content = sheet.getByRole('main');
        await content.evaluate((element) => {
            element.scrollTop = 150;
        });
        expect(await content.evaluate(element => element.scrollTop)).toBe(150);
        const box = (await content.boundingBox())!;

        const finger = new Finger(page, content, { x: box.x + box.width / 2, y: box.y + 100 });
        await finger.down();
        for (let step = 0; step < 25; step++) {
            await finger.move(10);
            await nextFrame(page);
        }

        // 250px down: the first 150px scroll the content to its top, the sheet bounces with resistance the rest of the way
        expect(await content.evaluate(element => element.scrollTop)).toBe(0);
        const offset = (await getOffset(page))!;
        expect(offset).toBeGreaterThan(10);
        expect(offset).toBeLessThan(100 * 0.6);

        await page.waitForTimeout(150);
        await finger.up();
        await waitForOffset(page, 0);
        expect(await content.evaluate(element => element.scrollTop)).toBe(0);
    });

    test('does not close when a swipe scrolls the content to its top and keeps going', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const content = sheet.getByRole('main');
        await content.evaluate((element) => {
            element.scrollTop = 150;
        });
        const box = (await content.boundingBox())!;
        const start = { x: box.x + box.width / 2, y: box.y + 50 };

        // A fast swipe of 400px (from the top of the content, this closes the sheet), then another one 100ms later, as
        // when scrolling up with repeated swipes. Both run in the page: between Playwright calls, more time can pass.
        await flick(content, start, [400, 200]);

        await waitForOffset(page, 0);
        await expect(sheet).toBeVisible();
    });

    test('closes on a swipe down on the content when it starts at its top', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const content = sheet.getByRole('main');
        expect(await content.evaluate(element => element.scrollTop)).toBe(0);
        const box = (await content.boundingBox())!;

        await flick(content, { x: box.x + box.width / 2, y: box.y + 50 }, 120);

        await expect(sheet).toHaveCount(0);
    });

    test('closes on a new swipe after scrolling the content to its top and a pause', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const content = sheet.getByRole('main');
        await content.evaluate((element) => {
            element.scrollTop = 150;
        });
        const box = (await content.boundingBox())!;
        const start = { x: box.x + box.width / 2, y: box.y + 50 };

        await flick(content, start, 400);
        await waitForOffset(page, 0);
        await expect(sheet).toBeVisible();
        await scrollToTop(content);
        await page.waitForTimeout(500); // Longer than the scroll lock of 0.4s

        await flick(content, start, 120);
        await expect(sheet).toHaveCount(0);
    });

    test('closes with the back button of the browser', async ({ page }) => {
        await page.goBack();

        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Open de bottom sheet' })).toBeVisible();
    });

    test('stays in place when the keyboard opens and scrolls the focused field above it', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const field = sheet.getByRole('textbox', { name: 'Andere groep' });
        await field.focus();
        const height = await innerHeight(page);
        const visibleBottom = height - 300;
        const before = await sheet.boundingBox();
        // Without scrolling, the keyboard would cover the field
        expect(bottomOf((await field.boundingBox())!)).toBeGreaterThan(visibleBottom);

        await openKeyboard(page, 300);

        // The sheet runs on below the keyboard; the field scrolls above it
        await expect.poll(async () => bottomOf((await field.boundingBox())!)).toBeLessThanOrEqual(visibleBottom);
        expect(await sheet.boundingBox()).toEqual(before);
        expect((await field.boundingBox())!.y).toBeGreaterThan(0);
        await expect(field).toBeFocused();
        expect(await getOffset(page)).toBe(0);

        // Typing does not move anything
        const content = sheet.getByRole('main');
        const scrollTop = await content.evaluate(element => element.scrollTop);
        await field.pressSequentially('Kampteam');
        await expect(field).toHaveValue('Kampteam');
        expect(await sheet.boundingBox()).toEqual(before);
        expect(await content.evaluate(element => element.scrollTop)).toBe(scrollTop);

        // Closing the keyboard does not move the sheet either
        await openKeyboard(page, 0);
        await page.waitForTimeout(100);
        expect(await sheet.boundingBox()).toEqual(before);
        expect(await getOffset(page)).toBe(0);
    });

    test('shows the last element above the keyboard after scrolling to the end', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const content = sheet.getByRole('main');
        const before = await sheet.boundingBox();
        const visibleBottom = await innerHeight(page) - 300;

        await openKeyboard(page, 300);
        // The content pads the keyboard like a bottom safe area: it can scroll further, the sheet stays in place
        await expect.poll(() => content.evaluate(element => parseFloat(getComputedStyle(element).paddingBottom))).toBeGreaterThanOrEqual(300);
        expect(await sheet.boundingBox()).toEqual(before);

        await content.evaluate((element) => {
            element.scrollTop = element.scrollHeight;
        });
        const last = sheet.getByRole('textbox', { name: 'Andere groep' });
        expect(bottomOf((await last.boundingBox())!)).toBeLessThanOrEqual(visibleBottom);
        expect((await last.boundingBox())!.y).toBeGreaterThan((await sheet.boundingBox())!.y);
    });

    test('stays in place on the screen when iOS scrolls the page to show the field', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const field = sheet.getByRole('textbox', { name: 'Andere groep' });
        await field.focus();
        const height = await innerHeight(page);
        const before = (await sheet.boundingBox())!;

        await openKeyboard(page, 300, 100);

        // iOS moves the page up by 100px: the sheet moves down as much, so it stays in place on the screen
        await expect.poll(async () => (await sheet.boundingBox())!.y).toBe(before.y + 100);
        expect((await sheet.boundingBox())!.height).toBe(before.height);
        const visibleBottom = height - 300;
        await expect.poll(async () => bottomOf((await field.boundingBox())!)).toBeLessThanOrEqual(visibleBottom);
        expect((await field.boundingBox())!.y).toBeGreaterThanOrEqual(100);
    });

    test('pushes and pops a view without scrollbars or jumps', async ({ page }, testInfo) => {
        // In WebKit on Linux (CI) the height of the sheet sometimes jumps to the new view without a transition, although
        // the page renders and NavigationController sets both heights: STA-1796 (https://linear.app/stamhoofd/issue/STA-1796)
        test.fixme(testInfo.project.name === 'phone-webkit', 'Height does not always animate in WebKit on Linux (STA-1796)');
        // NavigationController does not animate with reduced motion, and this test is about the animation
        expect(await prefersReducedMotion(page)).toBe(false);
        const sheet = page.getByRole('dialog');
        const heightBefore = await controllerHeight(page);

        await recordFrames(page);
        await sheet.getByRole('button', { name: 'Kies de groepsleiding' }).click();
        await waitForNavigationAnimation(page);
        let recording = await stopRecording(page);
        await expect(sheet.getByRole('checkbox', { name: 'Adjunct' })).toBeVisible();
        const heightAfterPush = await controllerHeight(page);
        // The views have different heights, so the height of the sheet has to animate between them
        expect(heightAfterPush).toBeLessThan(heightBefore - 50);
        expectHeightAnimation(recording, heightBefore, heightAfterPush, testInfo);
        // The sheet gets shorter: its top only moves down
        expectMonotonic(recording.frames.map(frame => frame.top), 1);

        await recordFrames(page);
        await sheet.getByRole('button', { name: 'Terug' }).click();
        await waitForNavigationAnimation(page);
        recording = await stopRecording(page);
        await expect(sheet.getByRole('checkbox', { name: 'Kapoenen' })).toBeVisible();
        expect(await controllerHeight(page)).toBe(heightBefore);
        expectHeightAnimation(recording, heightAfterPush, heightBefore, testInfo);
        expectMonotonic(recording.frames.map(frame => frame.top), -1);
    });

    test('springs back from a stretch at the end of the content without a jump', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const content = sheet.getByRole('main');
        await content.evaluate((element) => {
            element.scrollTop = element.scrollHeight;
        });
        const box = (await content.boundingBox())!;

        const finger = new Finger(page, content, { x: box.x + box.width / 2, y: box.y + box.height - 50 });
        await finger.down();
        for (let step = 0; step < 15; step++) {
            await finger.move(-10);
            await nextFrame(page);
        }
        const released = (await getOffset(page))!;
        expect(released).toBeLessThan(-10);

        await recordFrames(page);
        await finger.up();
        await waitForOffset(page, 0);
        await nextFrame(page);
        const offsets = (await stopRecording(page)).frames.map(frame => frame.offset!);

        // Back into place from where the finger let go: no drop at the release, no bounce below its place
        expect(offsets[0]).toBeLessThanOrEqual(released * 0.8);
        expectMonotonic(offsets, 1);
        expect(offsets.every(offset => offset <= 0)).toBe(true);
    });
});

/** One finger on the screen. Touch events go to the element where the finger went down, like on a phone. */
class Finger {
    private y: number;

    constructor(private readonly page: Page, private readonly target: Locator, private readonly start: { x: number; y: number }) {
        this.y = start.y;
    }

    async down() {
        await this.dispatch('touchstart', true);
    }

    async move(distance: number) {
        this.y += distance;
        await this.dispatch('touchmove', true);
    }

    async up() {
        await this.dispatch('touchend', false);
    }

    private async dispatch(type: string, onScreen: boolean) {
        const point = { identifier: 1, clientX: this.start.x, clientY: this.y };
        await this.target.dispatchEvent(type, {
            touches: onScreen ? [point] : [],
            targetTouches: onScreen ? [point] : [],
            changedTouches: [point],
        });
    }
}

/**
 * A quick swipe of 64ms, dispatched inside the page. The speed of the sheet comes from the time between the events:
 * each call through Playwright can take longer than a frame, and headless pages delay timers, so it waits in the page.
 * Several distances swipe several times, 100ms apart.
 */
async function flick(target: Locator, start: { x: number; y: number }, distances: number | number[]) {
    await target.evaluate((element, { start, distances }) => {
        // WebKit only creates touches with the legacy document.createTouch, like Playwright does
        const legacy = document as Document & {
            createTouch?: (view: Window, target: EventTarget, identifier: number, pageX: number, pageY: number, screenX: number, screenY: number) => Touch;
            createTouchList?: (...touches: Touch[]) => TouchList;
        };
        const createTouch = (y: number) => legacy.createTouch
            ? legacy.createTouch(window, element, 1, start.x, y, start.x, y)
            : new Touch({ identifier: 1, target: element, clientX: start.x, clientY: y });
        const list = (touches: Touch[]) => (legacy.createTouchList ? legacy.createTouchList(...touches) : touches) as Touch[];
        const dispatch = (type: string, y: number, onScreen: boolean) => {
            const point = createTouch(y);
            element.dispatchEvent(new TouchEvent(type, {
                bubbles: true,
                cancelable: true,
                touches: list(onScreen ? [point] : []),
                targetTouches: list(onScreen ? [point] : []),
                changedTouches: list([point]),
            }));
        };
        const wait = (ms: number) => {
            const until = performance.now() + ms;
            while (performance.now() < until) {
                // Events get the time they are created as timestamp
            }
        };
        for (const [index, distance] of distances.entries()) {
            if (index > 0) {
                // The touch events do not scroll natively: leave the content at its top, where a real swipe would
                element.scrollTop = 0;
                wait(100);
            }
            dispatch('touchstart', start.y, true);
            for (let step = 1; step <= 4; step++) {
                wait(16);
                dispatch('touchmove', start.y + distance * step / 4, true);
            }
            wait(16);
            dispatch('touchend', start.y + distance, false);
        }
    }, { start, distances: Array.isArray(distances) ? distances : [distances] });
}

/** The touch events of the tests do not scroll natively: this puts the content where a real swipe would leave it. */
async function scrollToTop(content: Locator) {
    await content.evaluate((element) => {
        element.scrollTop = 0;
    });
}

function bottomOf(box: { y: number; height: number }) {
    return Math.round(box.y + box.height);
}

async function innerHeight(page: Page) {
    return await page.evaluate(() => window.innerHeight);
}

async function nextFrame(page: Page) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
}

/** How far the sheet is pushed down, from its computed transform: the drag logic writes it, or the browser animates it. */
async function getOffset(page: Page) {
    const transform = await page.getByRole('dialog').evaluate(element => getComputedStyle(element).transform);
    if (transform === 'none') {
        return 0;
    }
    const match = /^matrix\(1, 0, 0, 1, 0, ([\d.e-]+)\)$/.exec(transform);
    return match ? Math.round(Number(match[1]) * 1000) / 1000 : null;
}

async function waitForOffset(page: Page, expected: number) {
    await expect.poll(() => getOffset(page)).toBe(expected);
}

type FrameSample = { top: number; offset: number | null; scrollbars: boolean };
type Recording = { frames: FrameSample[]; transitions: string[]; heights: string[]; transition: string };
type RecordingWindow = Window & { recording?: Recording; stopRecording?: () => Recording };

/**
 * Measures the sheet in every animation frame in the page, until stopRecording. Headless WebKit on CI only runs a few
 * frames per second, so it also records the size transitions of the navigation controller: those show that the
 * animation ran, however many frames were measured.
 */
async function recordFrames(page: Page) {
    await page.evaluate(() => {
        const frames: FrameSample[] = [];
        const transitions: string[] = [];
        // The heights NavigationController sets on itself: the old height, the new one, then none once it is done
        const heights: string[] = [];
        const controller = document.querySelector<HTMLElement>('[role=dialog] .navigation-controller')!;
        const transition = getComputedStyle(controller).transition;
        const observer = new MutationObserver(() => {
            if (heights.at(-1) !== controller.style.height) {
                heights.push(controller.style.height);
            }
        });
        observer.observe(controller, { attributes: true, attributeFilter: ['style'] });
        (window as RecordingWindow).recording = { frames, transitions, heights, transition };
        const onTransition = (event: TransitionEvent) => {
            if (event.target instanceof HTMLElement && event.target.classList.contains('navigation-controller')) {
                transitions.push(`${event.type}:${event.propertyName}`);
            }
        };
        document.addEventListener('transitionrun', onTransition, true);
        document.addEventListener('transitionend', onTransition, true);
        let request = 0;
        const sample = () => {
            const sheet = document.querySelector<HTMLElement>('[role=dialog]');
            const content = sheet?.querySelector<HTMLElement>('.content');
            if (sheet && content) {
                const transform = getComputedStyle(sheet).transform;
                const match = /^matrix\(1, 0, 0, 1, 0, ([\d.e-]+)\)$/.exec(transform);
                frames.push({
                    top: sheet.getBoundingClientRect().top,
                    offset: transform === 'none' ? 0 : match ? Number(match[1]) : null,
                    scrollbars: content.scrollHeight > content.clientHeight || content.scrollWidth > content.clientWidth,
                });
            }
            request = requestAnimationFrame(sample);
        };
        request = requestAnimationFrame(sample);
        (window as RecordingWindow).stopRecording = () => {
            cancelAnimationFrame(request);
            observer.disconnect();
            document.removeEventListener('transitionrun', onTransition, true);
            document.removeEventListener('transitionend', onTransition, true);
            return { frames, transitions, heights, transition };
        };
    });
}

async function prefersReducedMotion(page: Page) {
    return await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/** Height in px of the navigation controller in the sheet, without transforms. */
async function controllerHeight(page: Page) {
    return await page.evaluate(() => document.querySelector<HTMLElement>('[role=dialog] .navigation-controller')!.offsetHeight);
}

/**
 * Waits until the push or pop in the sheet is over: the navigation controller removed the classes of the animation and
 * no longer sets its own height. These are states of the app, not of the rendering: headless WebKit on CI sometimes
 * renders only about one frame per second, so a wait on frames or transition events is not reliable there.
 */
async function waitForNavigationAnimation(page: Page) {
    const state = () => page.evaluate(() => {
        const controller = document.querySelector<HTMLElement>('[role=dialog] .navigation-controller')!;
        return {
            classes: [...controller.children].map(element => element.className),
            height: controller.style.height,
        };
    });
    await expect.poll(state, { timeout: 15_000 }).toEqual({ classes: [''], height: '' });
}

/** Frames rendered during the animation that are needed to see the height transition run. */
const framesToSeeTransition = 6;

/**
 * The navigation controller animated its height from `from` to `to`: it fixed its old height, set the new one while its
 * height has a transition, and let go again at the end. Every measured frame has no scrollbars and no offset.
 * When the page rendered enough frames, the transition events must also be there.
 */
function expectHeightAnimation(recording: Recording, from: number, to: number, testInfo: TestInfo) {
    const { frames, transitions, heights, transition } = recording;
    // A height transition with a duration that is not zero
    expect(transition).toMatch(/(^|, )height (?!0s)[\d.]+m?s/);
    expect(heights).toEqual([`${from}px`, `${to}px`, '']);
    expect(frames.filter(frame => frame.scrollbars)).toEqual([]);
    expect(frames.every(frame => frame.offset === 0)).toBe(true);
    if (frames.length >= framesToSeeTransition) {
        expect(transitions).toEqual(expect.arrayContaining(['transitionrun:height', 'transitionend:height']));
    } else {
        testInfo.annotations.push({ type: 'slow rendering', description: `${frames.length} frames during the animation, too few to see the height transition` });
    }
}

async function stopRecording(page: Page) {
    return await page.evaluate(() => (window as RecordingWindow).stopRecording!());
}

/** The values only increase (1) or only decrease (-1), allowing for subpixel rounding. */
function expectMonotonic(values: number[], direction: 1 | -1) {
    for (let i = 1; i < values.length; i++) {
        expect((values[i] - values[i - 1]) * direction, `frame ${i} of ${values.map(value => value.toFixed(1)).join(', ')}`).toBeGreaterThanOrEqual(-0.5);
    }
}

type KeyboardWindow = Window & { openKeyboard(height: number, offsetTop: number): void };

/**
 * Runs in the page before its scripts. A headless browser has no virtual keyboard, so this replaces
 * window.visualViewport with one that shrinks like on iOS: the keyboard covers the bottom of the page, and the browser
 * can scroll the visible part down (offsetTop) to show the focused field.
 */
function installKeyboard() {
    const state = { keyboard: 0, offsetTop: 0 };
    const viewport = new EventTarget();
    Object.defineProperties(viewport, {
        offsetTop: { get: () => state.offsetTop },
        offsetLeft: { get: () => 0 },
        width: { get: () => window.innerWidth },
        height: { get: () => window.innerHeight - state.keyboard - state.offsetTop },
        scale: { get: () => 1 },
    });
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => viewport });
    (window as unknown as KeyboardWindow).openKeyboard = (height: number, offsetTop: number) => {
        state.keyboard = height;
        state.offsetTop = offsetTop;
        viewport.dispatchEvent(new Event('resize'));
        viewport.dispatchEvent(new Event('scroll'));
    };
}

async function openKeyboard(page: Page, height: number, offsetTop = 0) {
    await page.evaluate(([height, offsetTop]) => (window as unknown as KeyboardWindow).openKeyboard(height, offsetTop), [height, offsetTop] as const);
}
