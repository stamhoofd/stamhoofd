import { describe, expect, test } from 'vitest';
import { getBottomSheetViewportInset } from './BottomSheetViewport.js';

const layoutHeight = 844;

describe('getBottomSheetViewportInset', () => {
    test('uses the whole screen without a keyboard', () => {
        expect(getBottomSheetViewportInset(layoutHeight, { offsetTop: 0, height: layoutHeight })).toEqual({ top: 0, bottom: 0 });
    });

    test('stays above a keyboard that shrinks the visual viewport', () => {
        expect(getBottomSheetViewportInset(layoutHeight, { offsetTop: 0, height: 508 })).toEqual({ top: 0, bottom: 336 });
    });

    test('follows the visual viewport when iOS scrolls it down to show the focused field', () => {
        expect(getBottomSheetViewportInset(layoutHeight, { offsetTop: 120, height: 508 })).toEqual({ top: 120, bottom: 216 });
    });

    test('stays above a keyboard that overlays the page without resizing it (VirtualKeyboard API)', () => {
        expect(getBottomSheetViewportInset(layoutHeight, { offsetTop: 0, height: layoutHeight }, 300)).toEqual({ top: 0, bottom: 300 });
    });

    test('does not count the keyboard twice when both report it', () => {
        expect(getBottomSheetViewportInset(layoutHeight, { offsetTop: 0, height: 544 }, 300)).toEqual({ top: 0, bottom: 300 });
    });

    test('uses the whole screen without visualViewport', () => {
        expect(getBottomSheetViewportInset(layoutHeight, null)).toEqual({ top: 0, bottom: 0 });
    });

    test('ignores values outside the screen and rounds to whole pixels', () => {
        expect(getBottomSheetViewportInset(layoutHeight, { offsetTop: -20, height: 900 })).toEqual({ top: 0, bottom: 0 });
        expect(getBottomSheetViewportInset(layoutHeight, { offsetTop: 0.4, height: 507.7 })).toEqual({ top: 0, bottom: 336 });
        expect(getBottomSheetViewportInset(layoutHeight, { offsetTop: Number.NaN, height: Number.NaN }, Number.NaN)).toEqual({ top: 0, bottom: 0 });
        expect(getBottomSheetViewportInset(0, { offsetTop: 0, height: 0 })).toEqual({ top: 0, bottom: 0 });
    });
});
