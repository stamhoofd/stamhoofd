/** Keyframes every 1/120 s, so the animations stay smooth on displays up to 120 Hz. */
export const animationStep = 1000 / 120;

/** Where something is drawn in px, sampled every `step` ms from `startTime` on. It stays at the last position. */
export type SheetMotion = {
    startTime: number;
    step: number;
    positions: number[];
};

/** The time of the current frame, which Web Animations use. */
export function timelineTime() {
    const time = document.timeline.currentTime;
    return typeof time === 'number' ? time : performance.now();
}

export function positionAt({ startTime, step, positions }: SheetMotion, time: number) {
    const index = Math.min(positions.length - 1, Math.max(0, (time - startTime) / step));
    const before = positions[Math.floor(index)];
    return before + (positions[Math.ceil(index)] - before) * (index % 1);
}

export function endOfMotion({ startTime, step, positions }: SheetMotion) {
    return startTime + (positions.length - 1) * step;
}

/** The control points of a CSS `cubic-bezier()`. */
export type Bezier = readonly [x1: number, y1: number, x2: number, y2: number];

/** The same movement as a CSS animation with this curve. */
export function bezierMotion(options: { from: number; to: number; startTime: number; duration: number; curve: Bezier }): SheetMotion {
    const { from, to, startTime, duration, curve } = options;
    const count = Math.max(1, Math.ceil(duration / animationStep));
    return {
        startTime,
        step: duration / count,
        positions: Array.from({ length: count + 1 }, (_, index) => from + (to - from) * bezierAt(curve, index / count)),
    };
}

function bezierAt([x1, y1, x2, y2]: Bezier, progress: number) {
    if (progress <= 0 || progress >= 1) {
        return Math.min(1, Math.max(0, progress));
    }
    const at = (a: number, b: number, t: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 20; i++) {
        const middle = (low + high) / 2;
        if (at(x1, x2, middle) < progress) {
            low = middle;
        } else {
            high = middle;
        }
    }
    return at(y1, y2, low);
}
