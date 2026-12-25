import type { Component } from 'vue';

import type { KeyboardViewport } from './KeyboardViewport.js';

/**
 * Key under which an app provides the component that draws a bottom sheet:
 * `app.provide('navigation_bottomSheetSurface', STBottomSheet)`.
 *
 * This package has no styles of its own for the sheet, and `@stamhoofd/ui` depends on this package, so the surface is
 * provided instead of imported. Without it, `modalDisplayStyle: 'bottom-sheet'` falls back to a sheet.
 */
export const bottomSheetSurfaceKey = 'navigation_bottomSheetSurface';

/**
 * What `BottomSheet.vue` needs from its surface:
 * - prop `viewport`: the height of the screen, how far the browser scrolled the page up to show a focused field
 *   (`top`) and the part at the bottom of the screen the virtual keyboard covers (`bottom`). The sheet stays in place on
 *   the screen: it moves down by `top` and runs on below the keyboard. Its content gets `bottom` as `--keyboard-height`,
 *   which views pad like a bottom safe area, so everything can scroll above the keyboard;
 * - event `close`: a tap next to the sheet;
 * - default slot: the content;
 * - exposed `surface`: the element that moves, measured when a touch starts;
 * - exposed `backdrop`: the element that fades out while the sheet moves down. Only the lowest of stacked sheets shows it;
 * - exposed `stack`: the element around `surface`, as high as the screen, that moves and scales it below another sheet;
 * - exposed `shade`: a layer over the whole sheet, that makes a covered sheet darker. Its opacity is 1 for the deepest visible sheet;
 * - exposed `shadow`: the large shadow around the sheet. Only the lowest visible of stacked sheets shows it;
 * - exposed `stackInset`: how much narrower each covered sheet is on both sides, in px. Large enough for the border radius:
 *   its sides should end on the straight part of the sheet on top of it, not in the curve of its corners;
 * - exposed `handle`: the drag handle. A mouse or pen drags the sheet by it.
 *
 * `BottomSheet.vue` moves the sheet itself, without rendering the surface again: it writes `transform` on `surface`
 * once per frame while a finger drags, and animates it with the Web Animations API, so the animations run off the main
 * thread. It also animates `translate` on `surface` when the height of the sheet changes (a push or pop, the keyboard).
 * `BottomSheetStack` does the same with the `opacity` of `backdrop`, `shade`, `shadow` and `handle`, and the `opacity`
 * and `transform` of `stack`. The surface must not bind these properties itself.
 */
export type BottomSheetSurface = Component<{ viewport: KeyboardViewport; label?: string }>;

export type BottomSheetSurfaceInstance = {
    surface: HTMLElement | null;
    backdrop: HTMLElement | null;
    handle: HTMLElement | null;
    stack?: HTMLElement | null;
    shade?: HTMLElement | null;
    shadow?: HTMLElement | null;
    stackInset?: number;
};
