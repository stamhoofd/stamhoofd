export type Camera = {
    /** Point of the masterplan in the middle of the view */
    x: number;
    y: number;
    scale: number;
    /** Rotation of the masterplan on the screen, clockwise in radians */
    rotation: number;
};

export type Point = { x: number; y: number };

export function rotate(point: Point, angle: number): Point {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

/** Leaves at once and arrives slowly, for `t` from 0 to 1 */
export function ease(t: number): number {
    const early = 1 - (1 - t) ** 1.6;
    return early * early * (3 - 2 * early);
}

/** The same angle, at most half a turn away from `reference` */
export function closestAngle(angle: number, reference: number): number {
    const turn = 2 * Math.PI;
    return angle + Math.round((reference - angle) / turn) * turn;
}

/**
 * Moves the camera along the path of Van Wijk and Nuij ("Smooth and efficient zooming and panning"): it zooms out a bit
 * for far away zones, so you see where you are going.
 */
export function interpolateCamera(from: Camera, to: Camera, viewWidth: number): { length: number; at: (t: number) => Camera } {
    const rho = 1.15;
    const w0 = viewWidth / from.scale;
    const w1 = viewWidth / to.scale;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    const toRotation = closestAngle(to.rotation, from.rotation);
    const turn = toRotation - from.rotation;

    let length: number;
    let move: (s: number) => { u: number; w: number };

    if (distance < 1e-3 * w0) {
        length = Math.abs(Math.log(w1 / w0)) / rho;
        const direction = w1 < w0 ? -1 : 1;
        move = s => ({ u: length ? s / length : 1, w: w0 * Math.exp(direction * rho * s) });
    } else {
        const rho2 = rho * rho;
        const b0 = (w1 * w1 - w0 * w0 + rho2 * rho2 * distance * distance) / (2 * w0 * rho2 * distance);
        const b1 = (w1 * w1 - w0 * w0 - rho2 * rho2 * distance * distance) / (2 * w1 * rho2 * distance);
        const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
        const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
        length = (r1 - r0) / rho;
        move = s => ({
            u: (w0 / (rho2 * distance)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)),
            w: (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0),
        });
    }

    return {
        // A turn on the spot also takes time
        length: Math.max(length, Math.abs(turn) * 0.6),
        at: (t) => {
            if (t >= 1) {
                return { ...to, rotation: toRotation };
            }
            const { u, w } = move(t * length);
            return { x: from.x + dx * u, y: from.y + dy * u, scale: viewWidth / w, rotation: from.rotation + turn * t };
        },
    };
}
