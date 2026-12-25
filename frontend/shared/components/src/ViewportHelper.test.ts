import { afterEach, expect, test } from 'vitest';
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
    view.style.cssText = 'position: fixed; inset: 0; overflow-y: auto; padding-bottom: max(var(--st-safe-area-bottom, 0px), var(--keyboard-height, 0px));';
    view.innerHTML = '<div style="height: 2000px"></div><input><div style="height: 20px">Einde</div>';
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

    view.scrollTop = view.scrollHeight;
    expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - 300 - autofillBar);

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
