import { expect, test } from 'vitest';
import { changeCropRatio, getCropZoom, getLargestCrop, isSameCrop, moveCrop, resizeCrop, zoomCrop } from './imageCrop.ts';

const image = { width: 1200, height: 800 };

test('the largest crop is in the middle, and the whole image without a ratio', () => {
    expect(getLargestCrop(image, 1)).toEqual({ x: 200, y: 0, width: 800, height: 800 });
    expect(getLargestCrop({ width: 800, height: 1200 }, 2)).toEqual({ x: 0, y: 400, width: 800, height: 400 });
    expect(getLargestCrop(image, null)).toEqual({ x: 0, y: 0, ...image });
});

test('moving stops at the edges of the image', () => {
    const crop = { x: 100, y: 100, width: 400, height: 400 };

    expect(moveCrop(crop, 50, -20, image)).toEqual({ ...crop, x: 150, y: 80 });
    expect(moveCrop(crop, 5000, 5000, image)).toEqual({ ...crop, x: 800, y: 400 });
    expect(moveCrop(crop, -5000, -5000, image)).toEqual({ ...crop, x: 0, y: 0 });
});

test('zooming keeps the ratio and the part under the pointer', () => {
    const crop = { x: 200, y: 0, width: 800, height: 800 };

    // The pixel at a quarter of the crop: 400, 200
    const zoomed = zoomCrop(crop, 2, image, 4, { x: 0.25, y: 0.25 });

    expect(zoomed).toEqual({ x: 300, y: 100, width: 400, height: 400 });
    expect(getCropZoom(zoomed, image)).toBe(2);
});

test('two fingers move the image while they pinch', () => {
    const crop = { x: 400, y: 200, width: 400, height: 400 };

    expect(zoomCrop(crop, 1, image, 4, { x: 0.5, y: 0.5 }, { x: 0.25, y: 0.5 })).toEqual({ ...crop, x: 500 });
});

test('zooming stops at the maximum and at the largest crop', () => {
    const crop = getLargestCrop(image, 1);

    expect(zoomCrop(crop, 100, image, 4, { x: 0.5, y: 0.5 })).toEqual({ x: 500, y: 300, width: 200, height: 200 });
    expect(zoomCrop({ x: 0, y: 0, width: 200, height: 200 }, 0.001, image, 4, { x: 0.5, y: 0.5 })).toMatchObject({ width: 800, height: 800 });
});

test('an edge only moves itself', () => {
    const crop = { x: 100, y: 100, width: 600, height: 400 };

    expect(resizeCrop(crop, { x: 1, y: 0 }, 50, 50, image, 4)).toEqual({ ...crop, width: 650 });
    expect(resizeCrop(crop, { x: 0, y: -1 }, 50, 20, image, 4)).toEqual({ ...crop, y: 120, height: 380 });
});

test('a corner keeps the ratio, and the opposite corner stays where it is', () => {
    const crop = { x: 100, y: 100, width: 600, height: 400 };

    expect(resizeCrop(crop, { x: 1, y: 1 }, 150, 100, image, 4)).toEqual({ x: 100, y: 100, width: 750, height: 500 });
    expect(resizeCrop(crop, { x: -1, y: -1 }, 150, 100, image, 4)).toEqual({ x: 250, y: 200, width: 450, height: 300 });
    // Only in one direction: still smaller in both
    const shrunk = resizeCrop(crop, { x: 1, y: 1 }, -100, 0, image, 4);
    expect(shrunk.width).toBeLessThan(600);
    expect(shrunk.width / shrunk.height).toBeCloseTo(1.5, 5);
});

test('an edge can keep the ratio: the other direction changes on both sides, as long as there is room', () => {
    const crop = { x: 100, y: 100, width: 600, height: 400 };

    expect(resizeCrop(crop, { x: 1, y: 0 }, 150, 999, image, 4, true)).toEqual({ x: 100, y: 50, width: 750, height: 500 });
    // Against the top of the image
    expect(resizeCrop({ ...crop, y: 0 }, { x: 1, y: 0 }, 150, 0, image, 4, true)).toEqual({ x: 100, y: 0, width: 750, height: 500 });
});

test('a handle stops at the edge of the image and at the smallest crop', () => {
    const crop = { x: 100, y: 100, width: 600, height: 400 };

    expect(resizeCrop(crop, { x: 1, y: 0 }, 5000, 0, image, 4)).toEqual({ ...crop, width: 1100 });
    // The height is limited to 700
    expect(resizeCrop(crop, { x: 1, y: 1 }, 5000, 5000, image, 4)).toEqual({ x: 100, y: 100, width: 1050, height: 700 });
    // 800 / 4, and the opposite edges stay where they are
    expect(resizeCrop(crop, { x: 0, y: -1 }, 0, 5000, image, 4)).toEqual({ ...crop, y: 300, height: 200 });
    expect(resizeCrop(crop, { x: -1, y: -1 }, 5000, 5000, image, 4)).toEqual({ x: 400, y: 300, width: 300, height: 200 });
});

test('a corner can make a wide crop as small as zooming in can', () => {
    const square = { width: 1000, height: 1000 };
    const wide = getLargestCrop(square, 4);

    expect(resizeCrop(wide, { x: 1, y: 1 }, -5000, -5000, square, 4)).toEqual({ x: 0, y: 375, width: 250, height: 62.5 });
});

test('another ratio keeps the zoom and the middle, and does not depend on the ratios before it', () => {
    const whole = { x: 0, y: 0, ...image };
    const square = changeCropRatio(whole, 1, image);

    expect(square).toEqual(getLargestCrop(image, 1));
    expect(changeCropRatio(square, 1.5, image)).toEqual(whole);
    // Zoomed in twice, around 900, 200
    expect(changeCropRatio({ x: 600, y: 0, width: 600, height: 400 }, 1, image)).toEqual({ x: 700, y: 0, width: 400, height: 400 });
});

test('less than a pixel is the same crop', () => {
    const crop = { x: 100, y: 100, width: 600, height: 400 };

    expect(isSameCrop(crop, { ...crop, x: 100.4 })).toBe(true);
    expect(isSameCrop(crop, { ...crop, width: 601 })).toBe(false);
});
