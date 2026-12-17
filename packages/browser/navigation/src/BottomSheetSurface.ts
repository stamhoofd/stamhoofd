import type { Component } from 'vue';

import type { BottomSheetViewportInset } from './BottomSheetViewport.js';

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
 * - prop `viewportInset`: the parts of the screen at the top and bottom the sheet stays out of, such as the virtual
 *   keyboard. The sheet and its content shrink to fit;
 * - event `close`: a tap next to the sheet;
 * - default slot: the content;
 * - exposed `surface`: the element that moves, measured when a touch starts.
 */
export type BottomSheetSurface = Component<{ offset: number; viewportInset: BottomSheetViewportInset; label?: string }>;

export type BottomSheetSurfaceInstance = {
    surface: HTMLElement | null;
};
