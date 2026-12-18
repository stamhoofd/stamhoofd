// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { WorkerData } from '../helpers/index.js';

/**
 * The bottom sheet of @stamhoofd/browser-navigation with the surface of @stamhoofd/ui, on a phone in WebKit and
 * Chromium (projects phone-webkit and phone-chromium). No view uses it yet, so the tests open it on a test page of the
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

        const finger = new Finger(page, sheet, { x: box.x + box.width / 2, y: box.y + 10 });
        await finger.down();
        for (let step = 0; step < 4; step++) {
            await finger.move(30);
        }
        await finger.up();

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

    test('scrolls the content to its top first, then moves the sheet in the same movement', async ({ page }) => {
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

        // 250px down: the first 150px scroll the content to its top, the sheet follows the rest of the way
        expect(await content.evaluate(element => element.scrollTop)).toBe(0);
        const offset = await getOffset(page);
        expect(offset).toBeGreaterThan(50);
        expect(offset).toBeLessThanOrEqual(100);

        await page.waitForTimeout(150);
        await finger.up();
        await waitForOffset(page, 0);
        expect(await content.evaluate(element => element.scrollTop)).toBe(0);
    });

    test('closes with the back button of the browser', async ({ page }) => {
        await page.goBack();

        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Open de bottom sheet' })).toBeVisible();
    });

    test('shrinks above the virtual keyboard and keeps the focused field visible', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const field = sheet.getByRole('textbox', { name: 'Andere groep' });
        await field.focus();
        const height = await innerHeight(page);
        const visibleBottom = height - 300;
        // Without the sheet following the keyboard, the keyboard would cover the field
        expect(bottomOf((await field.boundingBox())!)).toBeGreaterThan(visibleBottom);

        await openKeyboard(page, 300);

        await expect.poll(async () => bottomOf((await sheet.boundingBox())!)).toBe(visibleBottom);
        await expect.poll(async () => bottomOf((await field.boundingBox())!)).toBeLessThanOrEqual(visibleBottom);
        expect((await field.boundingBox())!.y).toBeGreaterThan(0);
        await expect(field).toBeFocused();
        expect(await getOffset(page)).toBe(0);

        // Typing does not move anything
        const content = sheet.getByRole('main');
        const before = { sheet: await sheet.boundingBox(), scrollTop: await content.evaluate(element => element.scrollTop) };
        await field.pressSequentially('Kampteam');
        await expect(field).toHaveValue('Kampteam');
        expect({ sheet: await sheet.boundingBox(), scrollTop: await content.evaluate(element => element.scrollTop) }).toEqual(before);

        // Closing the keyboard gives the sheet the whole height again, without an animation
        await openKeyboard(page, 0);
        await expect.poll(async () => bottomOf((await sheet.boundingBox())!)).toBe(height);
        expect(await getOffset(page)).toBe(0);
    });

    test('follows the visible part of the page when iOS scrolls it to show the field', async ({ page }) => {
        const sheet = page.getByRole('dialog');
        const field = sheet.getByRole('textbox', { name: 'Andere groep' });
        await field.focus();
        const height = await innerHeight(page);

        await openKeyboard(page, 300, 100);

        const visibleBottom = height - 300;
        await expect.poll(async () => bottomOf((await sheet.boundingBox())!)).toBe(visibleBottom);
        expect((await sheet.boundingBox())!.y).toBeGreaterThanOrEqual(100 + 40);
        await expect.poll(async () => bottomOf((await field.boundingBox())!)).toBeLessThanOrEqual(visibleBottom);
        expect((await field.boundingBox())!.y).toBeGreaterThanOrEqual(100);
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

function bottomOf(box: { y: number; height: number }) {
    return Math.round(box.y + box.height);
}

async function innerHeight(page: Page) {
    return await page.evaluate(() => window.innerHeight);
}

async function nextFrame(page: Page) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
}

/** How far the sheet is pushed down, from the transform the drag logic writes. */
async function getOffset(page: Page) {
    const transform = await page.getByRole('dialog').evaluate(element => (element as HTMLElement).style.transform);
    const match = /translate3d\(0px, ([\d.e-]+)px, 0px\)/.exec(transform);
    return match ? Number(match[1]) : null;
}

async function waitForOffset(page: Page, expected: number) {
    await expect.poll(() => getOffset(page)).toBe(expected);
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
