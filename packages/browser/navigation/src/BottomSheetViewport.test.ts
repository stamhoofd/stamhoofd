import { describe, expect, test } from 'vitest';
import { getBottomSheetViewport } from './BottomSheetViewport.js';

const layoutHeight = 844;

describe('getBottomSheetViewport', () => {
    test('uses the whole screen without a keyboard', () => {
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: 0, height: layoutHeight })).toEqual({ height: 844, top: 0, bottom: 0 });
    });

    test('stays above a keyboard that shrinks the visual viewport', () => {
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: 0, height: 508 })).toEqual({ height: 844, top: 0, bottom: 336 });
    });

    test('follows the visual viewport when iOS scrolls it down to show the focused field', () => {
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: 120, height: 508 })).toEqual({ height: 844, top: 120, bottom: 216 });
    });

    test('stays above a keyboard that overlays the page without resizing it (VirtualKeyboard API)', () => {
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: 0, height: layoutHeight }, 300)).toEqual({ height: 844, top: 0, bottom: 300 });
    });

    test('adds the autofill bar of Chrome on Android, which shrinks the visual viewport, above a keyboard that overlays the page', () => {
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: 0, height: 796 }, 300)).toEqual({ height: 844, top: 0, bottom: 348 });
    });

    test('does not count the keyboard twice when the visual viewport also leaves it out', () => {
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: 0, height: 544 }, 300)).toEqual({ height: 844, top: 0, bottom: 300 });
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: 0, height: 548 }, 300)).toEqual({ height: 844, top: 0, bottom: 300 });
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: 0, height: 496 }, 300)).toEqual({ height: 844, top: 0, bottom: 348 });
    });

    test('uses the whole screen without visualViewport', () => {
        expect(getBottomSheetViewport(layoutHeight, null)).toEqual({ height: 844, top: 0, bottom: 0 });
    });

    test('ignores values outside the screen and rounds to whole pixels', () => {
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: -20, height: 900 })).toEqual({ height: 844, top: 0, bottom: 0 });
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: 0.4, height: 507.7 })).toEqual({ height: 844, top: 0, bottom: 336 });
        expect(getBottomSheetViewport(layoutHeight, { offsetTop: Number.NaN, height: Number.NaN }, Number.NaN)).toEqual({ height: 844, top: 0, bottom: 0 });
        expect(getBottomSheetViewport(0, { offsetTop: 0, height: 0 })).toEqual({ height: 0, top: 0, bottom: 0 });
    });
});
