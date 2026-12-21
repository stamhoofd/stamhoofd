/** Speeds below this many px per second count as standing still. */
const restVelocity = 5;
/** Distances below this many px count as at rest. */
const restDistance = 0.25;
/** The spring settles well within this (ms). */
const maxDuration = 2000;

/**
 * Where a bottom sheet is drawn relative to where it rests, in px (positive is lower), while it follows the keyboard.
 *
 * When the keyboard changes the height of the sheet, its resting place jumps at once. `shift` keeps the sheet where it
 * is drawn, and a critically damped spring moves it to the new resting place from there. It keeps its speed, but never
 * more than lets it arrive without passing the resting place, and never away from it. So the sheet never jumps and
 * only moves straight towards the latest height of the keyboard: while the keyboard opens, it only moves up.
 *
 * Solved analytically, so `pathFrom` can sample it for an animation that the browser runs off the main thread.
 */
export class KeyboardFollowSpring {
    private startTime = 0;
    private from = 0;
    private velocity = 0;
    private readonly omega: number;

    /** `stiffness` is the spring constant for a mass of 1, in 1/s². */
    constructor(stiffness = 450) {
        if (!(stiffness > 0)) {
            throw new RangeError('stiffness must be positive');
        }
        this.omega = Math.sqrt(stiffness);
    }

    /** Position (px) and velocity (px per second) at `time` (ms). */
    at(time: number): { position: number; velocity: number; done: boolean } {
        const elapsed = Math.max(0, time - this.startTime);
        if (elapsed >= maxDuration) {
            return { position: 0, velocity: 0, done: true };
        }
        const seconds = elapsed / 1000;
        const omega = this.omega;
        const b = this.velocity + omega * this.from;
        const envelope = Math.exp(-omega * seconds);
        const position = envelope * (this.from + b * seconds);
        const velocity = envelope * (this.velocity - omega * b * seconds);
        if (Math.abs(position) < restDistance && Math.abs(velocity) < restVelocity) {
            return { position: 0, velocity: 0, done: true };
        }
        return { position, velocity, done: false };
    }

    /** The resting place moved `delta` px up (positive) or down at `time`: the sheet moves on from where it is drawn. */
    shift(delta: number, time: number) {
        const current = this.at(time);
        this.startTime = time;
        this.from = current.position + delta;
        // A critically damped spring does not pass its resting place when velocity + omega * from has the sign of from.
        // A speed away from the resting place, left from a keyboard that moved the other way, is dropped.
        const fastest = -this.omega * this.from;
        if (this.from > 0) {
            this.velocity = Math.min(0, Math.max(current.velocity, fastest));
        } else if (this.from < 0) {
            this.velocity = Math.max(0, Math.min(current.velocity, fastest));
        } else {
            this.velocity = 0;
        }
    }

    /** Positions every `step` ms from `time` until the sheet rests, ending with 0. */
    pathFrom(time: number, step: number): number[] {
        if (!(step > 0)) {
            throw new RangeError('step must be positive');
        }
        const positions: number[] = [];
        for (let index = 0; ; index++) {
            const sample = this.at(time + index * step);
            positions.push(sample.position);
            if (sample.done) {
                return positions;
            }
        }
    }
}
