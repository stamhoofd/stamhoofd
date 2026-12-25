import { describe, expect, test } from 'vitest';

import { layoutBottomSheets } from './BottomSheetStack.js';

const width = 400;
const inset = 20;
const sheet = (height: number, position = 0) => ({ width, height, position });

/** Where the top of the sheet is drawn, in px above the bottom of the screen: it is scaled around the bottom. */
function tops(sheets: ReturnType<typeof sheet>[]) {
    return layoutBottomSheets(sheets, inset).map((layout, index) => sheets[index].height * layout.scale - layout.y);
}

describe('layoutBottomSheets', () => {
    test('leaves a single sheet as it is', () => {
        expect(layoutBottomSheets([sheet(300)], inset)).toEqual([{ y: 0, scale: 1, shade: 0, shadow: 1, handle: 1, opacity: 1, backdrop: 1 }]);
    });

    test.each([
        ['lower', 200],
        ['higher', 600],
    ])('lets a covered sheet stick out above a %s sheet', (_, height) => {
        const [covered, top] = tops([sheet(400), sheet(height)]);
        expect(top).toBe(height);
        expect(covered).toBeCloseTo(height + 10);
        expect(layoutBottomSheets([sheet(400), sheet(height)], inset)[0]).toMatchObject({ scale: 0.9, shade: 0.5, handle: 0 });
    });

    test('shows at most two covered sheets', () => {
        const sheets = [sheet(500), sheet(300), sheet(400), sheet(200)];
        const layouts = layoutBottomSheets(sheets, inset);
        expect(tops(sheets).slice(1).map(Math.round)).toEqual([220, 210, 200]);
        expect(layouts.map(layout => layout.opacity)).toEqual([0, 1, 1, 1]);
    });

    test('has one backdrop, and the shadow of the lowest visible sheet', () => {
        const layouts = layoutBottomSheets([sheet(500), sheet(300), sheet(400), sheet(200)], inset);
        expect(layouts.map(layout => layout.backdrop)).toEqual([1, 0, 0, 0]);
        // The first one is not visible itself
        expect(layouts.map(layout => layout.shadow)).toEqual([1, 1, 0, 0]);
    });

    test('moves a covered sheet halfway back while the sheet on top of it is halfway closed', () => {
        const sheets = [sheet(400), sheet(200, 100)];
        expect(layoutBottomSheets(sheets, inset)[0]).toMatchObject({ scale: 0.95, shade: 0.25, handle: 0.5, backdrop: 1 });
        // Halfway between its own height and just above the other sheet at rest
        expect(tops(sheets)[0]).toBeCloseTo((400 + 205) / 2);
    });

    test('keeps the backdrop while the lowest sheet closes below another one', () => {
        expect(layoutBottomSheets([sheet(400, 400), sheet(200)], inset)[0].backdrop).toBe(1);
        expect(layoutBottomSheets([sheet(400, 100)], inset)[0].backdrop).toBe(0.75);
    });

    test('takes the covered sheets along when a sheet bounces past its top', () => {
        expect(tops([sheet(400), sheet(200, -12)])[0]).toBeCloseTo(222);
    });

    test('ignores a sheet that has no size yet', () => {
        expect(layoutBottomSheets([sheet(400), sheet(0, Number.POSITIVE_INFINITY)], inset)[0]).toMatchObject({ y: 0, scale: 1, shade: 0 });
    });
});
