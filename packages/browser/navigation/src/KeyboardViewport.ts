/**
 * The screen, in pixels: the height of the layout viewport (the area `position: fixed` uses), and how much of it at the
 * top and the bottom is not visible. The bottom is mostly the virtual keyboard. Bottom sheets and the app-wide
 * `--keyboard-height` (ViewportHelper in @stamhoofd/components) both use it.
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
 * The visible part of the screen:
 * - `visualViewport` shrinks when the keyboard opens (iOS Safari, Android without the VirtualKeyboard API), and iOS
 *   moves it down (`offsetTop`) to show the focused field;
 * - with `navigator.virtualKeyboard.overlaysContent` (Chrome on Android, set by the apps) the keyboard lies over the
 *   page without resizing anything: only `keyboardHeight` tells how high it is. Chrome still shrinks the visual
 *   viewport by its autofill bar (passwords, cards, addresses), which lies above the keyboard, so both add up.
 *
 * Only pass `keyboardHeight` while the keyboard overlays the page: `getOverlaidKeyboardHeight()`.
 */
export function getKeyboardViewport(layoutHeight: number, visual: KeyboardVisualViewport | null, keyboardHeight = 0): KeyboardViewport {
    if (!(layoutHeight > 0) || !Number.isFinite(layoutHeight)) {
        return { height: 0, top: 0, bottom: 0 };
    }
    const top = visual ? clamp(visual.offsetTop, 0, layoutHeight) : 0;
    const visibleBottom = visual && Number.isFinite(visual.height) ? clamp(top + visual.height, top, layoutHeight) : layoutHeight;
    const hiddenBelow = layoutHeight - visibleBottom;
    const keyboard = clamp(keyboardHeight, 0, layoutHeight - top);
    let bottom: number;
    if (hiddenBelow < keyboard / 2) {
        // A bar above the keyboard, such as the autofill bar of Chrome on Android
        bottom = Math.min(hiddenBelow + keyboard, layoutHeight - top);
    } else {
        // The browser shrank the visual viewport by the keyboard too, like an Android WebView can
        bottom = Math.max(hiddenBelow, keyboard);
    }
    return { height: Math.round(layoutHeight), top: Math.round(top), bottom: Math.round(bottom) };
}

function clamp(value: number, min: number, max: number) {
    if (!Number.isFinite(value)) {
        return min;
    }
    return Math.min(max, Math.max(min, value));
}
