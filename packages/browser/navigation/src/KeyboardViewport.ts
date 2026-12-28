/**
 * The screen, in pixels: the height of the layout viewport (the area `position: fixed` uses), how far iOS scrolled the
 * visible part of the page down (`top`), and the part at the bottom of the screen the keyboard covers (`bottom`). Bottom
 * sheets and the app-wide `--keyboard-height` (ViewportHelper in @stamhoofd/components) both use it.
 *
 * `bottom` does not depend on `top`: it is the one value a bottom sheet pads, however the keyboard is reported.
 */
export type KeyboardViewport = {
    height: number;
    top: number;
    bottom: number;
};

/** The part of `window.visualViewport` that tells what is visible. */
export type KeyboardVisualViewport = {
    offsetTop: number;
    height: number;
};

export type VirtualKeyboard = EventTarget & { boundingRect: DOMRectReadOnly; overlaysContent: boolean };

/** `navigator.virtualKeyboard` (Chromium), or null. */
export function getVirtualKeyboard(): VirtualKeyboard | null {
    return (navigator as Navigator & { virtualKeyboard?: VirtualKeyboard }).virtualKeyboard ?? null;
}

/** The height of the keyboard while it lies over the page, otherwise 0: then it shrinks the visual viewport instead. */
export function getOverlaidKeyboardHeight(): number {
    const keyboard = getVirtualKeyboard();
    return keyboard?.overlaysContent ? keyboard.boundingRect.height : 0;
}

/**
 * The height of the keyboard that a native app reports. The keyboard lies over the web view, which does not resize.
 * `listenToNativeKeyboard` in @stamhoofd/components finds it. Bottom sheets listen to `change` on `events`.
 */
export class NativeKeyboard {
    private static current = 0;
    static readonly events = new EventTarget();

    static get height() {
        return this.current;
    }

    static setHeight(height: number) {
        const next = Number.isFinite(height) && height > 0 ? height : 0;
        if (next === this.current) {
            return;
        }
        this.current = next;
        this.events.dispatchEvent(new Event('change'));
    }
}

/**
 * The visible part of the screen:
 * - `visualViewport` shrinks when the keyboard opens (iOS Safari, Android without the VirtualKeyboard API), and iOS
 *   moves it down (`offsetTop`) to show the focused field. The keyboard covers what the visual viewport leaves out of
 *   the screen, wherever iOS moved it;
 * - with `navigator.virtualKeyboard.overlaysContent` (the native app on Android, Chromium on other tablets) the keyboard lies
 *   over the page without resizing anything: only `keyboardHeight` tells how high it is. Chrome still shrinks the visual
 *   viewport by its autofill bar (passwords, cards, addresses), which lies above the keyboard, so both add up;
 * - a native app reports the keyboard itself (`nativeKeyboardHeight`). The web view may also shrink its visual
 *   viewport by the keyboard, so the larger of both counts.
 *
 * Only pass `keyboardHeight` while the keyboard overlays the page: `getOverlaidKeyboardHeight()`.
 */
export function getKeyboardViewport(layoutHeight: number, visual: KeyboardVisualViewport | null, keyboardHeight = 0, nativeKeyboardHeight = 0): KeyboardViewport {
    if (!(layoutHeight > 0) || !Number.isFinite(layoutHeight)) {
        return { height: 0, top: 0, bottom: 0 };
    }
    const top = visual ? clamp(visual.offsetTop, 0, layoutHeight) : 0;
    const visibleHeight = visual && Number.isFinite(visual.height) ? clamp(visual.height, 0, layoutHeight) : layoutHeight;
    const hiddenBelow = layoutHeight - visibleHeight;
    const keyboard = clamp(keyboardHeight, 0, layoutHeight);
    let bottom: number;
    if (hiddenBelow < keyboard / 2) {
        // A bar above the keyboard, such as the autofill bar of Chrome on Android
        bottom = Math.min(hiddenBelow + keyboard, layoutHeight);
    } else {
        // The browser shrank the visual viewport by the keyboard too, like an Android WebView can
        bottom = Math.max(hiddenBelow, keyboard);
    }
    bottom = Math.max(bottom, clamp(nativeKeyboardHeight, 0, layoutHeight));
    return { height: Math.round(layoutHeight), top: Math.round(top), bottom: Math.round(bottom) };
}

function clamp(value: number, min: number, max: number) {
    if (!Number.isFinite(value)) {
        return min;
    }
    return Math.min(max, Math.max(min, value));
}

/** A field the user types text in. A date, a file or a slider opens something else. */
export function isTextField(element: EventTarget | null): element is HTMLElement {
    return element instanceof HTMLElement && element.matches('textarea, input:not([type="checkbox"], [type="radio"], [type="file"], [type="range"], [type="color"], [type="button"], [type="submit"])');
}

/**
 * Whether the virtual keyboard can be open while this element has the focus. A button, a menu or the page itself can also
 * have the focus, but then the keyboard is closed or closing. What has the focus inside an iframe is unknown.
 */
export function opensKeyboard(element: EventTarget | null): boolean {
    return isTextField(element) || (element instanceof HTMLElement && (element.isContentEditable || element.tagName === 'IFRAME'));
}
