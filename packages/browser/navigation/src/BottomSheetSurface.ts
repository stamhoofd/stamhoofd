import type { Component } from 'vue';

import type { BottomSheetViewport } from './BottomSheetViewport.js';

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
 * - prop `offset`: how far the sheet is pushed down in px (negative pulls it up), drawn with a transform only;
 * - prop `viewport`: the height of the screen, how far the browser scrolled the page up to show a focused field
 *   (`top`) and the part at the bottom the virtual keyboard covers (`bottom`). The sheet stays in place on the screen:
 *   it moves down by `top` and runs on below the keyboard. Its content gets the part the keyboard covers (`top + bottom`)
 *   as `--keyboard-height`, which views pad like a bottom safe area, so everything can scroll above the keyboard;
 * - event `close`: a tap next to the sheet;
 * - default slot: the content;
 * - exposed `surface`: the element that moves, measured when a touch starts;
 * - exposed `handle`: the drag handle. A mouse or pen drags the sheet by it.
 */
export type BottomSheetSurface = Component<{ offset: number; viewport: BottomSheetViewport; label?: string }>;

export type BottomSheetSurfaceInstance = {
    surface: HTMLElement | null;
    handle: HTMLElement | null;
};
