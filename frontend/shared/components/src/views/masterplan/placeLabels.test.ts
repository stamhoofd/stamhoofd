import { SeatingMasterplanElement } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';

import type { PlacedLabel } from './placeLabels.ts';
import { overlaps, placeLabels, placeZoneNames, separateBoxes } from './placeLabels.ts';

const view = { left: 0, top: 0, right: 400, bottom: 400 };

function createLabel(x: number, y: number, priority = 0, zoomedIn = false): PlacedLabel {
    const place = { x: 0, y: 0 };
    return { label: { x, y, element: SeatingMasterplanElement.create({}), text: 'Bar', priority, landmark: false, zoomedIn, below: 0 }, width: 60, height: 20, offset: place, wanted: place, candidate: 0, visible: false, opacity: 0 };
}

const place = (labels: PlacedLabel[], zoomedIn = false) => placeLabels(labels, p => p, view, [], [], zoomedIn);
const getRect = ({ label, wanted, width, height }: PlacedLabel) => ({ left: label.x + wanted.x - width / 2, right: label.x + wanted.x + width / 2, top: label.y + wanted.y - height / 2, bottom: label.y + wanted.y + height / 2 });

describe('placeLabels', () => {
    test('the most important label keeps its place, and the other one moves away', () => {
        const [less, more] = [createLabel(200, 200), createLabel(200, 200, 1)];
        place([less, more]);
        expect(more.wanted).toEqual({ x: 0, y: 0 });
        expect(less.visible).toBe(true);
        expect(overlaps(getRect(less), getRect(more))).toBe(false);
    });

    test('a label without a free place inside the view is hidden', () => {
        const outside = createLabel(800, 200);
        place([outside]);
        expect(outside.visible).toBe(false);
    });

    test('the name of an icon stays next to its icon, and is hidden without room for it', () => {
        const createIconName = (x: number) => {
            const name = createLabel(x, 200);
            name.label.below = 10;
            return name;
        };
        const seats = (radius: number) => [{ from: { x: 60, y: 200 }, to: { x: 340, y: 200 }, radius }];
        const icon = { left: 190, right: 210, top: 190, bottom: 210 };

        // Below the icon there is another label, so it moves to one of its sides
        const [name, other] = [createIconName(200), createLabel(200, 224, 1)];
        placeLabels([name, other], p => p, view, [], [icon], false);
        const rect = getRect(name);
        expect(name.visible).toBe(true);
        expect(Math.max(icon.left - rect.right, rect.left - icon.right, icon.top - rect.bottom, rect.top - icon.bottom)).toBeLessThan(12);

        const hidden = createIconName(200);
        placeLabels([hidden], p => p, view, seats(60), [], false);
        expect(hidden.visible).toBe(false);

        // At the edge of the view it moves sideways
        const edge = createIconName(12);
        place([edge]);
        expect(edge.visible).toBe(true);
        expect(getRect(edge).left).toBeGreaterThanOrEqual(0);
    });

    test('some labels are only visible while zoomed in', () => {
        const label = createLabel(200, 200, 0, true);
        place([label]);
        expect(label.visible).toBe(false);
        place([label], true);
        expect(label.visible).toBe(true);
    });
});

test('names of zones that overlap move away from each other, inside the view', () => {
    const boxes = [{ x: 10, y: 100, width: 80, height: 30 }, { x: 20, y: 105, width: 80, height: 30 }];
    separateBoxes(boxes, { width: 400, height: 400 });
    expect(Math.abs(boxes[0].y - boxes[1].y) >= 30 || Math.abs(boxes[0].x - boxes[1].x) >= 80).toBe(true);
    expect(boxes.every(b => b.x - b.width / 2 >= 0 && b.y - b.height / 2 >= 0)).toBe(true);
});

describe('names of zones', () => {
    const createSeats = (x: number, y: number) => Array.from({ length: 50 }, (_, i) => ({ x: x + (i % 10) * 10, y: y + Math.floor(i / 10) * 15 }));
    const getNameRect = (p: { x: number; y: number }) => ({ left: p.x - 40, right: p.x + 40, top: p.y - 13, bottom: p.y + 13 });

    test('stand next to the seats, closest to their own zone', () => {
        const zones = [createSeats(100, 100), createSeats(100, 230)];
        const places = placeZoneNames(zones.map(seats => ({ width: 80, height: 26, seats })), 4, [], [], view);
        expect(places.map(p => p.covered)).toEqual([0, 0]);
        const getNearest = (rect: ReturnType<typeof getNameRect>, seats: { x: number; y: number }[]) => Math.min(...seats.map(p => Math.hypot(Math.max(rect.left - p.x, 0, p.x - rect.right), Math.max(rect.top - p.y, 0, p.y - rect.bottom))));
        for (const [index, place] of places.entries()) {
            const rect = getNameRect(place);
            expect(getNearest(rect, zones[index])).toBeLessThan(getNearest(rect, zones[1 - index]));
            expect(getNearest(rect, zones[index])).toBeGreaterThan(4);
        }
        expect(overlaps(getNameRect(places[0]), getNameRect(places[1]))).toBe(false);
    });

    test('a name covers a few of its own seats before it stands next to another zone', () => {
        const zones = [[100, 115, 130].map(y => ({ x: 100, y })), createSeats(100, 230)];
        // Only free over two seats of the first zone, or right above the second one
        const taken = [{ left: 0, right: 90, top: 0, bottom: 400 }, { left: 178, right: 400, top: 0, bottom: 400 }, { left: 0, right: 400, top: 0, bottom: 82 }, { left: 0, right: 400, top: 125, bottom: 190 }, { left: 0, right: 400, top: 222, bottom: 400 }];
        const [place] = placeZoneNames(zones.map(seats => ({ width: 80, height: 26, seats })), 4, taken, [], view);
        expect(place.covered).toBe(2);
        expect(place.y).toBeLessThan(125);
    });

    test('a name goes next to a wall instead of over it, but not far away from its zone', () => {
        const seats = createSeats(100, 100);
        const getPlace = (walls: { x: number; y: number }[][], taken: ReturnType<typeof getNameRect>[] = []) => getNameRect(placeZoneNames([{ width: 80, height: 26, seats }], 4, taken, walls, view)[0]);
        const without = getPlace([]);
        const middle = (without.top + without.bottom) / 2;
        const wall = [{ x: 0, y: middle }, { x: 400, y: middle }];
        const next = getPlace([wall]);
        expect(next.top > middle || next.bottom < middle).toBe(true);

        // Only free at the other side of the view
        const place = getPlace([], [{ left: 0, right: 400, top: 0, bottom: 90 }, { left: 0, right: 400, top: 170, bottom: 340 }, { left: 0, right: 90, top: 0, bottom: 400 }, { left: 200, right: 400, top: 0, bottom: 400 }]);
        expect(place.top).toBeLessThan(170);
    });

    test('the name of a table stands in the middle of it, unless it would hide most of its seats', () => {
        const createTable = (count: number, radius: number) => Array.from({ length: count }, (_, i) => ({ x: 200 + radius * Math.cos((i + 0.5) / count * 2 * Math.PI), y: 200 + radius * Math.sin((i + 0.5) / count * 2 * Math.PI) }));
        const getPlace = (seats: { x: number; y: number }[]) => placeZoneNames([{ width: 80, height: 26, seats, hasTable: true }], 6, [], [], view)[0];
        const large = getPlace(createTable(12, 45));
        expect(large.x).toBeCloseTo(200);
        expect(large.y).toBeCloseTo(200);
        expect(getPlace(createTable(8, 25)).covered).toBe(0);
    });

    test('without a free place, a name covers as few seats as possible', () => {
        const seats = Array.from({ length: 400 }, (_, i) => ({ x: (i % 20) * 20 + 10, y: Math.floor(i / 20) * 20 + 10 }));
        const [place] = placeZoneNames([{ width: 80, height: 26, seats }], 8, [], [], view);
        expect(place.covered).toBeGreaterThan(0);
        expect(place.covered).toBeLessThan(25);
    });
});
