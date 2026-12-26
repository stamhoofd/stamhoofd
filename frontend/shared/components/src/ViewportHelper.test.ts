import { afterEach, describe, expect, test, vi } from 'vitest';
import { ViewportHelper } from './ViewportHelper.ts';

const restore: (() => void)[] = [];

afterEach(() => {
    restore.splice(0).reverse().forEach(fn => fn());
    document.documentElement.style.removeProperty('--keyboard-height');
    document.documentElement.style.removeProperty('--keyboard-open');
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

test('pads the autofill bar of Chrome on Android above a keyboard that lies over the page', async () => {
    // Chrome on Android with overlaysContent: the keyboard does not resize anything and is only in boundingRect
    const keyboard = Object.assign(new EventTarget(), { boundingRect: new DOMRect(0, 0, 0, 0), overlaysContent: false });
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
    expect(keyboard.overlaysContent).toBe(true);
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
