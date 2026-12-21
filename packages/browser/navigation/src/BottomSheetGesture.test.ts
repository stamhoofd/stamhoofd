import { describe, expect, test } from 'vitest';
import type { BottomSheetGestureOptions, BottomSheetTouchStart } from './BottomSheetGesture.js';
import { BottomSheetGesture, defaultBottomSheetGestureOptions } from './BottomSheetGesture.js';

const { slop } = defaultBottomSheetGestureOptions;

const sheet = { x: 100, y: 300, time: 0, scrollTop: 0, maxScrollTop: 0, sheetHeight: 400 };

/** Moves the finger in steps of at most 6px (below the slop), one every 16ms, and returns the action of each step. */
function drag(gesture: BottomSheetGesture, from: { y: number; time: number }, distance: number, stepTime = 16) {
    const actions: string[] = [];
    const steps = Math.ceil(Math.abs(distance) / 6);
    let y = from.y;
    let time = from.time;
    for (let i = 1; i <= steps; i++) {
        y = from.y + distance * i / steps;
        time += stepTime;
        actions.push(gesture.move({ x: 100, y, time }));
    }
    return { y, time, actions };
}

function begin(options: Partial<BottomSheetGestureOptions> = {}, touch: Partial<BottomSheetTouchStart> = {}) {
    const gesture = new BottomSheetGesture(options);
    gesture.start({ ...sheet, ...touch });
    return gesture;
}

/** Runs the release animation at 60 frames per second and returns every visual position. */
function animate(gesture: BottomSheetGesture, from: number) {
    const positions: number[] = [];
    let time = from;
    while (gesture.frame(time += 16)) {
        positions.push(gesture.offset - gesture.stretch);
        if (positions.length > 1000) {
            throw new Error('Animation does not stop');
        }
    }
    positions.push(gesture.offset - gesture.stretch);
    return { positions, time };
}

describe('BottomSheetGesture', () => {
    test('a short tap does not drag', () => {
        const gesture = begin();
        expect(gesture.move({ x: 103, y: 304, time: 30 })).toBe('wait');
        expect(gesture.offset).toBe(0);

        expect(gesture.end({ x: 103, y: 304, time: 60 })).toEqual({ decision: 'settle', dragged: false, velocity: expect.any(Number) });
        expect(gesture.isAnimating).toBe(false);
        expect(gesture.frame(76)).toBe(false);
    });

    test('scrolls the content before the sheet moves', () => {
        const gesture = begin({}, { scrollTop: 200, maxScrollTop: 600 });
        const { actions, y, time } = drag(gesture, sheet, 150);

        expect(actions[0]).toBe('wait');
        expect(new Set(actions.slice(1))).toEqual(new Set(['scroll']));
        expect(gesture.scrollTop).toBeCloseTo(200 - (150 - slop));
        expect(gesture.offset).toBe(0);

        expect(gesture.end({ x: 100, y, time: time + 16 })).toMatchObject({ decision: 'settle', dragged: false });
        expect(gesture.isAnimating).toBe(false);
    });

    test('moves the sheet with resistance in the same movement once the content reaches the top', () => {
        const gesture = begin({}, { scrollTop: 30, maxScrollTop: 600 });
        const { actions } = drag(gesture, sheet, 80);

        expect(actions.slice(1, 3)).toEqual(['scroll', 'scroll']);
        expect(actions.at(-1)).toBe('drag');
        expect(gesture.scrollTop).toBe(0);
        expect(gesture.offset).toBeGreaterThan(0);
        expect(gesture.offset).toBeLessThan((80 - slop - 30) * 0.6);
    });

    test('resists more the further the sheet is pulled after a scroll hand-off', () => {
        const gesture = begin({}, { scrollTop: 30, maxScrollTop: 600 });
        let from = drag(gesture, sheet, 30 + slop);
        expect(gesture.offset).toBe(0);
        const offsets: number[] = [];
        for (let i = 0; i < 40; i++) {
            from = drag(gesture, from, 20);
            offsets.push(gesture.offset);
        }
        const steps = offsets.map((offset, i) => offset - (offsets[i - 1] ?? 0));
        expect(steps.every(step => step > 0 && step < 20 * 0.6)).toBe(true);
        expect(steps.every((step, i) => i === 0 || step <= steps[i - 1])).toBe(true);
        // 800px of finger travel stays well inside the sheet
        expect(offsets.at(-1)).toBeLessThan(sheet.sheetHeight * 0.6);
    });

    test('moves the sheet directly when the touch starts with the content at its top', () => {
        const gesture = begin({}, { maxScrollTop: 600 });
        drag(gesture, sheet, 80);
        expect(gesture.offset).toBeCloseTo(80 - slop);
    });

    test('resists after the touch scrolled the content down first and then pulls down', () => {
        const gesture = begin({}, { maxScrollTop: 600 });
        const up = drag(gesture, sheet, -50);
        expect(gesture.scrollTop).toBeCloseTo(50 - slop);
        drag(gesture, up, 150);
        expect(gesture.scrollTop).toBe(0);
        expect(gesture.offset).toBeGreaterThan(0);
        expect(gesture.offset).toBeLessThan((150 - 50 + slop) * 0.6);
    });

    test('keeps the resistance without a jump when the finger moves back into the content and down again', () => {
        const gesture = begin({}, { scrollTop: 30, maxScrollTop: 600 });
        const down = drag(gesture, sheet, 130);
        const offset = gesture.offset;
        const up = drag(gesture, down, -150);
        expect(gesture.offset).toBe(0);
        expect(gesture.scrollTop).toBeCloseTo(150 - (130 - slop - 30));
        drag(gesture, up, 150);
        expect(gesture.scrollTop).toBe(0);
        expect(gesture.offset).toBeCloseTo(offset);
    });

    test('keeps the gesture after dragging the sheet back up into the content', () => {
        const gesture = begin({}, { maxScrollTop: 600 });
        const down = drag(gesture, sheet, 60);
        const up = drag(gesture, down, -100);

        expect(up.actions.every(action => action === 'drag')).toBe(true);
        expect(gesture.offset).toBe(0);
        expect(gesture.scrollTop).toBeCloseTo(100 - (60 - slop));
        expect(gesture.end({ x: 100, y: up.y, time: up.time + 200 })).toMatchObject({ decision: 'settle', dragged: true });
        expect(gesture.isAnimating).toBe(false);
    });

    test('closes when pulled past the distance threshold', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, 120, 50);
        expect(gesture.offset).toBeCloseTo(120 - slop);
        expect(gesture.progress).toBeCloseTo((120 - slop) / 400);

        const release = gesture.end({ x: 100, y, time: time + 16 });
        expect(release.decision).toBe('close');
        expect(release.velocity).toBeLessThan(defaultBottomSheetGestureOptions.closeVelocity);

        const { positions } = animate(gesture, time + 16);
        expect(positions.at(-1)).toBe(400);
        expect(positions.every((position, i) => i === 0 || position >= positions[i - 1])).toBe(true);
        expect(gesture.progress).toBe(1);
    });

    test('springs back below the distance threshold', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, 80, 50);
        expect(gesture.end({ x: 100, y, time: time + 16 })).toMatchObject({ decision: 'settle', dragged: true });

        const { positions } = animate(gesture, time + 16);
        expect(positions.at(-1)).toBe(0);
        expect(gesture.isAnimating).toBe(false);
    });

    test('uses a custom distance threshold', () => {
        const gesture = begin({ closeDistance: 0.5 });
        const { y, time } = drag(gesture, sheet, 150, 50);
        expect(gesture.end({ x: 100, y, time: time + 16 }).decision).toBe('settle');
    });

    test('closes on a fast downward flick below the distance threshold', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, 50, 8);
        const release = gesture.end({ x: 100, y, time: time + 8 });

        expect(gesture.offset).toBeCloseTo(50 - slop);
        expect(release.velocity).toBeGreaterThan(defaultBottomSheetGestureOptions.closeVelocity);
        expect(release.decision).toBe('close');
    });

    test('settles on a fast upward flick past the distance threshold', () => {
        const gesture = begin();
        const down = drag(gesture, sheet, 200, 50);
        const up = drag(gesture, down, -60, 8);
        expect(gesture.offset).toBeCloseTo(200 - slop - 60);
        expect(gesture.end({ x: 100, y: up.y, time: up.time + 8 }).decision).toBe('settle');
    });

    test('settles when the finger moves back up past the distance threshold', () => {
        const gesture = begin();
        const down = drag(gesture, sheet, 200, 50);
        const up = drag(gesture, down, -40, 50);
        expect(gesture.offset).toBeGreaterThan(defaultBottomSheetGestureOptions.closeDistance * sheet.sheetHeight);

        const release = gesture.end({ x: 100, y: up.y, time: up.time + 16 });
        expect(release.velocity).toBeLessThan(0);
        expect(release.velocity).toBeGreaterThan(-defaultBottomSheetGestureOptions.closeVelocity);
        expect(release.decision).toBe('settle');
        expect(animate(gesture, up.time + 16).positions.at(-1)).toBe(0);
    });

    test('settles after a quick pull down that turns back up at the end', () => {
        const gesture = begin();
        // Fast down, then one move back up: over the whole velocity window the finger still moved down quickly
        const moves = [330, 360, 390, 420, 450, 440];
        let time = 0;
        for (const y of moves) {
            time += 16;
            gesture.move({ x: 100, y, time });
        }
        const release = gesture.end({ x: 100, y: 440, time: time + 4 });
        expect(release.velocity).toBeGreaterThan(defaultBottomSheetGestureOptions.closeVelocity);
        expect(release.decision).toBe('settle');
    });

    test('closes on a flick with a single move past the slop', () => {
        const gesture = begin();
        gesture.move({ x: 100, y: 360, time: 30 });
        const release = gesture.end({ x: 100, y: 360, time: 34 });
        expect(release.velocity).toBeGreaterThan(defaultBottomSheetGestureOptions.closeVelocity);
        expect(release.decision).toBe('close');
    });

    test('does not close on the speed of scrolling back to the top', () => {
        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const { y, time } = drag(gesture, sheet, 100, 8);
        expect(gesture.scrollTop).toBe(0);
        expect(gesture.offset).toBeGreaterThan(0);

        const release = gesture.end({ x: 100, y, time: time + 8 });
        expect(release.velocity).toBeGreaterThan(defaultBottomSheetGestureOptions.closeVelocity);
        expect(release).toMatchObject({ decision: 'settle', dragged: true });
    });

    test('settles after scrolling to the top and a slow pull that closes when it starts at the top', () => {
        const fromTop = begin({}, { maxScrollTop: 600 });
        const pull = drag(fromTop, sheet, 160, 50);
        expect(fromTop.end({ x: 100, y: pull.y, time: pull.time + 16 }).decision).toBe('close');

        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const { y, time } = drag(gesture, sheet, 60 + 160, 50);
        expect(gesture.offset).toBeLessThan(defaultBottomSheetGestureOptions.closeDistance * sheet.sheetHeight);
        expect(gesture.end({ x: 100, y, time: time + 16 })).toMatchObject({ decision: 'settle', dragged: true });
        expect(animate(gesture, time + 16).positions.at(-1)).toBe(0);
    });

    test('settles after scrolling to the top and a fast, long pull', () => {
        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const { y, time } = drag(gesture, sheet, 60 + 200, 8);
        const release = gesture.end({ x: 100, y, time: time + 8 });
        expect(release.velocity).toBeGreaterThan(defaultBottomSheetGestureOptions.closeVelocity);
        expect(release).toMatchObject({ decision: 'settle', dragged: true });
    });

    test('never closes after scrolling to the top, also on a very long pull', () => {
        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const { y, time } = drag(gesture, sheet, 60 + 1200, 50);
        expect(gesture.offset).toBeGreaterThan(defaultBottomSheetGestureOptions.closeDistance * sheet.sheetHeight);
        expect(gesture.offset).toBeLessThan(sheet.sheetHeight);
        expect(gesture.end({ x: 100, y, time: time + 16 })).toMatchObject({ decision: 'settle', dragged: true });
        expect(animate(gesture, time + 16).positions.at(-1)).toBe(0);
    });

    test('a new touch after a pause moves the sheet directly and closes on a flick', () => {
        const { scrollLock } = defaultBottomSheetGestureOptions;
        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const first = drag(gesture, sheet, 60 + 100, 8);
        expect(gesture.end({ x: 100, y: first.y, time: first.time + 8 }).decision).toBe('settle');
        const rest = animate(gesture, first.time + 8);
        const start = Math.max(rest.time, first.time + 8 + scrollLock);

        gesture.start({ ...sheet, maxScrollTop: 600, time: start });
        const second = drag(gesture, { y: sheet.y, time: start }, 50, 8);
        expect(gesture.offset).toBeCloseTo(50 - slop);
        expect(gesture.end({ x: 100, y: second.y, time: second.time + 8 }).decision).toBe('close');
    });

    test('a quick swipe right after scrolling the content to its top only bounces', () => {
        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const scroll = drag(gesture, sheet, 60 + slop, 8);
        expect(gesture.scrollTop).toBe(0);
        expect(gesture.end({ x: 100, y: scroll.y, time: scroll.time + 8 })).toMatchObject({ decision: 'settle', dragged: false });

        // Within the scroll lock, the next swipe from the top still counts as scrolling
        const start = scroll.time + 200;
        gesture.start({ ...sheet, maxScrollTop: 600, time: start });
        const swipe = drag(gesture, { y: sheet.y, time: start }, 120, 8);
        expect(gesture.offset).toBeGreaterThan(0);
        expect(gesture.offset).toBeLessThan((120 - slop) * 0.6);
        expect(gesture.end({ x: 100, y: swipe.y, time: swipe.time + 8 }).decision).toBe('settle');
    });

    test('catching the sheet while it springs back from a bounce keeps bouncing, without a jump', () => {
        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const first = drag(gesture, sheet, 60 + 200, 8);
        gesture.end({ x: 100, y: first.y, time: first.time + 8 });
        gesture.frame(first.time + 60);
        const caught = gesture.offset;
        expect(caught).toBeGreaterThan(10);

        gesture.start({ ...sheet, maxScrollTop: 600, time: first.time + 60 });
        expect(gesture.offset).toBeCloseTo(caught);
        const swipe = drag(gesture, { y: sheet.y, time: first.time + 60 }, 100, 8);
        expect(gesture.offset).toBeGreaterThan(caught);
        expect(gesture.offset).toBeLessThan(caught + (100 - slop) * 0.6);
        expect(gesture.end({ x: 100, y: swipe.y, time: swipe.time + 8 }).decision).toBe('settle');
    });

    test('does not close after a stretch at the end that then scrolls the content to its top', () => {
        const gesture = begin({}, { scrollTop: 600, maxScrollTop: 600 });
        const up = drag(gesture, sheet, -20);
        expect(gesture.stretch).toBeGreaterThan(0);
        const down = drag(gesture, up, 20 + 600 + sheet.sheetHeight * 0.4, 30);
        expect(gesture.scrollTop).toBe(0);
        expect(gesture.offset).toBeLessThan(sheet.sheetHeight * 0.4 * 0.6);
        expect(gesture.end({ x: 100, y: down.y, time: down.time + 16 })).toMatchObject({ decision: 'settle', dragged: true });
    });

    test('does not close after catching a direct spring back and scrolling the content to its top', () => {
        const gesture = begin({}, { maxScrollTop: 600 });
        const first = drag(gesture, sheet, 90, 50);
        gesture.end({ x: 100, y: first.y, time: first.time + 200 });
        gesture.frame(first.time + 250);
        expect(gesture.offset).toBeGreaterThan(0);

        // Catch it, scroll the content down, then swipe all the way back and further
        gesture.start({ ...sheet, maxScrollTop: 600, time: first.time + 260 });
        const up = drag(gesture, { y: sheet.y, time: first.time + 260 }, -200);
        expect(gesture.scrollTop).toBeGreaterThan(0);
        const down = drag(gesture, up, 400, 8);
        expect(gesture.scrollTop).toBe(0);
        expect(gesture.end({ x: 100, y: down.y, time: down.time + 8 }).decision).toBe('settle');
    });

    test('a tap does not extend the scroll lock', () => {
        const { scrollLock } = defaultBottomSheetGestureOptions;
        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const scroll = drag(gesture, sheet, 60 + slop, 8);
        const scrollEnd = scroll.time + 8;
        gesture.end({ x: 100, y: scroll.y, time: scrollEnd });

        gesture.start({ ...sheet, maxScrollTop: 600, time: scrollEnd + scrollLock - 100 });
        gesture.end({ ...sheet, time: scrollEnd + scrollLock - 50 });

        const start = scrollEnd + scrollLock + 10;
        gesture.start({ ...sheet, maxScrollTop: 600, time: start });
        const swipe = drag(gesture, { y: sheet.y, time: start }, 50, 8);
        expect(gesture.offset).toBeCloseTo(50 - slop);
        expect(gesture.end({ x: 100, y: swipe.y, time: swipe.time + 8 }).decision).toBe('close');
    });

    test('a bounce extends the scroll lock, like on iOS', () => {
        const { scrollLock } = defaultBottomSheetGestureOptions;
        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const scroll = drag(gesture, sheet, 60 + slop, 8);
        const scrollEnd = scroll.time + 8;
        gesture.end({ x: 100, y: scroll.y, time: scrollEnd });

        gesture.start({ ...sheet, maxScrollTop: 600, time: scrollEnd + 100 });
        const bounce = drag(gesture, { y: sheet.y, time: scrollEnd + 100 }, 60, 8);
        gesture.end({ x: 100, y: bounce.y, time: bounce.time + 200 });
        const rest = animate(gesture, bounce.time + 200);
        expect(rest.positions.at(-1)).toBe(0);

        const start = Math.max(rest.time, scrollEnd + scrollLock + 10);
        expect(start - (bounce.time + 200)).toBeLessThan(scrollLock);
        gesture.start({ ...sheet, maxScrollTop: 600, time: start });
        const swipe = drag(gesture, { y: sheet.y, time: start }, 50, 8);
        expect(gesture.offset).toBeLessThan((50 - slop) * 0.6);
        expect(gesture.end({ x: 100, y: swipe.y, time: swipe.time + 8 }).decision).toBe('settle');
    });

    test('scrolling with momentum after the finger lifted starts the scroll lock', () => {
        const { scrollLock } = defaultBottomSheetGestureOptions;
        const gesture = new BottomSheetGesture();
        // The momentum reached the top at 1000ms
        gesture.contentScrolled(1000);

        gesture.start({ ...sheet, maxScrollTop: 600, time: 1000 + scrollLock - 50 });
        const bounce = drag(gesture, { y: sheet.y, time: 1000 + scrollLock - 50 }, 50, 8);
        expect(gesture.offset).toBeLessThan((50 - slop) * 0.6);
        expect(gesture.end({ x: 100, y: bounce.y, time: bounce.time + 8 }).decision).toBe('settle');

        // Scroll events during a touch come from the touch itself
        const later = new BottomSheetGesture();
        later.start({ ...sheet, maxScrollTop: 600, time: 0 });
        later.contentScrolled(10);
        later.end({ ...sheet, time: 20 });
        later.start({ ...sheet, maxScrollTop: 600, time: 30 });
        drag(later, { y: sheet.y, time: 30 }, 50, 8);
        expect(later.offset).toBeCloseTo(50 - slop);
    });

    test('the scroll lock does not apply to touches outside scrolling content, such as the handle', () => {
        const gesture = begin({}, { scrollTop: 60, maxScrollTop: 600 });
        const scroll = drag(gesture, sheet, 60 + slop, 8);
        gesture.end({ x: 100, y: scroll.y, time: scroll.time + 8 });

        gesture.start({ ...sheet, time: scroll.time + 100 });
        const swipe = drag(gesture, { y: sheet.y, time: scroll.time + 100 }, 50, 8);
        expect(gesture.offset).toBeCloseTo(50 - slop);
        expect(gesture.end({ x: 100, y: swipe.y, time: swipe.time + 8 }).decision).toBe('close');
    });

    test('ignores the speed after the finger rests', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, 50, 8);
        const release = gesture.end({ x: 100, y, time: time + 300 });
        expect(release.velocity).toBe(0);
        expect(release.decision).toBe('settle');
    });

    test('does not close on a fast flick while the content scrolls', () => {
        const gesture = begin({}, { scrollTop: 300, maxScrollTop: 600 });
        const { y, time } = drag(gesture, sheet, 100, 8);
        expect(gesture.end({ x: 100, y, time: time + 8 })).toMatchObject({ decision: 'settle', dragged: false });
    });

    test('springs back with an elastic overshoot', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, 90, 50);
        gesture.end({ x: 100, y, time: time + 200 });

        let overshoot = 0;
        let frames = 0;
        for (let t = time + 216; gesture.frame(t); t += 16) {
            expect(gesture.offset).toBeGreaterThanOrEqual(0);
            overshoot = Math.max(overshoot, gesture.stretch);
            frames++;
        }
        expect(overshoot).toBeGreaterThan(1);
        expect(overshoot).toBeLessThan(defaultBottomSheetGestureOptions.maxStretch);
        expect(frames).toBeLessThan(60);
        expect(gesture.offset).toBe(0);
        expect(gesture.stretch).toBe(0);
    });

    test('springs back without overshoot when critically damped', () => {
        const gesture = begin({ spring: { stiffness: 300, dampingRatio: 1 } });
        const { y, time } = drag(gesture, sheet, 90, 50);
        gesture.end({ x: 100, y, time: time + 200 });
        const { positions } = animate(gesture, time + 200);
        expect(positions.every(position => position >= 0)).toBe(true);
        expect(positions.at(-1)).toBe(0);
    });

    test('springs back with an overdamped curve', () => {
        const gesture = begin({ spring: { stiffness: 300, dampingRatio: 1.5 } });
        const { y, time } = drag(gesture, sheet, 90, 50);
        gesture.end({ x: 100, y, time: time + 200 });
        const { positions } = animate(gesture, time + 200);
        expect(positions.every((position, i) => position >= 0 && (i === 0 || position <= positions[i - 1]))).toBe(true);
        expect(positions.at(-1)).toBe(0);
    });

    test('resists pulling the sheet up past its top', () => {
        const gesture = begin();
        const stretches: number[] = [];
        let from = { y: sheet.y, time: 0 };
        for (let i = 0; i < 30; i++) {
            from = drag(gesture, from, -10);
            stretches.push(gesture.stretch);
        }
        expect(gesture.offset).toBe(0);
        expect(stretches[0]).toBeLessThan(10);
        expect(stretches.every((stretch, i) => i === 0 || stretch > stretches[i - 1])).toBe(true);
        expect(stretches.at(-1)).toBeLessThan(defaultBottomSheetGestureOptions.maxStretch);
        expect(stretches.at(-1)).toBeGreaterThan(defaultBottomSheetGestureOptions.maxStretch * 0.8);

        expect(gesture.end({ x: 100, y: from.y, time: from.time + 16 }).decision).toBe('settle');
        const { positions } = animate(gesture, from.time + 16);
        expect(positions.at(-1)).toBe(0);
    });

    test('springs back from a stretch without a jump', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, -150);
        const stretch = gesture.stretch;
        expect(stretch).toBeGreaterThan(20);

        gesture.end({ x: 100, y, time: time + 16 });
        const { positions } = animate(gesture, time + 16);
        // The first frame starts where the finger let go, and the sheet moves down to its place without stopping
        expect(-positions[0]).toBeGreaterThan(stretch * 0.8);
        expect(-positions[0]).toBeLessThanOrEqual(stretch);
        expect(positions.every((position, i) => i === 0 || position >= positions[i - 1])).toBe(true);
        expect(positions.at(-1)).toBe(0);
    });

    test('scrolls the content to its end before resisting', () => {
        const gesture = begin({}, { scrollTop: 560, maxScrollTop: 600 });
        const { actions } = drag(gesture, sheet, -100);
        expect(actions.slice(1, 4)).toEqual(['scroll', 'scroll', 'scroll']);
        expect(actions.at(-1)).toBe('drag');
        expect(gesture.scrollTop).toBe(600);
        expect(gesture.stretch).toBeGreaterThan(0);
        expect(gesture.stretch).toBeLessThan(60);
    });

    test('leaves horizontal gestures to the browser', () => {
        const gesture = begin();
        expect(gesture.move({ x: 130, y: 310, time: 16 })).toBe('ignore');
        expect(gesture.move({ x: 160, y: 380, time: 32 })).toBe('ignore');
        expect(gesture.offset).toBe(0);
        expect(gesture.end({ x: 160, y: 380, time: 48 })).toMatchObject({ decision: 'settle', dragged: false });
    });

    test('does not move the sheet further than its height', () => {
        const gesture = begin();
        drag(gesture, sheet, 900, 50);
        expect(gesture.offset).toBe(400);
        expect(gesture.progress).toBe(1);
    });

    test('catches the sheet during the release animation without a jump', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, 90, 50);
        gesture.end({ x: 100, y, time: time + 200 });
        gesture.frame(time + 250);
        const caught = gesture.offset;
        expect(caught).toBeGreaterThan(0);
        expect(caught).toBeLessThan(90);

        gesture.start({ ...sheet, y: 500, time: time + 260 });
        expect(gesture.isAnimating).toBe(false);
        expect(gesture.offset).toBeLessThan(caught);
        const held = gesture.offset;
        expect(gesture.move({ x: 100, y: 502, time: time + 276 })).toBe('wait');
        expect(gesture.offset).toBe(held);
        expect(gesture.move({ x: 100, y: 530, time: time + 292 })).toBe('drag');
        expect(gesture.offset).toBeCloseTo(held + 30 - slop);
    });

    test('catches the sheet during an overshoot without a jump', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, 90, 50);
        gesture.end({ x: 100, y, time: time + 200 });
        let t = time + 200;
        while (gesture.stretch < 1) {
            gesture.frame(t += 4);
        }
        const stretch = gesture.stretch;
        gesture.start({ ...sheet, y: 500, time: t });
        drag(gesture, { y: 500, time: t }, -10);
        expect(gesture.stretch).toBeGreaterThan(stretch);
        expect(gesture.stretch).toBeLessThan(stretch + 10);
    });

    test('catches an overshoot without scrolling content that is not at its end', () => {
        const gesture = begin({}, { maxScrollTop: 600 });
        const { y, time } = drag(gesture, sheet, 90, 50);
        gesture.end({ x: 100, y, time: time + 200 });
        let t = time + 200;
        while (gesture.stretch < 1) {
            gesture.frame(t += 4);
        }
        gesture.start({ ...sheet, maxScrollTop: 600, y: 500, time: t });
        expect(gesture.move({ x: 100, y: 500 + slop + 4, time: t + 16 })).toBe('drag');
        expect(gesture.stretch).toBe(0);
        expect(gesture.offset).toBeCloseTo(4);
        expect(gesture.scrollTop).toBe(0);
    });

    test('ignores touches once the sheet closes', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, 50, 8);
        expect(gesture.end({ x: 100, y, time: time + 8 }).decision).toBe('close');
        expect(gesture.isClosed).toBe(true);
        gesture.frame(time + 24);
        const offset = gesture.offset;

        gesture.start({ ...sheet, time: time + 30 });
        expect(gesture.isTouching).toBe(false);
        expect(gesture.move({ x: 100, y: 300, time: time + 40 })).toBe('ignore');
        expect(gesture.end({ x: 100, y: 300, time: time + 50 })).toEqual({ decision: 'settle', dragged: false, velocity: 0 });
        expect(gesture.isAnimating).toBe(true);
        expect(gesture.offset).toBe(offset);

        const { positions } = animate(gesture, time + 50);
        expect(positions.at(-1)).toBe(400);
    });

    test('opens from below into place', () => {
        const gesture = new BottomSheetGesture();
        gesture.open(0, 400);
        expect(gesture.offset).toBe(400);
        expect(gesture.isAnimating).toBe(true);

        const { positions } = animate(gesture, 0);
        expect(positions[0]).toBeLessThan(400);
        expect(Math.min(...positions)).toBeLessThan(0);
        expect(Math.min(...positions)).toBeGreaterThan(-defaultBottomSheetGestureOptions.maxStretch);
        expect(positions.at(-1)).toBe(0);
        expect(gesture.isClosed).toBe(false);
    });

    test.each([
        ['a spring back with an overshoot', (gesture: BottomSheetGesture) => {
            const { y, time } = drag(gesture, sheet, 90, 50);
            gesture.end({ x: 100, y, time: time + 200 });
            return time + 200;
        }],
        ['a spring back from a stretch', (gesture: BottomSheetGesture) => {
            const { y, time } = drag(gesture, sheet, -120);
            gesture.end({ x: 100, y, time: time + 200 });
            return time + 200;
        }],
        ['a close after a flick', (gesture: BottomSheetGesture) => {
            const { y, time } = drag(gesture, sheet, 60, 8);
            gesture.end({ x: 100, y, time });
            return time;
        }],
    ])('samples %s as the same curve as the frames', (_, release) => {
        const gesture = begin();
        const time = release(gesture);
        const step = 1000 / 120;
        const path = gesture.animationPath(step)!;
        expect(path.startTime).toBe(time);
        expect(path.sheetHeight).toBe(sheet.sheetHeight);

        // Every sample is where a frame at that time draws the sheet; the last one is where it rests
        const frames = path.positions.map((_, index) => {
            gesture.frame(time + index * step);
            return gesture.offset - gesture.stretch;
        });
        expect(path.positions).toEqual(frames);
        expect(gesture.isAnimating).toBe(false);
        expect(path.positions.at(-1)).toBe(gesture.isClosed ? sheet.sheetHeight : 0);
        expect(gesture.animationPath(step)).toBeNull();
    });

    test('gives every animation its own path id', () => {
        const gesture = new BottomSheetGesture();
        gesture.open(0, 400);
        const opening = gesture.animationPath(16)!;
        expect(gesture.animationPath(16)!.id).toBe(opening.id);

        gesture.close(100, 400);
        const closing = gesture.animationPath(16)!;
        expect(closing.id).not.toBe(opening.id);
        expect(closing.startTime).toBe(100);
        expect(closing.positions[0]).toBe(gesture.offset);
        expect(closing.positions.at(-1)).toBe(400);
    });

    test('starts an animation later without a jump, and never earlier', () => {
        const gesture = new BottomSheetGesture();
        gesture.close(100, 400);
        const { id } = gesture.animationPath(16)!;

        gesture.startAnimationNoEarlierThan(50);
        expect(gesture.animationPath(16)!.startTime).toBe(100);

        gesture.startAnimationNoEarlierThan(180);
        const path = gesture.animationPath(16)!;
        expect(path).toMatchObject({ id, startTime: 180 });
        expect(gesture.frame(180)).toBe(true);
        expect(gesture.offset).toBe(0);
    });

    test('ends a spring that does not settle at its target', () => {
        const gesture = new BottomSheetGesture({ spring: { stiffness: 300, dampingRatio: 0.0001 } });
        gesture.open(0, 400);
        const path = gesture.animationPath(1000 / 120)!;

        expect(path.positions.at(-1)).toBe(0);
        expect(gesture.frame((path.positions.length - 1) * path.step)).toBe(false);
        expect(gesture.isAnimating).toBe(false);
        expect(gesture.animationId).toBeNull();
    });

    test('catches the sheet while it opens', () => {
        const gesture = new BottomSheetGesture();
        gesture.open(0, 400);
        gesture.frame(48);
        const offset = gesture.offset;
        gesture.start({ ...sheet, time: 48 });
        expect(gesture.offset).toBe(offset);
        expect(gesture.isTouching).toBe(true);
    });

    test('closes without a touch from where the sheet is', () => {
        const gesture = begin();
        const { time } = drag(gesture, sheet, 60);
        const offset = gesture.offset;

        expect(gesture.close(time + 16, 400)).toBe(true);
        expect(gesture.isClosed).toBe(true);
        expect(gesture.isTouching).toBe(false);
        expect(gesture.offset).toBe(offset);
        expect(gesture.move({ x: 100, y: 500, time: time + 20 })).toBe('ignore');

        const { positions } = animate(gesture, time + 16);
        expect(positions.every((position, i) => i === 0 || position >= positions[i - 1])).toBe(true);
        expect(positions.at(-1)).toBe(400);
        expect(gesture.close(time + 1000, 400)).toBe(false);
    });

    test('closes while it opens without a jump', () => {
        const gesture = new BottomSheetGesture();
        gesture.open(0, 400);
        gesture.frame(32);
        const offset = gesture.offset;
        gesture.close(32, 400);
        expect(gesture.offset).toBe(offset);
        expect(animate(gesture, 32).positions.at(-1)).toBe(400);
    });

    test('reopens after a refused close', () => {
        const gesture = begin();
        const { y, time } = drag(gesture, sheet, 150, 8);
        expect(gesture.end({ x: 100, y, time: time + 8 }).decision).toBe('close');
        const closed = animate(gesture, time + 8);
        expect(closed.positions.at(-1)).toBe(400);

        gesture.reopen(closed.time);
        expect(gesture.isClosed).toBe(false);
        expect(animate(gesture, closed.time).positions.at(-1)).toBe(0);

        gesture.start({ ...sheet, time: closed.time + 1000 });
        expect(gesture.isTouching).toBe(true);
    });

    test('reopen does nothing while the sheet is open', () => {
        const gesture = new BottomSheetGesture();
        gesture.reopen(0);
        expect(gesture.isAnimating).toBe(false);
        expect(gesture.offset).toBe(0);
    });

    test('does not share the default spring between instances', () => {
        const gesture = new BottomSheetGesture();
        gesture.options.spring.stiffness = 1;
        expect(new BottomSheetGesture().options.spring.stiffness).toBe(defaultBottomSheetGestureOptions.spring.stiffness);
        expect(defaultBottomSheetGestureOptions.spring.stiffness).toBe(300);
    });

    test('springs back after touchcancel', () => {
        const gesture = begin();
        const { time } = drag(gesture, sheet, 200, 50);
        expect(gesture.cancel(time + 16)).toEqual({ decision: 'settle', dragged: true, velocity: 0 });
        const { positions } = animate(gesture, time + 16);
        expect(positions.at(-1)).toBe(0);
    });

    test('ignores samples without an active touch', () => {
        const gesture = new BottomSheetGesture();
        expect(gesture.move({ x: 0, y: 100, time: 0 })).toBe('ignore');
        expect(gesture.end({ x: 0, y: 100, time: 0 })).toEqual({ decision: 'settle', dragged: false, velocity: 0 });
        expect(gesture.cancel(0).decision).toBe('settle');
        expect(gesture.frame(0)).toBe(false);
    });

    test('rejects invalid options and measurements', () => {
        expect(() => new BottomSheetGesture({ closeDistance: 0 })).toThrow(RangeError);
        expect(() => new BottomSheetGesture({ closeDistance: 1.5 })).toThrow(RangeError);
        expect(() => new BottomSheetGesture({ closeVelocity: -1 })).toThrow(RangeError);
        expect(() => new BottomSheetGesture({ spring: { stiffness: 0, dampingRatio: 1 } })).toThrow(RangeError);
        expect(() => new BottomSheetGesture({ slop: -1 })).toThrow(RangeError);
        expect(() => new BottomSheetGesture({ scrollLock: -1 })).toThrow(RangeError);
        expect(() => begin({}, { sheetHeight: 0 })).toThrow(RangeError);
        expect(() => begin({}, { maxScrollTop: -1 })).toThrow(RangeError);
        expect(() => begin({}, { scrollTop: NaN })).toThrow(RangeError);
        expect(() => new BottomSheetGesture().open(0, 0)).toThrow(RangeError);
        expect(() => new BottomSheetGesture().close(0, Infinity)).toThrow(RangeError);
    });

    test('checks every step of 2000 reproducible touch sequences', () => {
        for (let seed = 1; seed <= 2000; seed++) {
            expect(() => runSequence(seed)).not.toThrow();
        }
    });
});

function runSequence(seed: number) {
    let state = seed;
    function random(limit: number) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor(state / 2 ** 32 * limit);
    }

    const gesture = new BottomSheetGesture({
        spring: { stiffness: 100 + random(500), dampingRatio: [0.3, 0.7, 1, 1.4][random(4)] },
    });
    const { maxStretch } = gesture.options;
    let time = random(1000);
    let sheetHeight = 0;
    let maxScrollTop = 0;
    let step = 0;

    function check(label: string) {
        const problems: string[] = [];
        if (!(gesture.offset >= 0)) problems.push('negative offset');
        if (!(gesture.offset <= sheetHeight)) problems.push('offset past the sheet height');
        if (!(gesture.stretch >= 0 && gesture.stretch <= maxStretch)) problems.push('stretch out of bounds');
        if (gesture.offset > 0 && gesture.stretch > 0) problems.push('offset and stretch');
        if (!(gesture.scrollTop >= 0 && gesture.scrollTop <= maxScrollTop)) problems.push('scrollTop out of range');
        if (!(gesture.progress >= 0 && gesture.progress <= 1)) problems.push('progress out of range');
        if (problems.length) {
            throw new Error(`seed ${seed}, step ${step} (${label}): ${problems.join(', ')} ${JSON.stringify({ offset: gesture.offset, stretch: gesture.stretch, scrollTop: gesture.scrollTop, sheetHeight, maxScrollTop })}`);
        }
    }

    for (let touch = 0; touch < 3; touch++) {
        const closed = gesture.isClosed;
        if (!closed) {
            sheetHeight = 100 + random(700);
            maxScrollTop = random(3) === 0 ? 0 : random(1500);
        }
        let x = random(400);
        let y = random(800);
        gesture.start({ x, y, time, sheetHeight, maxScrollTop, scrollTop: random(maxScrollTop + 1) });
        check('start');
        if (closed && gesture.isTouching) {
            throw new Error(`seed ${seed}, step ${step}: touch after close`);
        }
        // Catching the sheet may drop a stretch, or content scroll that conflicts with an offset, on the first move.
        let allowance = gesture.stretch + (gesture.offset > 0 ? gesture.scrollTop : 0);

        const moves = random(40);
        for (let i = 0; i < moves; i++, step++) {
            const before = { y, offset: gesture.offset, stretch: gesture.stretch, scrollTop: gesture.scrollTop };
            time += 1 + random(40);
            y += random(121) - 60;
            x += random(3) === 0 ? random(41) - 20 : 0;
            const action = gesture.move({ x, y, time });
            if (!['wait', 'ignore', 'scroll', 'drag'].includes(action)) {
                throw new Error(`seed ${seed}, step ${step}: action ${action}`);
            }
            check('move');
            if (action === 'scroll' || action === 'drag') {
                const change = Math.abs(gesture.offset - before.offset) + Math.abs(gesture.stretch - before.stretch) + Math.abs(gesture.scrollTop - before.scrollTop);
                if (change > Math.abs(y - before.y) + allowance + 1e-6) {
                    throw new Error(`seed ${seed}, step ${step}: moved ${change}px for ${Math.abs(y - before.y)}px of finger movement`);
                }
                allowance = 0;
            }
        }

        time += random(200);
        const release = random(10) === 0 ? gesture.cancel(time) : gesture.end({ x, y, time });
        if (release.decision !== 'close' && release.decision !== 'settle') {
            throw new Error(`seed ${seed}, step ${step}: decision ${String(release.decision)}`);
        }
        if (release.decision === 'close' && !release.dragged) {
            throw new Error(`seed ${seed}, step ${step}: closed without a drag`);
        }
        check('release');

        // Half of the animations are interrupted by the next touch.
        const interrupt = random(2) === 0 ? random(30) : Infinity;
        let frames = 0;
        while (frames < interrupt && gesture.frame(time += 16)) {
            check('frame');
            if (++frames > 1000) {
                throw new Error(`seed ${seed}, step ${step}: animation does not stop`);
            }
        }
        if (!gesture.isAnimating) {
            const target = gesture.isClosed ? sheetHeight : 0;
            if (gesture.offset !== target || gesture.stretch !== 0) {
                throw new Error(`seed ${seed}, step ${step}: rests at ${gesture.offset - gesture.stretch} instead of ${target}`);
            }
        }
        check('animation');
    }
}
