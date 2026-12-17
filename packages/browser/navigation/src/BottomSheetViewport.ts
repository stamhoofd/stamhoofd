/**
 * How much of the screen a bottom sheet has to stay out of, in pixels from the top and the bottom of the layout
 * viewport (the area `position: fixed` uses). The bottom is mostly the virtual keyboard.
 */
export type BottomSheetViewportInset = {
    top: number;
    bottom: number;
};

/** The part of `window.visualViewport` the sheet follows. */
export type BottomSheetVisualViewport = {
    offsetTop: number;
    height: number;
};

/**
 * The visible part of the screen:
 * - `visualViewport` shrinks when the keyboard opens (iOS Safari, Android without the VirtualKeyboard API), and iOS
 *   moves it down (`offsetTop`) to show the focused field;
 * - with `navigator.virtualKeyboard.overlaysContent` (Chrome on Android, set by the apps) the keyboard lies over the
 *   page without resizing anything: only `keyboardHeight` tells how high it is.
 */
export function getBottomSheetViewportInset(layoutHeight: number, visual: BottomSheetVisualViewport | null, keyboardHeight = 0): BottomSheetViewportInset {
    if (!(layoutHeight > 0)) {
        return { top: 0, bottom: 0 };
    }
    const top = visual ? clamp(visual.offsetTop, 0, layoutHeight) : 0;
    const visibleBottom = visual && Number.isFinite(visual.height) ? clamp(top + visual.height, top, layoutHeight) : layoutHeight;
    const bottom = Math.max(layoutHeight - visibleBottom, clamp(keyboardHeight, 0, layoutHeight - top));
    return { top: Math.round(top), bottom: Math.round(bottom) };
}

function clamp(value: number, min: number, max: number) {
    if (!Number.isFinite(value)) {
        return min;
    }
    return Math.min(max, Math.max(min, value));
}
