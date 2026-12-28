import { afterEach, describe, expect, test, vi } from 'vitest';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { ViewportHelper } from './ViewportHelper.ts';

const restore: (() => void)[] = [];

afterEach(() => {
    restore.splice(0).reverse().forEach(fn => fn());
    document.documentElement.style.removeProperty('--keyboard-height');
    document.documentElement.style.removeProperty('--keyboard-open');
    document.documentElement.style.removeProperty('--bottom-padding');
    ViewportHelper.visibleBottom = null;
});

function replace(target: object, key: string, value: unknown) {
    const original = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { configurable: true, get: () => value });
    restore.push(() => {
        if (original) {
            Object.defineProperty(target, key, original);
        } else {
            delete (target as Record<string, unknown>)[key];
        }
    });
}

function nextFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
}

test('knows that the browser supports dvh, also when it has no height yet', () => {
    const style = document.createElement('style');
    style.textContent = 'body > div { height: 0 !important; }';
    document.head.append(style);
    restore.push(() => style.remove());

    expect(ViewportHelper.checkDvh()).toBe(true);
});

test('pads the autofill bar of Chrome on Android above a keyboard that lies over the page', async () => {
    // A native app on Android, which sets overlaysContent: the keyboard does not resize anything and is only in boundingRect
    const keyboard = Object.assign(new EventTarget(), { boundingRect: new DOMRect(0, 0, 0, 0), overlaysContent: true });
    const viewport = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: window.innerHeight, width: window.innerWidth, scale: 1 });
    replace(navigator, 'virtualKeyboard', keyboard);
    replace(window, 'visualViewport', viewport);

    // A view that scrolls and pads the keyboard at the end, like .st-view > main
    const view = document.createElement('main');
    // Not inline: the scroll animation resets the inline overflow
    view.innerHTML = '<style>main { position: fixed; inset: 0; overflow-y: auto; padding-bottom: max(var(--st-safe-area-bottom, 0px), var(--keyboard-height, 0px)); }</style><div style="height: 2000px"></div><input><div style="height: 20px">Einde</div>';
    document.body.append(view);
    restore.push(() => view.remove());
    const last = view.lastElementChild!;

    ViewportHelper.setup(false);
    view.querySelector('input')!.focus();

    keyboard.boundingRect = new DOMRect(0, window.innerHeight - 300, window.innerWidth, 300);
    keyboard.dispatchEvent(new Event('geometrychange'));
    await nextFrame();
    await nextFrame();
    expect(document.documentElement.style.getPropertyValue('--keyboard-height')).toBe('300px');
    expect(document.documentElement.style.getPropertyValue('--keyboard-open')).toBe('1');

    // After the keyboard animation, Chrome shrinks the visual viewport by its autofill bar above the keyboard, without
    // moving it (offsetTop 0) and without changing innerHeight
    const autofillBar = 48;
    viewport.height = window.innerHeight - autofillBar;
    viewport.dispatchEvent(new Event('resize'));
    await nextFrame();
    await nextFrame();
    expect(document.documentElement.style.getPropertyValue('--keyboard-height')).toBe(`${300 + autofillBar}px`);

    // Again until it stays there: the field with the focus also scrolls above the keyboard, with an animation
    await vi.waitFor(() => {
        view.scrollTop = view.scrollHeight;
        expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - 300 - autofillBar);
    });

    keyboard.boundingRect = new DOMRect(0, 0, 0, 0);
    keyboard.dispatchEvent(new Event('geometrychange'));
    viewport.height = window.innerHeight;
    viewport.dispatchEvent(new Event('resize'));
    await nextFrame();
    await nextFrame();
    // Back to env(keyboard-inset-height) from body.scss
    expect(document.documentElement.style.getPropertyValue('--keyboard-height')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--keyboard-open')).toBe('0');
});

test('does not pad a smaller visual viewport without a keyboard, like a scrollbar on desktop', async () => {
    const keyboard = Object.assign(new EventTarget(), { boundingRect: new DOMRect(0, 0, 0, 0), overlaysContent: true });
    const viewport = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: window.innerHeight, width: window.innerWidth, scale: 1 });
    replace(navigator, 'virtualKeyboard', keyboard);
    replace(window, 'visualViewport', viewport);
    ViewportHelper.setup(false);

    viewport.height = window.innerHeight - 17;
    viewport.dispatchEvent(new Event('resize'));
    await nextFrame();
    await nextFrame();

    expect(document.documentElement.style.getPropertyValue('--keyboard-height')).toBe('');
});

test('scrolls an element above a toolbar that lies over the content', async () => {
    const view = document.createElement('main');
    // Not inline: the scroll animation resets the inline overflow
    view.innerHTML = '<style>main { position: fixed; top: 0; left: 0; width: 300px; height: 400px; overflow-y: auto; scroll-padding-bottom: 80px; }</style><div style="height: 380px"></div><input style="display: block; height: 20px"><div style="height: 1000px"></div>';
    document.body.append(view);
    restore.push(() => view.remove());
    const input = view.querySelector('input')!;

    await ViewportHelper.scrollIntoView(input, 'bottom');
    expect(input.getBoundingClientRect().bottom).toBeLessThanOrEqual(400 - 80);
});

describe('a browser that makes room for the keyboard itself', () => {
    afterEach(() => {
        AppManager.shared.platform = 'web';
    });

    async function openKeyboard(options: { pageHeight: number; innerHeight?: number; scrollY?: number; visualHeight: number }) {
        const viewport = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: window.innerHeight, width: window.innerWidth, scale: 1 });
        replace(window, 'visualViewport', viewport);
        const view = document.createElement('main');
        view.innerHTML = '<style>main { position: fixed; inset: 0; box-sizing: border-box; overflow-y: auto; padding-bottom: var(--keyboard-height, 0px); }</style><div style="height: calc(100vh - 100px)"></div><input><div style="height: 300px"></div>';
        document.body.append(view);
        restore.push(() => view.remove());
        ViewportHelper.setup(true);
        const input = view.querySelector('input')!;
        input.focus({ preventScroll: true });

        view.style.height = `${options.pageHeight}px`;
        replace(document.documentElement, 'clientHeight', options.pageHeight);
        replace(window, 'innerHeight', options.innerHeight ?? options.pageHeight);
        replace(window, 'scrollY', options.scrollY ?? 0);
        viewport.height = options.visualHeight;
        viewport.dispatchEvent(new Event('resize'));
        return input;
    }

    test.each(['ios', 'android'] as const)('scrolls to the field when the page gets shorter (interactive-widget=resizes-content, %s)', async (platform) => {
        AppManager.shared.platform = platform;
        const height = window.innerHeight - 300;
        const input = await openKeyboard({ pageHeight: height, visualHeight: height });

        await vi.waitFor(() => expect(input.getBoundingClientRect().bottom).toBeLessThanOrEqual(height));
        // The page already ends above the keyboard
        expect(parseFloat(document.documentElement.style.getPropertyValue('--keyboard-height')) || 0).toBe(0);
    });

    test('still scrolls to the field when the browser scrolls a bit itself (Chrome on Android)', async () => {
        AppManager.shared.platform = 'android';
        const height = window.innerHeight - 300;
        const input = await openKeyboard({ pageHeight: height, visualHeight: height });
        const main = input.closest('main')!;

        // Halfway our animation
        await vi.waitFor(() => expect(main.scrollTop).toBeGreaterThan(0));
        main.scrollTop = 5;
        await vi.waitFor(() => expect(input.getBoundingClientRect().bottom).toBeLessThanOrEqual(height));
    });

    test('leaves the view where it is when the user scrolls away from the field (Android)', async () => {
        AppManager.shared.platform = 'android';
        const height = window.innerHeight - 300;
        const input = await openKeyboard({ pageHeight: height, visualHeight: height });
        const main = input.closest('main')!;

        await vi.waitFor(() => expect(main.scrollTop).toBeGreaterThan(0));
        main.dispatchEvent(new Event('touchstart', { bubbles: true }));
        main.scrollTop = 5;
        await new Promise(resolve => setTimeout(resolve, 500));
        expect(main.scrollTop).toBe(5);
    });

    test('pads the keyboard and scrolls to the field when only the visual viewport gets shorter (iOS)', async () => {
        AppManager.shared.platform = 'ios';
        replace(navigator, 'virtualKeyboard', undefined);
        const height = window.innerHeight - 300;
        const input = await openKeyboard({ pageHeight: window.innerHeight, visualHeight: height });

        await vi.waitFor(() => expect(input.getBoundingClientRect().bottom).toBeLessThanOrEqual(height));
        expect(document.documentElement.style.getPropertyValue('--keyboard-height')).toBe('300.00px');
    });

    // Measured while the keyboard opens: Safari scrolls the window for a moment, and only calls visualViewport.resize then
    test.each([
        { version: '27.3 with interactive-widget', pageShrinks: true, innerShrinks: 300, scrollY: 298, expected: 0 },
        { version: '27.0, innerHeight not restored yet', pageShrinks: false, innerShrinks: 294, scrollY: 200, expected: 300 },
        { version: '17.5, scrolled', pageShrinks: false, innerShrinks: 300, scrollY: 300, expected: 300 },
        { version: '17.5, innerHeight restored before scrollY', pageShrinks: false, innerShrinks: 0, scrollY: 300, expected: 300 },
    ])('ignores that Safari scrolls the window while the keyboard opens (iOS $version)', async ({ pageShrinks, innerShrinks, scrollY, expected }) => {
        AppManager.shared.platform = 'ios';
        replace(navigator, 'virtualKeyboard', undefined);
        const full = window.innerHeight;
        await openKeyboard({ pageHeight: pageShrinks ? full - 300 : full, innerHeight: full - innerShrinks, scrollY, visualHeight: full - 300 });

        await nextFrame();
        await nextFrame();
        expect(parseFloat(document.documentElement.style.getPropertyValue('--keyboard-height'))).toBe(expected);
    });

    test('does not wait until Safari resizes the visual viewport to close the keyboard', async () => {
        vi.spyOn(AppManager.shared, 'getOS').mockReturnValue('iOS');
        restore.push(() => vi.restoreAllMocks());
        replace(navigator, 'virtualKeyboard', undefined);
        const getHeight = () => document.documentElement.style.getPropertyValue('--keyboard-height');
        const input = await openKeyboard({ pageHeight: window.innerHeight, visualHeight: window.innerHeight - 300 });
        await vi.waitFor(() => expect(getHeight()).toBe('300.00px'));

        // The next field: the keyboard stays open
        const next = document.createElement('input');
        input.after(next);
        next.focus();
        await nextFrame();
        await nextFrame();
        expect(getHeight()).toBe('300.00px');

        next.blur();
        await nextFrame();
        await nextFrame();
        expect(getHeight()).toBe('0px');
        expect(document.documentElement.style.getPropertyValue('--keyboard-open')).toBe('0');

        // A button that gets the focus while the keyboard closes, such as the one of a dialog, does not open it again
        const button = document.createElement('button');
        next.after(button);
        button.focus();
        await nextFrame();
        await nextFrame();
        expect(getHeight()).toBe('0px');

        // The keyboard did not get the time to close
        input.focus();
        await vi.waitFor(() => expect(getHeight()).toBe('300.00px'));

        // Straight from a field to a button
        button.focus();
        await vi.waitFor(() => expect(getHeight()).toBe('0px'));
    });

    test('has room to scroll as soon as the user touches a view that is scrolled to the end (iOS)', () => {
        vi.spyOn(AppManager.shared, 'getOS').mockReturnValue('iOS');
        restore.push(() => vi.restoreAllMocks());
        ViewportHelper.setup(true);
        const main = document.createElement('main');
        // The transition of STToolbar
        main.innerHTML = '<style>main { position: fixed; inset: 0; overflow-y: auto; transition: padding-bottom 0.2s; }</style><div style="height: 3000px"></div>';
        document.body.append(main);
        restore.push(() => main.remove());
        main.scrollTop = main.scrollHeight;
        const roomBelow = () => Math.round(main.scrollHeight - main.clientHeight - main.scrollTop);
        expect(roomBelow()).toBe(0);

        main.firstElementChild!.dispatchEvent(new Event('touchstart', { bubbles: true }));
        expect(roomBelow()).toBe(1);

        main.firstElementChild!.dispatchEvent(new Event('touchend', { bubbles: true }));
        expect(roomBelow()).toBe(0);
        expect(main.getAttribute('style') ?? '').not.toContain('transition');
    });

    test('puts a tapped field at the top of the page until it gets the focus on iOS, so Safari does not scroll the page to it', async () => {
        vi.spyOn(AppManager.shared, 'getOS').mockReturnValue('iOS');
        restore.push(() => vi.restoreAllMocks());
        ViewportHelper.setup(true);
        const input = document.createElement('input');
        input.style.cssText = 'position: fixed; top: 300px;';
        document.body.append(input);
        restore.push(() => input.remove());
        const getTop = () => Math.round(input.getBoundingClientRect().top);
        let topOnFocus: number | null = null;
        input.addEventListener('focus', () => {
            topOnFocus = getTop();
        });

        input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        expect(getTop()).toBe(0);
        input.focus();
        expect(topOnFocus).toBe(300);
        expect(getTop()).toBe(300);
        input.blur();

        // The tap did not give the field the focus
        input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        await vi.waitFor(() => expect(getTop()).toBe(300));
    });

    test('hides a field in the first frame after it gets the focus on iOS, so Safari does not scroll the page to it', async () => {
        vi.spyOn(AppManager.shared, 'getOS').mockReturnValue('iOS');
        restore.push(() => vi.restoreAllMocks());
        ViewportHelper.setup(true);
        const form = document.createElement('form');
        form.innerHTML = '<input><textarea></textarea><input type="checkbox">';
        document.body.append(form);
        restore.push(() => form.remove());

        for (const field of [form.querySelector('input')!, form.querySelector('textarea')!]) {
            field.focus();
            // This runs right before the first frame is drawn
            await nextFrame();
            expect(getComputedStyle(field).opacity).toBe('0');
            await nextFrame();
            expect(getComputedStyle(field).opacity).toBe('1');
        }

        const checkbox = form.querySelector<HTMLInputElement>('[type=checkbox]')!;
        checkbox.focus();
        expect(getComputedStyle(checkbox).opacity).toBe('1');
    });

    test.each([
        { os: 'android', native: false, expected: true },
        { os: 'android', native: true, expected: false },
        { os: 'iOS', native: false, expected: false },
    ] as const)('asks the browser to make room for the keyboard: $expected ($os, native: $native)', ({ os, native, expected }) => {
        const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!;
        // Other tests also call setup
        const before = meta.content.replace(',interactive-widget=resizes-content', '');
        meta.content = before;
        restore.push(() => {
            meta.content = before;
            vi.restoreAllMocks();
        });
        vi.spyOn(AppManager.shared, 'getOS').mockReturnValue(os);
        vi.spyOn(AppManager.shared, 'isNative', 'get').mockReturnValue(native);

        ViewportHelper.setup(false);
        expect(meta.content.includes('interactive-widget=resizes-content')).toBe(expected);
    });

    test.each([
        { os: 'windows', native: false, expected: true },
        { os: 'unknown', native: false, expected: true },
        { os: 'android', native: false, expected: false },
        // Capacitor decides there
        { os: 'android', native: true, expected: false },
    ] as const)('lets the keyboard lie over the page: $expected ($os, native: $native)', ({ os, native, expected }) => {
        const keyboard = Object.assign(new EventTarget(), { boundingRect: new DOMRect(0, 0, 0, 0), overlaysContent: false });
        replace(navigator, 'virtualKeyboard', keyboard);
        restore.push(() => vi.restoreAllMocks());
        vi.spyOn(AppManager.shared, 'getOS').mockReturnValue(os);
        vi.spyOn(AppManager.shared, 'isNative', 'get').mockReturnValue(native);

        ViewportHelper.setup(false);
        expect(keyboard.overlaysContent).toBe(expected);
    });

    test('does not scroll when the window gets smaller on a computer', async () => {
        const height = window.innerHeight - 300;
        const input = await openKeyboard({ pageHeight: height, visualHeight: height });

        await new Promise(resolve => setTimeout(resolve, 100));
        expect(input.closest('main')!.scrollTop).toBe(0);
    });
});

describe('a keyboard that opens over the page', () => {
    const keyboardHeight = 300;

    async function openKeyboard(field: HTMLElement, focus: () => void) {
        const keyboard = Object.assign(new EventTarget(), { boundingRect: new DOMRect(0, 0, 0, 0), overlaysContent: true });
        replace(navigator, 'virtualKeyboard', keyboard);
        const view = document.createElement('main');
        view.innerHTML = '<style>main { position: fixed; inset: 0; overflow-y: auto; padding-bottom: var(--keyboard-height, 0px); }</style><div style="height: calc(100vh - 100px)"></div><div style="height: 300px"></div>';
        view.lastElementChild!.before(field);
        document.body.append(view);
        restore.push(() => view.remove());
        ViewportHelper.setup(false);

        focus();
        keyboard.boundingRect = new DOMRect(0, window.innerHeight - keyboardHeight, window.innerWidth, keyboardHeight);

        // Chrome first makes the page as much higher as the keyboard, so the field looks visible for a moment
        const height = window.innerHeight;
        view.style.height = `${height + keyboardHeight}px`;
        replace(window, 'innerHeight', height + keyboardHeight);
        keyboard.dispatchEvent(new Event('geometrychange'));
        await nextFrame();
        view.style.height = '';
        replace(window, 'innerHeight', height);
        keyboard.dispatchEvent(new Event('geometrychange'));
    }

    async function expectAboveKeyboard(getRect: () => DOMRect) {
        await vi.waitFor(() => {
            expect(getRect().bottom).toBeLessThanOrEqual(window.innerHeight - keyboardHeight);
            expect(getRect().top).toBeGreaterThanOrEqual(0);
        });
    }

    test.each(['input', 'textarea'])('scrolls to the %s with the focus', async (tagName) => {
        const field = document.createElement(tagName);
        field.style.display = 'block';
        await openKeyboard(field, () => field.focus({ preventScroll: true }));
        await expectAboveKeyboard(() => field.getBoundingClientRect());
    });

    test('scrolls to the caret in a text that is longer than the screen', async () => {
        const editor = document.createElement('div');
        editor.contentEditable = 'true';
        const lines = Array.from({ length: 100 }, (_, index) => {
            const line = document.createElement('p');
            line.textContent = `Regel ${index}`;
            return line;
        });
        editor.append(...lines);
        const line = lines[60];
        await openKeyboard(editor, () => {
            editor.focus({ preventScroll: true });
            document.getSelection()!.setPosition(line.firstChild, 1);
        });
        await expectAboveKeyboard(() => line.getBoundingClientRect());
    });

    test('scrolls to the caret on an empty line in a paragraph that is longer than the screen', async () => {
        const editor = document.createElement('div');
        editor.contentEditable = 'true';
        const paragraph = document.createElement('p');
        const breaks = Array.from({ length: 100 }, () => document.createElement('br'));
        paragraph.append(...breaks);
        editor.append(paragraph);
        await openKeyboard(editor, () => {
            editor.focus({ preventScroll: true });
            document.getSelection()!.setPosition(paragraph, 60);
        });
        await expectAboveKeyboard(() => breaks[60].getBoundingClientRect());
    });
});

test('scrolls to the field when the keyboard of a native app opens after the user turned the phone', async () => {
    const view = document.createElement('main');
    view.innerHTML = '<style>main { position: fixed; inset: 0; overflow-y: auto; padding-bottom: var(--keyboard-height, 0px); }</style><div style="height: calc(100vh - 100px)"></div><input><div style="height: 300px"></div>';
    document.body.append(view);
    restore.push(() => view.remove());
    const input = view.querySelector('input')!;
    const height = window.innerHeight;

    // In landscape
    replace(window, 'innerHeight', height / 3);
    ViewportHelper.setKeyboardHeight(100);
    ViewportHelper.setKeyboardHeight(0);
    // In portrait
    replace(window, 'innerHeight', height);
    input.focus({ preventScroll: true });
    ViewportHelper.setKeyboardHeight(300);

    await vi.waitFor(() => expect(input.getBoundingClientRect().bottom).toBeLessThanOrEqual(height - 300));
});
