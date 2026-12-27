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
 * The height of the keyboard that a native app reports (the Keyboard plugin of Capacitor). The keyboard lies over the
 * web view, which does not resize. Null in a browser, where nothing reports it. Bottom sheets listen to `change` on
 * `events`.
 */
export class NativeKeyboard {
    private static current: number | null = null;
    static readonly events = new EventTarget();

    static get height() {
        return this.current;
    }

    /** 0 means that the keyboard is closed: a native app sets it when it starts. */
    static setHeight(height: number | null) {
        const next = height === null ? null : clamp(height, 0, Infinity);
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
 * - with `navigator.virtualKeyboard.overlaysContent` (Chrome on Android, set by the apps) the keyboard lies over the
 *   page without resizing anything: only `keyboardHeight` tells how high it is. Chrome still shrinks the visual
 *   viewport by its autofill bar (passwords, cards, addresses), which lies above the keyboard, so both add up;
 * - a native app reports the keyboard itself (`nativeKeyboardHeight`). The web view may also shrink its visual
 *   viewport by the keyboard (Android since WebView 139), and can keep it that small after the keyboard closed. So 0
 *   always means closed. While the keyboard is open the larger of both counts: Android can report only the toolbar of
 *   the keyboard (48px) when it opens again after a switch between apps.
 *
 * Only pass `keyboardHeight` while the keyboard overlays the page: `getOverlaidKeyboardHeight()`.
 */
export function getKeyboardViewport(layoutHeight: number, visual: KeyboardVisualViewport | null, keyboardHeight = 0, nativeKeyboardHeight: number | null = null): KeyboardViewport {
    if (!(layoutHeight > 0) || !Number.isFinite(layoutHeight)) {
        return { height: 0, top: 0, bottom: 0 };
    }
    const top = visual ? clamp(visual.offsetTop, 0, layoutHeight) : 0;
    const visibleHeight = visual && Number.isFinite(visual.height) ? clamp(visual.height, 0, layoutHeight) : layoutHeight;
    const hiddenBelow = layoutHeight - visibleHeight;
    const keyboard = clamp(keyboardHeight, 0, layoutHeight);
    let bottom: number;
    if (nativeKeyboardHeight === 0) {
        bottom = 0;
    } else if (hiddenBelow < keyboard / 2) {
        // A bar above the keyboard, such as the autofill bar of Chrome on Android
        bottom = Math.min(hiddenBelow + keyboard, layoutHeight);
    } else {
        // The browser shrank the visual viewport by the keyboard too, like an Android WebView can
        bottom = Math.max(hiddenBelow, keyboard);
    }
    bottom = Math.max(bottom, clamp(nativeKeyboardHeight ?? 0, 0, layoutHeight));
    return { height: Math.round(layoutHeight), top: Math.round(top), bottom: Math.round(bottom) };
}

function clamp(value: number, min: number, max: number) {
    if (!Number.isFinite(value)) {
        return min;
    }
    return Math.min(max, Math.max(min, value));
}
