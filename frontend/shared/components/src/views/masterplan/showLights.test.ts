import { SeatingMasterplanElement, SeatingMasterplanElementType } from '@stamhoofd/structures';
import { expect, test } from 'vitest';

import { getBeamPath, getBeams } from './showLights.ts';

const createLights = (properties: Partial<SeatingMasterplanElement> = {}) => SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.ShowLights, width: 500, height: 300, ...properties });

test('wider show lights have more beams', () => {
    const counts = [6, 100, 300, 500, 1000].map(width => getBeams(createLights({ width }), 0).length);
    expect(counts).toEqual([1, 1, 3, 5, 12]);
    expect(getBeams(createLights({ width: 100_000 }), 0)).toHaveLength(24);
});

test('scaling the whole plan does not change the number of beams', () => {
    const { width, height, lineWidth } = createLights();
    for (const factor of [0.1, 0.7, 1.9, 12]) {
        const scaled = createLights({ width: width * factor, height: height * factor, lineWidth: lineWidth * factor });
        expect(getBeams(scaled, 0)).toHaveLength(getBeams(createLights(), 0).length);
    }
});

test.each([[60, 300], [500, 300], [1500, 80]])('the beams of show lights of %i by %i reach the bottom and stay inside the box', (width, height) => {
    const element = createLights({ width, height });
    const [, radius, bottom] = getBeamPath(element).match(/L-([\d.]+) ([\d.]+)H/)!.map(Number);
    expect(bottom).toBe(height);

    let furthest = 0;
    for (let seconds = 0; seconds < 60; seconds += 0.05) {
        for (const { x, slope } of getBeams(element, seconds)) {
            furthest = Math.max(furthest, Math.abs(x), Math.abs(x + slope * height) + radius);
        }
    }
    expect(furthest).toBeLessThanOrEqual(width / 2 + 0.001);
    expect(furthest).toBeGreaterThan(width / 2 * 0.98);
});
