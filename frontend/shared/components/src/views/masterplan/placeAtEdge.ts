import type { Point } from './camera.ts';
import type { Rect } from './placeLabels.ts';
import { overlaps } from './placeLabels.ts';

/** Distance between the middle of the sign and the edge of the view */
const inset = 15;
const half = 11;
const step = 6;

/**
 * Where a small sign at the edge of the view points to something outside of it: straight from the middle of the view, or as close to that
 * as possible along the same edge when something else is there. Null when there is no room.
 */
export function placeAtEdge(target: Point, size: { width: number; height: number }, blocked: Rect[]): Point | null {
    const center = { x: size.width / 2, y: size.height / 2 };
    const [dx, dy] = [target.x - center.x, target.y - center.y];
    const [maxX, maxY] = [center.x - inset, center.y - inset];
    const onSide = Math.abs(dx) * maxY >= Math.abs(dy) * maxX;
    const t = onSide ? maxX / Math.abs(dx) : maxY / Math.abs(dy);
    const wanted = { x: center.x + dx * t, y: center.y + dy * t };

    for (let distance = 0; distance < (onSide ? size.height : size.width); distance += step) {
        for (const move of distance ? [distance, -distance] : [0]) {
            const p = onSide ? { x: wanted.x, y: wanted.y + move } : { x: wanted.x + move, y: wanted.y };
            const isInside = p.x >= inset - 1 && p.y >= inset - 1 && p.x <= size.width - inset + 1 && p.y <= size.height - inset + 1;
            const box = { left: p.x - half, right: p.x + half, top: p.y - half, bottom: p.y + half };
            if (isInside && !blocked.some(b => overlaps(b, box))) {
                return p;
            }
        }
    }
    return null;
}
