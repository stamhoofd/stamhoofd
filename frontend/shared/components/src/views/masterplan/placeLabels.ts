import type { SeatingMasterplanElement } from '@stamhoofd/structures';
import { SeatingMasterplanElementType } from '@stamhoofd/structures';

import type { Point } from './camera.ts';

export type MasterplanLabel = Point & {
    element: SeatingMasterplanElement;
    text: string;
    /** Labels with a higher priority get their place first */
    priority: number;
    landmark: boolean;
    /** Only visible when the seats are large enough to choose */
    zoomedIn: boolean;
    /** Below its element instead of on it, this far from its middle (in pixels). 0 for a label on its element. */
    below: number;
};

export type PlacedLabel = {
    label: MasterplanLabel;
    width: number;
    height: number;
    /** Current place next to its point, which moves smoothly to `wanted` */
    offset: Point;
    wanted: Point;
    candidate: number;
    visible: boolean;
    opacity: number;
};

export type Rect = { left: number; top: number; right: number; bottom: number };
export type Segment = { from: Point; to: Point; radius: number };

export function overlaps(a: Rect, b: Rect) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function getBoundingRect(points: Point[]): Rect {
    const [xs, ys] = [points.map(p => p.x), points.map(p => p.y)];
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

function distanceToSegment(p: Point, { from, to }: Segment) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.y - from.y) * dy) / length)) : 0;
    return Math.hypot(p.x - from.x - t * dx, p.y - from.y - t * dy);
}

function hitsSegment(rect: Rect, segment: Segment) {
    if (!overlaps(rect, {
        left: Math.min(segment.from.x, segment.to.x) - segment.radius,
        right: Math.max(segment.from.x, segment.to.x) + segment.radius,
        top: Math.min(segment.from.y, segment.to.y) - segment.radius,
        bottom: Math.max(segment.from.y, segment.to.y) + segment.radius,
    })) {
        return false;
    }
    for (let i = 0; i <= 4; i++) {
        const x = rect.left + (rect.right - rect.left) * i / 4;
        for (const y of [rect.top, (rect.top + rect.bottom) / 2, rect.bottom]) {
            if (distanceToSegment({ x, y }, segment) < segment.radius) {
                return true;
            }
        }
    }
    return false;
}

/** On its point first, then around it, then a bit further away. The name of an icon always stands next to it, otherwise it looks like the name of something else. */
function getCandidates({ width, height, label }: PlacedLabel, anchor: Point, view: Rect): Point[] {
    if (label.below) {
        const x = label.below + width / 2 + 7;
        const y = label.below + height / 2 + 4;
        // At the edge of the view it moves sideways, but stays below or above its icon
        const inside = Math.max(view.left + width / 2 + 4, Math.min(view.right - width / 2 - 4, anchor.x)) - anchor.x;
        const shift = Math.max(-width / 2, Math.min(width / 2, inside));
        const aside = Math.max(0, width / 2 - label.below);
        return [{ x: shift, y }, { x, y: 0 }, { x: -x, y: 0 }, { x: shift, y: -y }, { x: aside, y }, { x: -aside, y }, { x: aside, y: -y }, { x: -aside, y: -y }];
    }
    const candidates: Point[] = [{ x: 0, y: 0 }];
    // The name of a figure or image does not go as far away as a text on its own
    const distances = label.landmark || label.element.type === SeatingMasterplanElementType.Text ? [6, 26, 50] : [6, 26];
    for (const distance of distances) {
        const x = width / 2 + distance;
        const y = height / 2 + distance;
        candidates.push({ x: 0, y: -y }, { x: 0, y }, { x, y: 0 }, { x: -x, y: 0 }, { x, y: -y }, { x: -x, y: -y }, { x, y }, { x: -x, y });
    }
    return candidates;
}

/** Gives every label a free place, the most important ones first. A label stays where it is as long as it can. */
export function placeLabels(labels: PlacedLabel[], toScreen: (p: Point) => Point, view: Rect, rows: Segment[], taken: Rect[], zoomedIn: boolean) {
    const occupied = [...taken];

    for (const placed of [...labels].sort((a, b) => b.label.priority - a.label.priority)) {
        const anchor = toScreen(placed.label);
        const candidates = getCandidates(placed, anchor, view);
        // Back on its point as soon as that is free, such as the name of the stage on the stage
        const order = [0, placed.candidate, ...candidates.keys()];
        placed.visible = false;
        if (placed.label.zoomedIn && !zoomedIn) {
            continue;
        }

        for (const index of order) {
            const c = candidates[index];
            const rect: Rect = {
                left: anchor.x + c.x - placed.width / 2 - 4,
                right: anchor.x + c.x + placed.width / 2 + 4,
                top: anchor.y + c.y - placed.height / 2 - 2,
                bottom: anchor.y + c.y + placed.height / 2 + 2,
            };
            const inside = rect.left >= view.left && rect.right <= view.right && rect.top >= view.top && rect.bottom <= view.bottom;
            if (!inside || occupied.some(o => overlaps(o, rect)) || rows.some(s => hitsSegment(rect, s))) {
                continue;
            }
            // Fades in on its new place instead of sliding in from the old one
            if (placed.opacity < 0.05) {
                placed.offset = { ...c };
            }
            placed.wanted = c;
            placed.candidate = index;
            placed.visible = true;
            occupied.push(rect);
            break;
        }
    }
}

/** Moves boxes that overlap away from each other, along the shortest way, inside the view */
export function separateBoxes(boxes: (Point & { width: number; height: number })[], size: { width: number; height: number }) {
    const gap = 5;
    for (let round = 0; round < 12; round++) {
        for (const [index, a] of boxes.entries()) {
            for (const b of boxes.slice(index + 1)) {
                const overlapX = (a.width + b.width) / 2 + gap - Math.abs(a.x - b.x);
                const overlapY = (a.height + b.height) / 2 + gap - Math.abs(a.y - b.y);
                if (overlapX <= 0 || overlapY <= 0) {
                    continue;
                }
                // Next to each other they can be wider than the view, then they go above each other
                if (overlapY <= overlapX || round > 5) {
                    const direction = a.y <= b.y ? 1 : -1;
                    a.y -= direction * overlapY / 2;
                    b.y += direction * overlapY / 2;
                } else {
                    const direction = a.x <= b.x ? 1 : -1;
                    a.x -= direction * overlapX / 2;
                    b.x += direction * overlapX / 2;
                }
            }
        }
        for (const box of boxes) {
            box.x = Math.max(box.width / 2 + 4, Math.min(size.width - box.width / 2 - 4, box.x));
            box.y = Math.max(box.height / 2 + 4, Math.min(size.height - box.height / 2 - 4, box.y));
        }
    }
}

export type ZoneName = { width: number; height: number; seats: Point[]; /** The seats stand around a table, so the name belongs in the middle, even when it covers some of them */ hasTable?: boolean };

/** Not with Math.hypot, which is a lot slower */
function getLength(x: number, y: number) {
    return Math.sqrt(x * x + y * y);
}

function getDistance({ left, right, top, bottom }: Rect, p: Point) {
    return getLength(Math.max(left - p.x, 0, p.x - right), Math.max(top - p.y, 0, p.y - bottom));
}

type Cluster = { bounds: Rect; points: Point[] };

/** Points that are close together, so most of them can be skipped when only the ones around a place matter. A hall has thousands of seats. */
function createClusters(points: Point[]): Cluster[] {
    const size = 60;
    const cells = new Map<string, Point[]>();
    for (const p of points) {
        const key = Math.floor(p.x / size) + '/' + Math.floor(p.y / size);
        const cell = cells.get(key);
        if (cell) {
            cell.push(p);
        } else {
            cells.set(key, [p]);
        }
    }
    return [...cells.values()].map(cell => ({ bounds: getBoundingRect(cell), points: cell }));
}

function getClusterDistance(a: Rect, b: Rect) {
    return getLength(Math.max(a.left - b.right, 0, b.left - a.right), Math.max(a.top - b.bottom, 0, b.top - a.bottom));
}

/** The distance to the closest point */
function getNearestDistance(rect: Rect, clusters: Cluster[]) {
    let nearest = Infinity;
    for (const { bounds, points } of clusters) {
        if (getClusterDistance(rect, bounds) >= nearest) {
            continue;
        }
        for (const p of points) {
            nearest = Math.min(nearest, getDistance(rect, p));
        }
    }
    return nearest;
}

function countWithin(rect: Rect, clusters: Cluster[], distance: number) {
    let count = 0;
    for (const { bounds, points } of clusters) {
        if (getClusterDistance(rect, bounds) < distance) {
            count += points.filter(p => getDistance(rect, p) < distance).length;
        }
    }
    return count;
}

/**
 * Places the names of the zones next to their seats, as close as possible and without covering seats of any zone and preferably not a wall. `covered` is the
 * number of seats behind a name that has no free place. Everything is in pixels on the screen.
 */
export function placeZoneNames(names: ZoneName[], seatRadius: number, taken: Rect[], walls: Point[][], view: Rect): (Point & { covered: number })[] {
    const occupied = [...taken];
    const result = new Map<ZoneName, Point & { covered: number }>();
    const margin = seatRadius + 2;
    const clusters = new Map(names.map(name => [name, createClusters(name.seats)]));
    const wallClusters = createClusters(walls.flatMap(wall => wall.slice(1).flatMap((to, i) => {
        const from = wall[i];
        const count = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 10);
        return Array.from({ length: count + 1 }, (_, step) => ({ x: from.x + (to.x - from.x) * step / count, y: from.y + (to.y - from.y) * step / count }));
    })));

    // A small zone has less room around it
    for (const name of [...names].sort((a, b) => a.seats.length - b.seats.length)) {
        const seats = clusters.get(name)!;
        const others = names.filter(n => n !== name).flatMap(n => clusters.get(n)!);
        const { left, right, top, bottom } = getBoundingRect(name.seats);
        const middle = { x: (left + right) / 2, y: (top + bottom) / 2 };
        const furthest = Math.hypot(right - left, bottom - top) / 2 + name.width + 40;
        const getRect = (direction: number, distance: number): Rect => {
            const x = Math.max(view.left + name.width / 2, Math.min(view.right - name.width / 2, middle.x + Math.cos(direction) * distance));
            const y = Math.max(view.top + name.height / 2, Math.min(view.bottom - name.height / 2, middle.y + Math.sin(direction) * distance));
            return { left: x - name.width / 2, right: x + name.width / 2, top: y - name.height / 2, bottom: y + name.height / 2 };
        };

        // Tables stand close together and look the same
        const clearance = name.hasTable ? 12 : 2;

        // A wall or a few seats behind a name are less confusing than a name far away from its zone
        let best: { rect: Rect; cost: number; covered: number } | null = null;
        const onTable = getRect(0, 0);
        // Around a small table it would hide most of the seats
        if (name.hasTable && countWithin(onTable, seats, 1) <= name.seats.length / 3 && !occupied.some(o => overlaps(o, onTable))) {
            best = { rect: onTable, cost: 0, covered: countWithin(onTable, seats, margin) };
        }
        for (let i = 0; i < 24 && best?.cost !== 0; i++) {
            // Further away it only becomes worse
            for (let distance = 0; distance <= furthest && (!best || 0.15 * distance < best.cost); distance += 4) {
                const rect = getRect(i / 12 * Math.PI, distance);
                if (occupied.some(o => overlaps(o, rect))) {
                    continue;
                }
                const own = getNearestDistance(rect, seats);
                const minimumCost = 3 * own + 0.15 * distance;
                if (best && minimumCost >= best.cost) {
                    continue;
                }
                const coveredOwn = countWithin(rect, seats, margin);
                const coveredOthers = countWithin(rect, others, margin);
                const covered = coveredOwn + coveredOthers;
                const other = getNearestDistance(rect, others);
                const crossesWall = countWithin(rect, wallClusters, 5) > 0;
                // Closer to another zone it looks like the name of that one
                const cost = minimumCost + (other < own + clearance ? 90 + 6 * (own + clearance - other) : 0) + (crossesWall ? 40 : 0) + coveredOwn * 70 + coveredOthers * 150;
                if (!best || cost < best.cost) {
                    best = { rect, cost, covered };
                }
                if (!covered && !crossesWall) {
                    break;
                }
            }
        }
        const { rect, covered } = best ?? { rect: getRect(0, 0), covered: name.seats.length };
        occupied.push({ left: rect.left - 4, right: rect.right + 4, top: rect.top - 4, bottom: rect.bottom + 4 });
        result.set(name, { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2, covered });
    }
    return names.map(n => result.get(n)!);
}
