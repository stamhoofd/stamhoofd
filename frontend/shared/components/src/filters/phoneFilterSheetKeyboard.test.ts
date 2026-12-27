import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { NativeKeyboard } from '@stamhoofd/browser-navigation/KeyboardViewport.js';
import { expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { reactive } from 'vue';
import { openInBottomSheet } from '../../tests/helpers/openInBottomSheet';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { createPhoneFilterSheet } from './phoneFilterSheet';
import { StringFilterBuilder } from './StringUIFilter';

const screenHeight = 844;
const root = new GroupUIFilterBuilder({
    icon: 'category',
    builders: [
        new StringFilterBuilder({ key: 'city', name: 'Gemeente', icon: 'location' }),
        new StringFilterBuilder({ key: 'email', name: 'E-mailadres', icon: 'email' }),
    ],
});

/** Stands in for window.visualViewport, which a headless browser does not move or resize for a keyboard. */
function fakeVisualViewport() {
    const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const viewport = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: screenHeight, width: 390, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => viewport });
    onTestFinished(() => {
        if (original) {
            Object.defineProperty(window, 'visualViewport', original);
        } else {
            delete (window as { visualViewport?: unknown }).visualViewport;
        }
    });
    return {
        scroll(offsetTop: number) {
            viewport.offsetTop = offsetTop;
            viewport.dispatchEvent(new Event('scroll'));
        },
        resize(height: number) {
            viewport.height = height;
            viewport.dispatchEvent(new Event('resize'));
        },
    };
}

/** Where the top of the sheet is drawn on the screen in each frame, after the sheet handled that frame. */
function recordSheetTops() {
    const tops: number[] = [];
    let running = true;
    const sample = () => {
        setTimeout(() => {
            const surface = document.querySelector('[role=dialog]');
            if (running && surface) {
                tops.push(surface.getBoundingClientRect().top - (window.visualViewport?.offsetTop ?? 0));
            }
        });
        if (running) {
            requestAnimationFrame(sample);
        }
    };
    requestAnimationFrame(sample);
    return () => {
        running = false;
        return tops;
    };
}

async function frames(count: number) {
    for (let i = 0; i < count; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
    }
    await new Promise(resolve => setTimeout(resolve));
}

test('the filter sheet only moves up when the keyboard of the native app opens and the web view scrolls to the search field', async () => {
    const viewport = fakeVisualViewport();
    onTestFinished(() => {
        NativeKeyboard.setHeight(null);
        document.documentElement.style.removeProperty('--keyboard-height');
    });
    await openInBottomSheet(() => createPhoneFilterSheet(reactive<object>(root.create()) as GroupUIFilter));
    const search = page.getByRole('combobox', { name: 'Filter op…' });
    await expect.element(search, { timeout: 10_000 }).toBeVisible();
    const surface = page.getByRole('dialog').element();
    // Opened: the sheet stands still
    await expect.poll(async () => {
        const top = surface.getBoundingClientRect().top;
        await frames(2);
        return top < screenHeight && top === surface.getBoundingClientRect().top;
    }, { timeout: 5_000 }).toBe(true);
    const restTop = surface.getBoundingClientRect().top;
    expect(restTop).toBeGreaterThan(400);
    const stop = recordSheetTops();
    await frames(2);

    // Like keyboardWillShow in the native app (main.ts)
    document.documentElement.style.setProperty('--keyboard-height', '300px');
    NativeKeyboard.setHeight(300);
    await frames(3);
    // The web view scrolls the page up to show the search field, and only later leaves the keyboard out
    viewport.scroll(100);
    await frames(3);
    viewport.resize(screenHeight - 300);
    await frames(45);

    const tops = stop();
    const trace = tops.map(top => top.toFixed(1)).join(', ');
    expect(tops.at(-1), trace).toBeCloseTo(restTop - 300, 0);
    for (let i = 1; i < tops.length; i++) {
        expect(tops[i], `frame ${i} of ${trace}`).toBeLessThanOrEqual(tops[i - 1] + 0.5);
    }
});
