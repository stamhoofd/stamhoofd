import { expect, test } from 'vitest';

import { bezierMotion, endOfMotion, positionAt } from './sheetMotion.js';

test('interpolates between the samples, and stays at the first and last position outside them', () => {
    const motion = { startTime: 100, step: 10, positions: [0, 20, 30] };

    expect([0, 100, 105, 110, 115, 120, 500].map(time => positionAt(motion, time))).toEqual([0, 0, 10, 20, 25, 30, 30]);
    expect(endOfMotion(motion)).toBe(120);
});

test('stays in place with a single position', () => {
    const motion = { startTime: 100, step: 10, positions: [0] };

    expect(positionAt(motion, 300)).toBe(0);
    expect(endOfMotion(motion)).toBe(100);
});

test('follows the curve of a CSS animation', () => {
    const motion = bezierMotion({ from: 0, to: 100, startTime: 1000, duration: 250, curve: [0.4, 0, 0.2, 1] });

    expect(positionAt(motion, 1000)).toBe(0);
    expect(positionAt(motion, 1125)).toBeCloseTo(77.6, 0);
    expect(positionAt(motion, 1250)).toBe(100);
    expect(endOfMotion(motion)).toBeCloseTo(1250);
});

test('is a straight line without a curve', () => {
    const motion = bezierMotion({ from: 60, to: 20, startTime: 0, duration: 200, curve: [0, 0, 1, 1] });

    expect([50, 100, 150].map(time => Math.round(positionAt(motion, time)))).toEqual([50, 40, 30]);
});
