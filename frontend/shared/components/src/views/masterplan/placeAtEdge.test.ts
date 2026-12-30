import { expect, test } from 'vitest';

import { placeAtEdge } from './placeAtEdge.ts';

const size = { width: 400, height: 800 };

test('something outside of the view is pointed to from the edge at its side', () => {
    const right = placeAtEdge({ x: 2000, y: 400 }, size, [])!;
    expect(right.x).toBeGreaterThan(370);
    expect(right.y).toBeCloseTo(400);
    expect(placeAtEdge({ x: 200, y: -500 }, size, [])!.y).toBeLessThan(30);
});

test('it moves along the edge when something is already there, and disappears without room', () => {
    const letter = { left: 370, right: 390, top: 390, bottom: 410 };
    const moved = placeAtEdge({ x: 2000, y: 400 }, size, [letter])!;
    expect(moved.x).toBeGreaterThan(370);
    expect(Math.abs(moved.y - 400)).toBeGreaterThan(20);
    expect(Math.abs(moved.y - 400)).toBeLessThan(40);
    expect(placeAtEdge({ x: 2000, y: 400 }, size, [{ left: 0, right: 400, top: 0, bottom: 800 }])).toBeNull();
});
