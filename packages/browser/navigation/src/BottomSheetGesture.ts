export type BottomSheetSpring = {
    /** Spring constant for a mass of 1, in 1/s². Higher values move faster. */
    stiffness: number;
    /** 1 stops at the target without overshoot. Lower values bounce past it. */
    dampingRatio: number;
};

export type BottomSheetGestureOptions = {
    /** Part of the sheet height (0 to 1) the sheet has to be pulled down to close on release. */
    closeDistance: number;
    /** Downward speed in px/s that closes the sheet on release, regardless of the distance. */
    closeVelocity: number;
    /** Movement in px before the gesture picks a direction. Shorter touches are taps. */
    slop: number;
    /** Upper bound in px of the stretch when the sheet is pulled up past its top. */
    maxStretch: number;
    /** Only touch samples this recent (in ms) count for the release velocity. */
    velocityWindow: number;
    /**
     * Time in ms after the content last scrolled (also with momentum after the finger lifted) or the sheet bounced,
     * during which a new touch on scrolling content cannot move the sheet directly, like on iOS (about 0.4 s). Swiping
     * the content up again and again stays scrolling.
     */
    scrollLock: number;
    /** Follow the drag but skip the spring when the finger lifts. */
    reducedMotion?: boolean;
    /** Curve of the animation after release. */
    spring: BottomSheetSpring;
};

export const defaultBottomSheetGestureOptions: Readonly<BottomSheetGestureOptions> = Object.freeze({
    closeDistance: 0.25,
    closeVelocity: 500,
    slop: 8,
    maxStretch: 40,
    velocityWindow: 100,
    scrollLock: 400,
    spring: Object.freeze({ stiffness: 300, dampingRatio: 0.7 }),
});

/** Coordinates in CSS pixels, time in ms on the same clock as the `requestAnimationFrame` timestamps. */
export type BottomSheetTouchSample = {
    x: number;
    y: number;
    time: number;
};

/** Measured once when the touch starts. */
export type BottomSheetTouchStart = BottomSheetTouchSample & {
    scrollTop: number;
    /** `scrollHeight - clientHeight` of the scrolling content, 0 when it does not scroll. */
    maxScrollTop: number;
    sheetHeight: number;
};

/**
 * - `wait`: the touch has not moved far enough to choose a direction.
 * - `ignore`: not a vertical gesture, leave it to the browser.
 * - `scroll`: the content scrolls natively (keeps momentum scrolling), the sheet stays in place.
 * - `drag`: the sheet owns the gesture until release. Write `offset`, `stretch` and `scrollTop`, and cancel the
 *   event when it is cancelable. After a native scroll the browser no longer lets the gesture be cancelled; the
 *   content then sits at its top, so `overscroll-behavior: none` on it keeps the browser from moving it further.
 */
export type BottomSheetAction = 'wait' | 'ignore' | 'scroll' | 'drag';

/**
 * The release animation as positions (`offset - stretch`) every `step` ms from `startTime` on, for the Web Animations
 * API. The last position is where the sheet comes to rest.
 */
export type BottomSheetAnimationPath = {
    /** Changes with every new animation, so a running one does not need to be started again. */
    id: number;
    startTime: number;
    step: number;
    positions: number[];
    /** Height of the sheet the positions are relative to, e.g. for the opacity of the backdrop. */
    sheetHeight: number;
};

export type BottomSheetRelease = {
    decision: 'close' | 'settle';
    /** True when the sheet took over the gesture. A click after a drag should be ignored. */
    dragged: boolean;
    /** Finger speed in px/s at release, positive downwards. */
    velocity: number;
};

type Animation = {
    startTime: number;
    from: number;
    target: number;
    velocity: number;
    spring: BottomSheetSpring;
};

/** iOS rubber band constant. */
const rubberBandConstant = 0.55;
/** A release moving up faster than this (px/s) never closes. Slower is the finger resting with a little jitter. */
const upwardVelocity = 50;
/** A release that moved back up more than this (px) in the last `directionWindow` ms never closes. */
const upwardDistance = 3;
const directionWindow = 40;
/** The animation stops once it cannot move further than this from its target (px). */
const restDistance = 0.5;
/** Springs settle well within this (ms). A curve that does not, such as one with almost no damping, ends here at its target. */
const maxAnimationTime = 5000;

/**
 * Drag logic of a bottom sheet, without DOM access.
 *
 * The integration measures the sheet and its content when a touch starts, feeds every
 * touch sample, and writes the resulting transform once per animation frame. After a release it can run the animation
 * off the main thread with the positions of `animationPath`.
 *
 * During a touch, one coordinate follows the finger. Pulling down first scrolls the content
 * to its top and then moves the sheet down. Pulling up first moves the sheet back up, then
 * scrolls the content to its end and then stretches the sheet with resistance.
 *
 * Like a sheet on iOS, a touch that scrolled the content before it reached its top never closes the sheet (a scroll
 * hand-off). The sheet bounces with rubber band resistance instead, like a scroll view at its top, and springs back on
 * release. The same goes for a touch on the content that starts within `scrollLock` ms after the content scrolled.
 * A later touch with the content at its top moves the sheet directly.
 *
 * A close is final: once `end` returns it, later touches are ignored.
 */
export class BottomSheetGesture {
    readonly options: BottomSheetGestureOptions;

    private phase: 'idle' | 'touch' | 'animate' = 'idle';
    /** Visual position: positive is the offset downwards, negative is the stretch upwards. */
    private position = 0;
    private content = 0;
    private sheetHeight = 1;
    private maxScrollTop = 0;

    private startX = 0;
    private startY = 0;
    private startTravel = 0;
    private axis: 'unknown' | 'vertical' | 'horizontal' = 'unknown';
    private captured = false;
    /** The content scrolled during this touch, or shortly before it (see `scrollLock`). */
    private scrolled = false;
    /** The content moved during this touch. */
    private moved = false;
    /** The sheet took over after the content scrolled: it bounces with resistance and does not close. */
    private handOff = false;
    /** Last time the content scrolled or the sheet bounced. */
    private scrollEnd = -Infinity;
    private closed = false;
    private samples: { time: number; y: number }[] = [];
    private animation: Animation | null = null;
    private animationCount = 0;

    constructor(options: Partial<BottomSheetGestureOptions> = {}) {
        const spring = { ...(options.spring ?? defaultBottomSheetGestureOptions.spring) };
        this.options = { ...defaultBottomSheetGestureOptions, ...options, spring };
        const { closeDistance, closeVelocity, slop, maxStretch, velocityWindow, scrollLock } = this.options;
        if (!(closeDistance > 0 && closeDistance <= 1)) {
            throw new RangeError('closeDistance must be between 0 and 1');
        }
        for (const value of [closeVelocity, maxStretch, velocityWindow, spring.stiffness, spring.dampingRatio]) {
            if (!(value > 0 && Number.isFinite(value))) {
                throw new RangeError('Gesture options must be positive');
            }
        }
        if (!(slop >= 0 && Number.isFinite(slop)) || !(scrollLock >= 0 && Number.isFinite(scrollLock))) {
            throw new RangeError('slop and scrollLock must not be negative');
        }
    }

    /** Distance in px the sheet is moved down. Never negative. */
    get offset() {
        return Math.max(0, this.position);
    }

    /** Distance in px the sheet is pulled up past its top. Never negative. */
    get stretch() {
        return Math.max(0, -this.position);
    }

    /** Scroll position of the content implied by the gesture. */
    get scrollTop() {
        return this.content;
    }

    /** 0 when open, 1 when fully moved out. Useful for the backdrop opacity. */
    get progress() {
        return BottomSheetGesture.progressAt(this.position, this.sheetHeight);
    }

    /** `progress` of a sheet at `position` (`offset - stretch`). */
    static progressAt(position: number, sheetHeight: number) {
        return Math.min(1, Math.max(0, position) / sheetHeight);
    }

    /** Identifies the running animation; a new release gets a new id. Null when the sheet does not animate. */
    get animationId() {
        return this.phase === 'animate' && this.animation ? this.animationCount : null;
    }

    get isTouching() {
        return this.phase === 'touch';
    }

    get isAnimating() {
        return this.phase === 'animate';
    }

    /** True once a release decided to close. The close animation can still be running. */
    get isClosed() {
        return this.closed;
    }

    /**
     * Feed only the first touch: a second `start` resets the gesture.
     * A touch during the spring back catches the sheet where it is.
     */
    start(touch: BottomSheetTouchStart) {
        const { sheetHeight, maxScrollTop, scrollTop } = touch;
        assertSheetHeight(sheetHeight);
        if (!(maxScrollTop >= 0 && Number.isFinite(maxScrollTop)) || !Number.isFinite(scrollTop)) {
            throw new RangeError('Invalid scroll position');
        }
        if (this.closed) {
            return;
        }
        if (this.phase === 'animate') {
            this.frame(touch.time);
        }
        this.phase = 'touch';
        this.animation = null;
        this.sheetHeight = sheetHeight;
        this.maxScrollTop = maxScrollTop;
        this.position = Math.min(this.position, sheetHeight);
        this.content = Math.max(0, Math.min(scrollTop, maxScrollTop));
        // Shortly after a scroll, a touch on the content still counts as scrolling (see `scrollLock`)
        this.scrolled = maxScrollTop > 0 && touch.time - this.scrollEnd < this.options.scrollLock;
        this.moved = false;
        // Catching the sheet while it springs back from a bounce keeps bouncing
        this.handOff = this.scrolled && this.position > 0;

        if (this.handOff) {
            this.startTravel = rubberBandDistance(this.position, this.sheetHeight);
        } else if (this.position > 0) {
            this.startTravel = this.position;
        } else if (this.position < 0 && this.content === maxScrollTop) {
            this.startTravel = -maxScrollTop - rubberBandDistance(-this.position, this.options.maxStretch);
        } else {
            // A stretch from the spring back while the content is not at its end disappears on the first move.
            this.startTravel = -this.content;
        }

        this.startX = touch.x;
        this.startY = touch.y;
        this.axis = 'unknown';
        this.captured = this.position !== 0;
        this.samples = [{ time: touch.time, y: touch.y }];
    }

    move(sample: BottomSheetTouchSample): BottomSheetAction {
        if (this.phase !== 'touch') {
            return 'ignore';
        }
        this.samples.push({ time: sample.time, y: sample.y });
        while (this.samples[0].time < sample.time - this.options.velocityWindow) {
            this.samples.shift();
        }

        if (this.axis === 'unknown') {
            const dx = Math.abs(sample.x - this.startX);
            const dy = Math.abs(sample.y - this.startY);
            if (Math.max(dx, dy) <= this.options.slop) {
                return 'wait';
            }
            this.axis = dx > dy ? 'horizontal' : 'vertical';
            // Follow the finger from the slop on, without a jump.
            this.startY += Math.sign(sample.y - this.startY) * this.options.slop;
        }
        if (this.axis === 'horizontal') {
            return 'ignore';
        }

        const travel = this.startTravel + sample.y - this.startY;
        const content = this.content;
        this.content = Math.max(0, Math.min(-travel, this.maxScrollTop));
        if (this.content !== content) {
            this.scrolled = true;
            this.moved = true;
        }
        if (travel > 0 && this.position <= 0) {
            // The sheet starts to move down: after a scroll, it only bounces
            this.handOff = this.scrolled;
        }
        if ((travel > 0 || travel < -this.maxScrollTop) && !this.captured) {
            this.captured = true;
            if (this.scrolled) {
                // The release speed is the speed of the sheet, not of the scrolling content before it
                this.samples = [{ time: sample.time, y: sample.y }];
            }
        }

        if (travel > 0) {
            this.position = this.handOff ? rubberBand(travel, this.sheetHeight) : Math.min(travel, this.sheetHeight);
        } else if (travel >= -this.maxScrollTop) {
            this.position = 0;
        } else {
            this.position = -rubberBand(-travel - this.maxScrollTop, this.options.maxStretch);
        }
        return this.captured ? 'drag' : 'scroll';
    }

    end(sample: BottomSheetTouchSample): BottomSheetRelease {
        if (this.phase !== 'touch') {
            return { decision: 'settle', dragged: false, velocity: 0 };
        }
        this.move(sample);
        const velocity = this.velocityAt(sample.time);
        // A quick pull down that turns back up at the end still has a downward speed over the whole window
        const endsUpward = velocity < -upwardVelocity || this.turnedUp(sample);
        const dragged = this.captured && this.axis !== 'horizontal';
        const offset = this.offset;
        this.endScroll(sample.time);
        const close = dragged && offset > 0 && !endsUpward && !this.handOff && (
            velocity >= this.options.closeVelocity
            || offset >= this.options.closeDistance * this.sheetHeight
        );
        this.closed = close;
        // Settling never moves further down first, also not after a quick pull down that turned back up
        const releaseVelocity = offset > 0 ? (close ? velocity : Math.min(0, velocity)) : 0;
        this.release(sample.time, close, releaseVelocity);
        return { decision: close ? 'close' : 'settle', dragged, velocity };
    }

    /** For `touchcancel`: the sheet returns to its open position. */
    cancel(time: number): BottomSheetRelease {
        if (this.phase !== 'touch') {
            return { decision: 'settle', dragged: false, velocity: 0 };
        }
        const dragged = this.captured && this.axis !== 'horizontal';
        this.endScroll(time);
        this.release(time, false, 0);
        return { decision: 'settle', dragged, velocity: 0 };
    }

    /**
     * The content scrolled without a touch, e.g. with momentum after the finger lifted. Starts the `scrollLock`.
     * During a touch, the gesture follows the scrolling itself.
     */
    contentScrolled(time: number) {
        if (this.phase !== 'touch') {
            this.scrollEnd = Math.max(this.scrollEnd, time);
        }
    }

    /**
     * Moves the release animation to `time`. Returns true while another frame is needed.
     * After a close the sheet rests at its full height.
     */
    frame(time: number): boolean {
        const animation = this.animation;
        if (this.phase !== 'animate' || !animation) {
            return false;
        }
        const { position, done } = this.positionAt(animation, time);
        this.position = position;
        if (done) {
            this.animation = null;
            this.phase = 'idle';
            return false;
        }
        return true;
    }

    /**
     * The running animation sampled every `step` ms, so it can run off the main thread with the same curve as `frame`.
     * Null when the sheet does not animate. Call `frame` with a time after its end to finish it.
     */
    animationPath(step: number): BottomSheetAnimationPath | null {
        const animation = this.animation;
        if (this.phase !== 'animate' || !animation) {
            return null;
        }
        if (!(step > 0)) {
            throw new RangeError('step must be positive');
        }
        const positions: number[] = [];
        // Ends within `maxAnimationTime`
        let done = false;
        for (let index = 0; !done; index++) {
            const sample = this.positionAt(animation, animation.startTime + index * step);
            positions.push(sample.position);
            done = sample.done;
        }
        return { id: this.animationCount, startTime: animation.startTime, step, positions, sheetHeight: this.sheetHeight };
    }

    /**
     * Moves the start of the running animation to `time` when it started earlier, without a new id. When the release
     * was handled late, the sheet then moves on from where it was drawn instead of jumping ahead.
     */
    startAnimationNoEarlierThan(time: number) {
        if (this.phase === 'animate' && this.animation && time > this.animation.startTime) {
            this.animation.startTime = time;
        }
    }

    private positionAt(animation: Animation, time: number) {
        const elapsed = Math.max(0, time - animation.startTime);
        const seconds = elapsed / 1000;
        const { displacement, bound } = springAt(animation.from - animation.target, animation.velocity, animation.spring, seconds);
        const position = animation.target + displacement;
        const closing = animation.target > 0;
        if (bound < restDistance || (closing && position >= animation.target) || elapsed >= maxAnimationTime) {
            return { position: animation.target, done: true };
        }
        // An overshoot past the top gets the same resistance as pulling up.
        return { position: position < 0 ? -rubberBand(-position, this.options.maxStretch) : position, done: false };
    }

    /**
     * Places the sheet fully moved out and animates it into place, for the first presentation.
     * Does nothing once the sheet closed.
     */
    open(time: number, sheetHeight: number) {
        assertSheetHeight(sheetHeight);
        if (this.closed) {
            return;
        }
        this.sheetHeight = sheetHeight;
        this.position = sheetHeight;
        this.release(time, false, 0);
    }

    /**
     * Closes the sheet without a release, e.g. after Escape, a tap next to the sheet or the back button.
     * An active touch or animation stops where it is. Returns false when the sheet already closed.
     */
    close(time: number, sheetHeight: number): boolean {
        assertSheetHeight(sheetHeight);
        if (this.closed) {
            return false;
        }
        this.frame(time);
        this.sheetHeight = sheetHeight;
        this.position = Math.min(this.position, sheetHeight);
        this.closed = true;
        this.release(time, true, 0);
        return true;
    }

    /** Undoes a close that was refused, e.g. by unsaved changes: the sheet animates back into place. */
    reopen(time: number) {
        if (!this.closed) {
            return;
        }
        this.frame(time);
        this.closed = false;
        this.release(time, false, 0);
    }

    private release(time: number, close: boolean, velocity: number) {
        const target = close ? this.sheetHeight : 0;
        this.samples = [];
        if (this.options.reducedMotion || this.position === target) {
            this.position = target;
            this.phase = 'idle';
            this.animation = null;
            return;
        }
        this.phase = 'animate';
        let from = this.position;
        let spring = this.options.spring;
        if (from < 0) {
            // The spring runs without resistance; `frame` adds it to positions above the top. Starting from the
            // stretch as it is drawn would apply the resistance twice and drop the sheet at the first frame.
            from = -rubberBandDistance(-from, this.options.maxStretch);
            // Like a rubber band on iOS: back into place without bouncing past it
            spring = { ...spring, dampingRatio: Math.max(1, spring.dampingRatio) };
        }
        this.animation = { startTime: time, from, target, velocity, spring };
        this.animationCount++;
    }

    /** The finger moved back up at the end, from the lowest point of the last part of the movement. */
    private turnedUp(release: BottomSheetTouchSample) {
        const recent = this.samples.filter(sample => sample.time >= release.time - directionWindow);
        const lowest = Math.max(...recent.map(sample => sample.y), release.y);
        return lowest - release.y > upwardDistance;
    }

    private velocityAt(time: number) {
        const recent = this.samples.filter(sample => sample.time >= time - this.options.velocityWindow);
        const first = recent[0];
        const last = recent.at(-1);
        if (!first || !last || last.time <= first.time) {
            return 0;
        }
        return (last.y - first.y) / (last.time - first.time) * 1000;
    }

    /** Like on iOS, a bounce also counts as scrolling. A tap does not. */
    private endScroll(time: number) {
        if (this.moved || (this.handOff && this.captured)) {
            this.scrollEnd = Math.max(this.scrollEnd, time);
        }
    }
}

/** Distance moved for a pull of `distance` px with iOS rubber band resistance. Always below `limit`. */
function rubberBand(distance: number, limit: number) {
    return limit * (1 - 1 / (distance * rubberBandConstant / limit + 1));
}

/** The pull that `rubberBand` turns into `offset`. */
function rubberBandDistance(offset: number, limit: number) {
    const ratio = Math.min(offset / limit, 0.99);
    return limit / rubberBandConstant * (1 / (1 - ratio) - 1);
}

function assertSheetHeight(sheetHeight: number) {
    if (!(sheetHeight > 0 && Number.isFinite(sheetHeight))) {
        throw new RangeError('Invalid sheet height');
    }
}

/**
 * Damped spring with mass 1, solved analytically so every frame depends only on the elapsed time.
 * `bound` is the largest distance from the target the spring can still reach from `seconds` on.
 */
function springAt(x0: number, v0: number, { stiffness, dampingRatio }: BottomSheetSpring, seconds: number) {
    const omega = Math.sqrt(stiffness);
    if (dampingRatio < 1) {
        const decay = dampingRatio * omega;
        const damped = omega * Math.sqrt(1 - dampingRatio * dampingRatio);
        const b = (v0 + decay * x0) / damped;
        const envelope = Math.exp(-decay * seconds);
        return {
            displacement: envelope * (x0 * Math.cos(damped * seconds) + b * Math.sin(damped * seconds)),
            bound: envelope * Math.hypot(x0, b),
        };
    }
    if (dampingRatio === 1) {
        const b = v0 + omega * x0;
        const envelope = Math.exp(-omega * seconds);
        return {
            displacement: envelope * (x0 + b * seconds),
            // |x0| + |b|·t only shrinks after its peak at 1/omega.
            bound: seconds < 1 / omega ? Infinity : envelope * (Math.abs(x0) + Math.abs(b) * seconds),
        };
    }
    const root = Math.sqrt(dampingRatio * dampingRatio - 1);
    const r1 = -omega * (dampingRatio - root);
    const r2 = -omega * (dampingRatio + root);
    const c1 = (v0 - r2 * x0) / (r1 - r2);
    const c2 = x0 - c1;
    const e1 = c1 * Math.exp(r1 * seconds);
    const e2 = c2 * Math.exp(r2 * seconds);
    return { displacement: e1 + e2, bound: Math.abs(e1) + Math.abs(e2) };
}
