import type { Component } from 'vue';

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
 * - event `close`: a tap next to the sheet;
 * - default slot: the content;
 * - exposed `surface`: the element that moves, measured when a touch starts.
 */
export type BottomSheetSurface = Component<{ offset: number; label?: string }>;

export type BottomSheetSurfaceInstance = {
    surface: HTMLElement | null;
};
