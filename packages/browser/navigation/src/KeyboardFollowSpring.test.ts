import { describe, expect, test } from 'vitest';
import { KeyboardFollowSpring } from './KeyboardFollowSpring.js';

const step = 1000 / 120;

describe('KeyboardFollowSpring', () => {
    test('rests where the sheet rests until the keyboard moves it', () => {
        const spring = new KeyboardFollowSpring();
        expect(spring.at(1000)).toEqual({ position: 0, velocity: 0, done: true });
        expect(spring.pathFrom(1000, step)).toEqual([0]);
    });

    test('starts where the sheet was drawn and moves to its new resting place without overshooting', () => {
        const spring = new KeyboardFollowSpring();
        spring.shift(300, 1000);
        const path = spring.pathFrom(1000, step);

        expect(path[0]).toBe(300);
        expect(path.at(-1)).toBe(0);
        for (let i = 1; i < path.length; i++) {
            expect(path[i]).toBeLessThanOrEqual(path[i - 1]);
            expect(path[i]).toBeGreaterThanOrEqual(0);
        }
        // About as fast as the keyboard: most of the way in 200 ms, at rest within half a second
        expect(spring.at(1200).position).toBeLessThan(30);
        expect(path.length * step).toBeLessThan(500);
    });

    test('keeps the position and the speed when the keyboard changes halfway, and keeps moving the same way', () => {
        const spring = new KeyboardFollowSpring();
        spring.shift(150, 1000);
        const before = spring.at(1050);
        spring.shift(48, 1050);
        const after = spring.at(1050);

        expect(after.position).toBeCloseTo(before.position + 48, 6);
        expect(after.velocity).toBeCloseTo(before.velocity, 6);
        const path = spring.pathFrom(1050, step);
        for (let i = 1; i < path.length; i++) {
            expect(path[i]).toBeLessThanOrEqual(path[i - 1]);
            expect(path[i]).toBeGreaterThanOrEqual(0);
        }
    });

    test('never moves back while the keyboard grows in many small steps, like iOS reports it', () => {
        const spring = new KeyboardFollowSpring();
        // Where the top of the sheet is drawn on the screen; its resting place moves up 15px in each of 20 frames
        let restingTop = 500;
        const tops: number[] = [];
        for (let frame = 0; frame < 120; frame++) {
            const time = 1000 + frame * step;
            if (frame < 20) {
                restingTop -= 15;
                spring.shift(15, time);
            }
            tops.push(restingTop + spring.at(time).position);
        }

        expect(tops.at(-1)).toBe(200);
        for (let i = 1; i < tops.length; i++) {
            expect(tops[i]).toBeLessThanOrEqual(tops[i - 1]);
            expect(tops[i]).toBeGreaterThanOrEqual(200);
        }
    });

    test.each([
        ['less than it already moved', 100, 100],
        ['about as much as it still had to move', 120, 140],
        ['more than it already moved', 250, 150],
    ])('moves straight to the new resting place when the keyboard gets smaller halfway, %s', (_, smaller, after) => {
        const spring = new KeyboardFollowSpring();
        spring.shift(300, 1000);
        spring.shift(-smaller, 1000 + after);
        const start = spring.at(1000 + after).position;
        const path = spring.pathFrom(1000 + after, step);

        expect(path.at(-1)).toBe(0);
        for (let i = 1; i < path.length; i++) {
            // Never past the resting place, never away from it
            expect(Math.sign(path[i]) * Math.sign(start)).toBeGreaterThanOrEqual(0);
            expect(Math.abs(path[i])).toBeLessThanOrEqual(Math.abs(path[i - 1]));
        }
    });

    test('moves down to a lower resting place when the keyboard closes', () => {
        const spring = new KeyboardFollowSpring();
        spring.shift(-300, 1000);
        const path = spring.pathFrom(1000, step);

        expect(path[0]).toBe(-300);
        expect(path.at(-1)).toBe(0);
        for (let i = 1; i < path.length; i++) {
            expect(path[i]).toBeGreaterThanOrEqual(path[i - 1]);
            expect(path[i]).toBeLessThanOrEqual(0);
        }
    });
});
