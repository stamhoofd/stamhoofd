import type { SeatingMasterplanElement, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection } from '@stamhoofd/structures';
import { isFullCircle, SeatingMasterplan, SeatingMasterplanZone, seatingGridSize } from '@stamhoofd/structures';

import type { Point } from './camera.ts';
import { rotate } from './camera.ts';

/** Normal width of a seat, with the narrow gap to the next one. A zone that is drawn over a picture can have other sizes. */
export const usualColumn = 30;

/** The width of a seat without the gap to the next one */
function getSeatWidth(column: number, seatGap: number) {
    return column / (1 + seatGap / 100);
}

const usualShape = SeatingMasterplanZone.create({ sectionId: '' });
export const seatSize = getSeatWidth(usualColumn, usualShape.seatGap);

/** Space around the seats in the colored area of a zone. Has room for the letters of the rows. */
export const areaMargin = 24;

/** From one row to the next */
export const usualRow = 55.8;
/** Rows further apart do not look like one zone anymore */
const maximumRow = 99;
/** A seat never takes more of the distance between two rows */
const maximumDepthShare = 0.93;
/** At a table there has to be room for that table between the rows: half as deep as a seat, with a gap on both sides */
const maximumDepthShareAtTable = 0.53;
/** Between a table and the seats around it, as a part of the depth of a seat */
const tableGapShare = 0.19;
/** Smaller seats are not visible anymore */
const minimumColumn = 5;

/** The distances between the seats and rows of a zone, and the size of a seat */
export type SeatGrid = { column: number; row: number; width: number; depth: number };

/** The middle, size and rotation (in degrees) of anything on the masterplan */
export type Box = Point & { width: number; height: number; rotation: number };

export function toRadians(degrees: number) {
    return degrees / 180 * Math.PI;
}

export function toDegrees(radians: number) {
    return radians / Math.PI * 180;
}

// -- Curved rows

/** The smallest table, with a seat on both sides */
const minimumRadius = 14;
/** The rows of a curved zone that is drawn in a box do not start closer to the middle of the circle */
const usualMinimumRadius = 1.6 * seatingGridSize;

export type ZoneShape = { width: number; height: number; radius: number | null; skew: number; seatGap: number; hasTable?: boolean };

/** Rows that are not a full circle stay a little shorter, so they do not become one while resizing */
const maximumOpenCurve = 2 * Math.PI - 0.02;

/** Makes the rows and their circle larger or smaller, and keeps the part of the circle */
function scaleCurve(zone: ZoneShape, factor: number) {
    const isFull = isFullCircle(zone);
    zone.width *= factor;
    if (zone.radius !== null) {
        zone.radius *= factor;
        zone.width = isFull ? 2 * Math.PI * zone.radius : zone.width;
    }
}

/** From a straight row to its place on the circle. Rows further back are on a larger circle, with the same distances. */
export function bend(p: Point, radius: number | null): Point & { angle: number } {
    if (radius === null) {
        return { ...p, angle: 0 };
    }
    const distance = radius + p.y;
    const angle = p.x / distance;
    return { x: distance * Math.sin(angle), y: distance * Math.cos(angle) - radius, angle: -angle };
}

/** From a zone with straight rows below each other to its real shape */
export function getPlace(p: Point, { radius, skew }: { radius: number | null; skew: number }): Point & { angle: number } {
    return radius === null ? { x: p.x + p.y * Math.tan(toRadians(skew)), y: p.y, angle: 0 } : bend(p, radius);
}

/** Which part of the circle the rows take, in degrees */
export function getCurve({ width, radius }: ZoneShape) {
    return radius === null ? 0 : toDegrees(width / radius);
}

/** Bends the rows around the middle of the front edge, which stays where it is */
export function setCurve(zone: ZoneShape, degrees: number) {
    zone.skew = degrees < 1 ? zone.skew : 0;
    zone.radius = degrees < 1 ? null : Math.max(minimumRadius, zone.width / toRadians(Math.min(360, degrees)));
    if (degrees >= 360) {
        zone.width = 2 * Math.PI * zone.radius!;
    }
}

/** How long a row can be at this distance behind the front edge */
function getAvailableWidth({ width, radius }: ZoneShape, y: number) {
    return width * (radius === null ? 1 : (radius + y) / radius);
}

/** Bends the zone so it fits in the box: the ends of the rows in the front corners, and the middle of the last row at the back */
export function fitCurve(zone: SeatingMasterplanZone, box: Box, degrees: number) {
    const half = toRadians(Math.min(360, degrees)) / 2;
    const isWide = degrees > 180;
    const back = isWide ? Math.min(box.width / 2, box.height / (1 - Math.cos(half))) : box.width / 2 / Math.sin(half);
    // Room for at least one row, also when the box is too low for a curve like this
    const front = isWide
        ? Math.max(minimumRadius, Math.min(back - seatSize, back / 3))
        : Math.max(usualMinimumRadius, Math.min(back - seatSize, (back - box.height) / Math.max(0.001, Math.cos(half))));
    zone.skew = 0;
    zone.radius = front;
    zone.width = zone.radius * 2 * half;
    zone.height = Math.max(seatSize, back - front);
    placeZone(zone, { ...box, rotation: box.rotation });
}

/** The box around the zone, along its sides, and the middle of that box seen from the middle of the front edge */
function getZoneBounds({ width, height, radius, skew }: ZoneShape) {
    if (radius === null) {
        const angle = toRadians(skew);
        const middle = height / 2;
        return { width: width * Math.cos(angle), height: height / Math.cos(angle) + width * Math.abs(Math.sin(angle)), middle: getPlace({ x: 0, y: middle }, { radius, skew }) };
    }
    const half = width / radius / 2;
    const bottom = height;
    const back = radius + height;
    // Around more than half of the circle, the ends of the last row are at the front
    const isWide = half > Math.PI / 2;
    const top = (isWide ? back : radius) * Math.cos(half) - radius;
    return { width: 2 * back * (isWide ? 1 : Math.sin(half)), height: bottom - top, middle: { x: 0, y: (top + bottom) / 2 } };
}

/** The space the zone takes when its rows are horizontal, seen from the middle of the front edge */
export function getZoneExtent(zone: ZoneShape) {
    const outline = getZoneOutline(zone);
    const xs = outline.map(p => p.x);
    const ys = outline.map(p => p.y);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

/** The opposite of getZoneBounds: the size along the rows. The circle stays the same. */
function getSizeFromBounds(bounds: { width: number; height: number }, { width, radius, skew }: ZoneShape) {
    if (radius === null) {
        const angle = toRadians(skew);
        const length = bounds.width / Math.cos(angle);
        return { width: length, height: (bounds.height - length * Math.abs(Math.sin(angle))) * Math.cos(angle) };
    }
    if (width / radius > Math.PI + 0.001) {
        const back = bounds.width / 2;
        return { width: 2 * radius * Math.acos(clamp(1 - bounds.height / back, -1, 0)), height: back - radius };
    }
    const front = radius;
    const getWidth = (half: number) => 2 * (bounds.height + front * Math.cos(half)) * Math.sin(half);

    // Around more than about a quarter of the circle on both sides, a zone becomes narrower again when it gets longer
    const widest = findZero(half => bounds.height * Math.cos(half) + front * Math.cos(2 * half), 0, Math.PI / 2);
    const half = width / radius / 2 <= widest
        ? findZero(half => bounds.width - getWidth(half), 0, widest)
        : findZero(half => getWidth(half) - bounds.width, widest, Math.PI / 2);
    return { width: 2 * radius * half, height: bounds.height - front * (1 - Math.cos(half)) };
}

/** Where a function that goes down passes zero */
function findZero(at: (value: number) => number, low: number, high: number) {
    for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2;
        if (at(middle) > 0) {
            low = middle;
        } else {
            high = middle;
        }
    }
    return low;
}

/** A zone is placed by the middle of its front edge, a box by its middle. The box has the direction of the sides of the zone. */
export function getZoneBox(zone: SeatingMasterplanZone): Box {
    const { width, height, middle } = getZoneBounds(zone);
    const p = rotate(middle, toRadians(zone.rotation));
    return { x: zone.x + p.x, y: zone.y + p.y, width, height, rotation: zone.rotation - zone.skew };
}

/** Halfway the rows, also when they are curved. In the middle of the circle when they go around most of it. */
export function getZoneMiddle(zone: SeatingMasterplanZone): Point {
    if (getCurve(zone) > 180) {
        return getCircleCenter(zone)!;
    }
    const p = rotate(getPlace({ x: 0, y: zone.height / 2 }, zone), toRadians(zone.rotation));
    return { x: zone.x + p.x, y: zone.y + p.y };
}

/** Moves or turns the zone. Its size only changes in resizeZone. */
export function placeZone(zone: SeatingMasterplanZone, box: Point & { rotation: number }) {
    zone.rotation = box.rotation + zone.skew;
    const p = rotate(getZoneBounds(zone).middle, toRadians(zone.rotation));
    zone.x = box.x - p.x;
    zone.y = box.y - p.y;
}

/** The stage is below the zone on the plan, so its first row is at the bottom */
export function isUpsideDown(zone: { rotation: number }) {
    return Math.cos(toRadians(zone.rotation)) < -0.01;
}

/** The rotation with which a new zone looks at the stage: a zone beside it is turned sideways, others look up or down */
export function getRotationToward(box: Box, target: Box) {
    const beside = Math.abs(target.x - box.x) >= (target.width + box.width) / 2;
    const overlap = Math.min(target.y + target.height / 2, box.y + box.height / 2) - Math.max(target.y - target.height / 2, box.y - box.height / 2);
    // A zone can be much higher than the stage
    const isCentered = overlap > target.height / 2 && Math.abs(target.x - box.x) > Math.abs(target.y - box.y);
    if (beside && (overlap > box.height / 2 || isCentered)) {
        return target.x > box.x ? 90 : -90;
    }
    return target.y > box.y ? 180 : 0;
}

export function scaleZone(original: SeatingMasterplanZone, factor: number) {
    const zone = original.clone();
    const box = getZoneBox(zone);
    zone.width *= factor;
    zone.height *= factor;
    zone.radius = zone.radius === null ? null : zone.radius * factor;
    placeZone(zone, { ...box, x: box.x * factor, y: box.y * factor });
    return zone;
}

/** How much larger a zone has to be drawn, so its seats have their normal size */
export function getNormalScale(section: SeatingPlanSection, zone: ZoneShape) {
    if (isFullCircle(zone)) {
        // Around a table the seats stand further apart, so only their own width is always the same
        return getSeatWidth(usualColumn, zone.seatGap) / getSeatGrid(section, zone).width;
    }
    return usualColumn / getSeatGrid(section, zone).column;
}

/** Makes the whole plan larger or smaller, with the seats */
export function scaleMasterplan({ zones, elements }: SeatingMasterplan, factor: number) {
    return SeatingMasterplan.create({
        zones: zones.map(z => scaleZone(z, factor)),
        elements: elements.map((original) => {
            const element = original.clone();
            for (const key of ['x', 'y', 'width', 'height', 'lineWidth'] as const) {
                element[key] *= factor;
            }
            for (const point of element.points) {
                point.x *= factor;
                point.y *= factor;
            }
            return element;
        }),
    });
}

/** Mirrors the zone in its own place. The numbers of the seats move along. */
export function mirrorZone(zone: SeatingMasterplanZone, section: SeatingPlanSection, direction: 'horizontal' | 'vertical') {
    const box = getZoneBox(zone);
    zone.skew = -zone.skew;
    placeZone(zone, { ...box, rotation: direction === 'horizontal' ? -box.rotation : 180 - box.rotation });
    section.rows.forEach(r => r.seats.reverse());
}

const maximumSkew = 50;

/** Slants the rows. The zone keeps the direction of its sides and its size between them, and its left side stays where it is. */
export function setSkew(zone: SeatingMasterplanZone, degrees: number) {
    const before = getZoneBox(zone);
    const from = toRadians(zone.skew);
    const skew = Math.max(-maximumSkew, Math.min(maximumSkew, degrees));
    const to = toRadians(skew);
    zone.radius = null;
    zone.skew = skew;
    zone.width *= Math.cos(from) / Math.cos(to);
    zone.height *= Math.cos(to) / Math.cos(from);
    const move = rotate({ x: 0, y: before.width / 2 * (Math.tan(to) - Math.tan(from)) }, toRadians(before.rotation));
    placeZone(zone, { x: before.x + move.x, y: before.y + move.y, rotation: before.rotation });
}

/** Slants the rows by pulling the middle of the right side to this point of the masterplan */
export function pullSkew(zone: SeatingMasterplanZone, pointer: Point) {
    const box = getZoneBox(zone);
    const y = rotate({ x: pointer.x - box.x, y: pointer.y - box.y }, -toRadians(box.rotation)).y;
    const left = -box.width / 2 * Math.tan(toRadians(zone.skew));
    const angle = Math.round(toDegrees(Math.atan2(y - left, box.width)));
    setSkew(zone, Math.abs(angle) < 3 ? 0 : angle);
}

/** The middle of the right side, where the rows can be pulled */
export function getSideMiddle(zone: SeatingMasterplanZone): Point {
    const box = getZoneBox(zone);
    const p = rotate({ x: box.width / 2, y: box.width / 2 * Math.tan(toRadians(zone.skew)) }, toRadians(box.rotation));
    return { x: box.x + p.x, y: box.y + p.y };
}

/** Resizes around a point of its box that stays where it is: (-1, -1) is the top left corner */
export function resizeZone(zone: SeatingMasterplanZone, section: SeatingPlanSection, size: { width: number; height: number }, fixed: Point = { x: 0, y: 0 }) {
    const before = getZoneBox(zone);
    if (isFullCircle(zone)) {
        // Stays a circle, with seats that are still visible
        const factor = Math.max(minimumColumn / getSeatGrid(section, zone).width, Math.min(size.width, size.height) / before.width);
        scaleCurve(zone, factor);
        // First, because the seats of a single row are never wider than the zone is high
        zone.height *= factor;
        zone.height = clampHeight(section, zone, zone.height);
    } else {
        const next = getSizeFromBounds(size, zone);
        zone.width = Math.max(getWidth(section, minimumColumn, zone), next.width);
        zone.radius = zone.radius === null ? null : Math.max(zone.radius, zone.width / maximumOpenCurve);
        zone.height = clampHeight(section, zone, next.height);
    }
    const after = getZoneBounds(zone);
    const move = rotate({ x: fixed.x * (before.width - after.width) / 2, y: fixed.y * (before.height - after.height) / 2 }, toRadians(before.rotation));
    placeZone(zone, { x: before.x + move.x, y: before.y + move.y, rotation: before.rotation });
}

/** The middle of the circle of a zone with curved rows */
export function getCircleCenter(zone: SeatingMasterplanZone): Point | null {
    if (zone.radius === null) {
        return null;
    }
    const p = rotate({ x: 0, y: -zone.radius }, toRadians(zone.rotation));
    return { x: zone.x + p.x, y: zone.y + p.y };
}

/** Turns and bends the zone, so its rows are part of a circle around this point. The middle of the front edge stays where it is. */
export function curveAround(zone: SeatingMasterplanZone, center: Point) {
    zone.skew = 0;
    zone.rotation = toDegrees(Math.atan2(center.y - zone.y, center.x - zone.x)) + 90;
    zone.radius = Math.max(minimumRadius, zone.width / Math.PI, Math.hypot(center.x - zone.x, center.y - zone.y));
}

/**
 * Curves the rows by pulling the middle of the back edge to `y`, seen from the middle of the front edge. The corners at the
 * back stay at the same height.
 */
export function pullCurve(zone: SeatingMasterplanZone, y: number) {
    const getSagitta = (shape: ZoneShape) => shape.radius === null ? 0 : (shape.radius + shape.height) * (1 - Math.cos(shape.width / shape.radius / 2));
    const { width, height } = zone;
    const wanted = y - height + getSagitta(zone);
    const before = getSagitta(zone);

    const curvature = findZero(curvature => wanted - getSagitta({ ...zone, width, height, radius: 1 / curvature, skew: 0 }), 0, Math.min(Math.PI / width, 1 / minimumRadius));
    setCurve(zone, Math.round(toDegrees(width * curvature)));
    const move = rotate({ x: 0, y: getSagitta(zone) - before }, toRadians(zone.rotation));
    zone.x += move.x;
    zone.y += move.y;
}

export function getElementBox(element: SeatingMasterplanElement): Box {
    const { x, y, width, height, rotation, skew } = element;
    return { x, y, width, height: height + width * Math.abs(Math.tan(toRadians(skew))), rotation };
}

function getRowColumns(row: SeatingPlanRow) {
    return row.seats.reduce((sum, s) => sum + s.blockWidth / 2, 0);
}

/** The part of a column that is the gap to the next seat */
function getGapShare(seatGap: number) {
    return 1 - getSeatWidth(1, seatGap);
}

/** The width with which the seats have this size. In a curved zone every row has its own length, so one of them decides. */
function getWidth(section: SeatingPlanSection, column: number, { radius, seatGap }: Pick<ZoneShape, 'radius' | 'seatGap'>, row = usualRow, depth = seatSize) {
    // There is no gap after the last seat
    const gapShare = getGapShare(seatGap);
    return Math.max(column * (1 - gapShare), ...section.rows.map((r, index) => (getRowColumns(r) - gapShare) * column * (radius === null ? 1 : radius / (radius + depth / 2 + index * row))));
}

function getDepthShare({ hasTable }: ZoneShape) {
    return hasTable ? maximumDepthShareAtTable : maximumDepthShare;
}

/** The rows never overlap. The height of a single row is the size of its seats. */
function clampHeight(section: SeatingPlanSection, zone: ZoneShape, height: number) {
    const rows = section.rows.length;
    const { width } = getSeatGrid(section, zone);
    const depthShare = getDepthShare(zone);
    if (!rows) {
        return Math.max(minimumColumn, height);
    }
    return rows === 1 ? clamp(height, 0.5 * width, 1.2 * width) : Math.max(height, 0.5 * width * (rows - 1 + depthShare) / depthShare);
}

function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, value));
}

/** The seats fill the whole zone: its width decides how large they are, and its height how far the rows are apart */
export function getSeatGrid(section: SeatingPlanSection, zone: ZoneShape): SeatGrid {
    const rows = section.rows.length;
    const columns = section.rows.map(getRowColumns);
    // An aisle with only a narrow empty place has no room for a seat
    const gapShare = getGapShare(zone.seatGap);
    const hasRoom = (count: number) => count > gapShare;
    const isFull = isFullCircle(zone);
    const depthShare = getDepthShare(zone);
    // Around a whole circle there is a gap between the last and the first seat too
    const getLength = (count: number) => isFull ? count : count - gapShare;
    // The front of a seat is closer to the middle of the circle, where there is less room
    const getFrontColumn = (column: number, depth: number) => {
        const angle = column / (zone.radius! + depth / 2);
        return angle < Math.PI ? Math.min(column, 2 * zone.radius! * Math.tan(angle / 2)) : column;
    };
    if (!columns.some(hasRoom)) {
        return { column: usualColumn, row: usualRow, width: seatSize, depth: seatSize };
    }
    const getGrid = (depth: number) => {
        const row = rows > 1 ? (zone.height - depth) / (rows - 1) : 2 * depth;
        const column = Math.min(...columns.flatMap((count, index) => hasRoom(count) ? [getAvailableWidth(zone, depth / 2 + index * row) / getLength(count)] : []));
        const available = getSeatWidth(isFull ? getFrontColumn(column, depth) : column, zone.seatGap);
        // Two seats at a small table do not become as wide as half of the circle
        const width = isFull && rows === 1 ? Math.min(available, zone.height) : available;
        // Square, unless the rows are closer together
        const wanted = rows > 1 ? Math.min(width, zone.height * depthShare / (rows - 1 + depthShare)) : Math.min(1.2 * width, zone.height);
        return { column, row, width, depth: wanted };
    };
    // In a curved zone the length of the first row depends on how deep the seats are
    const { depth } = getGrid(getGrid(0).depth);
    return { ...getGrid(depth), depth };
}

/** Gives the seats another size without changing the distance between the rows, unless they would overlap */
export function setColumn(zone: SeatingMasterplanZone, section: SeatingPlanSection, column: number) {
    // The size of the seats also changes which row of a curved zone decides
    for (let i = 0; i < 3; i++) {
        scaleCurve(zone, column / getSeatGrid(section, zone).column);
    }
    zone.height = clampHeight(section, zone, zone.height);
}

/** The radius of a full circle in which the seats have their normal size. They stand closest together at their front. */
function getUsualRadius(section: SeatingPlanSection, row = usualRow) {
    return Math.max(minimumRadius, ...section.rows.map((r, index) => {
        const columns = getRowColumns(r);
        return columns > 2 ? usualColumn / 2 / Math.tan(Math.PI / columns) - index * row : 0;
    }));
}

/** Gives the seats their normal size, without changing the distance between the rows */
export function setNormalSize(zone: SeatingMasterplanZone, section: SeatingPlanSection) {
    if (!isFullCircle(zone)) {
        setColumn(zone, section, usualColumn);
        return;
    }
    scaleCurve(zone, getUsualRadius(section) / zone.radius!);
    zone.height = clampHeight(section, zone, zone.height);
}

/** Keeps the size and distances of the seats after a change in the rows, so only the edge of the zone moves */
export function keepSeatSize(zone: SeatingMasterplanZone, before: SeatingPlanSection, after: SeatingPlanSection) {
    if (!before.rows.some(r => getRowColumns(r) > 0) || !after.rows.some(r => getRowColumns(r) > 0)) {
        return;
    }
    const { column, row, depth } = getSeatGrid(before, zone);
    if (isFullCircle(zone)) {
        scaleCurve(zone, getUsualRadius(after, row) / getUsualRadius(before, row));
    } else {
        zone.width = getWidth(after, column, zone, row, depth);
        // The rows never go around more than the whole circle
        zone.radius = zone.radius === null ? null : Math.max(zone.radius, zone.width / maximumOpenCurve);
    }
    zone.height = depth + (after.rows.length - 1) * row;
}

export function getUsualZoneSize(section: SeatingPlanSection) {
    return { width: getWidth(section, usualColumn, usualShape), height: seatSize + (Math.max(1, section.rows.length) - 1) * usualRow };
}

/** The height with rows at this distance, or the nearest one that looks normal */
export function getNormalHeight(section: SeatingPlanSection, height: number) {
    const others = Math.max(1, section.rows.length) - 1;
    return clamp(height, seatSize + others * usualColumn, seatSize + others * maximumRow);
}

/** How many seats fit in every row of the zone, from front to back, at the usual size */
export function getCapacity(zone: ZoneShape, row = usualRow): number[] {
    // Somebody who draws over a picture is never exact, so the nearest number
    const rows = Math.max(1, Math.round((zone.height - seatSize) / row) + 1);
    return Array.from({ length: rows }, (_, index) => Math.round(getAvailableWidth(zone, seatSize / 2 + index * row) / usualColumn));
}

// -- Seats and outlines, around the middle of the front edge and not turned

/** The middle of a seat. `straight` is its place before the rows are curved or slanted, and `angle` how far it is turned by that (in radians). */
export type LocalSeat = Point & { row: SeatingPlanRow; seat: SeatingPlanSeat; width: number; height: number; angle: number; straight: Point };

/** Long numbers become smaller, so every seat keeps its size */
export function getNumberScale(label: string) {
    return Math.min(1, 3 / label.length);
}

/**
 * The corners of a seat: round at its back and almost square at the front, so you see where the stage is. In the order of
 * roundRect and CSS: top left, top right, bottom right, bottom left, with the front at the top.
 */
export function getSeatCorners(width: number, height: number): [number, number, number, number] {
    const smallest = Math.min(width, height);
    const front = smallest * 0.12;
    const back = Math.min(width * 0.42, height * 0.6);
    return [front, front, back, back];
}

/** The same shape as an SVG path around its middle, turned by this angle (in radians) */
export function getSeatPath({ x, y, width, height, angle }: Pick<LocalSeat, 'x' | 'y' | 'width' | 'height' | 'angle'>) {
    const [front, , back] = getSeatCorners(width, height);
    const [w, h] = [width / 2, height / 2];
    const at = (localX: number, localY: number) => {
        const p = rotate({ x: localX, y: localY }, angle);
        return `${(x + p.x).toFixed(2)} ${(y + p.y).toFixed(2)}`;
    };
    const corner = (radius: number, localX: number, localY: number) => `A${radius.toFixed(2)} ${radius.toFixed(2)} 0 0 1 ${at(localX, localY)}`;
    return `M${at(-w + front, -h)}L${at(w - front, -h)}${corner(front, w, -h + front)}L${at(w, h - back)}${corner(back, w - back, h)}L${at(-w + back, h)}${corner(back, -w, h - back)}L${at(-w, -h + front)}${corner(front, -w + front, -h)}Z`;
}

/** Of two rows at a table the first one looks to the back, so they look at each other */
export function looksBack(section: SeatingPlanSection, { hasTable }: Pick<ZoneShape, 'hasTable'>, index: number) {
    return !!hasTable && index % 2 === 0 && index + 1 < section.rows.length;
}

/** Does not touch the positions that are cached on the seats themselves, which the seat editor uses */
export function getLocalSeats(section: SeatingPlanSection, zone: ZoneShape): LocalSeat[] {
    const { column, row: distance, width: seatWidth, depth } = getSeatGrid(section, zone);
    const gap = column - seatWidth;
    const longest = Math.max(0, ...section.rows.map(getRowColumns)) * column;
    const seats: LocalSeat[] = [];

    for (const [index, row] of section.rows.entries()) {
        const turn = looksBack(section, zone, index) ? Math.PI : 0;
        const length = getRowColumns(row) * column;
        const grow = row.getGrow();
        let x = -(grow > 0 ? longest : length) / 2;
        for (const seat of row.seats) {
            const width = seat.blockWidth / 2 * column + (grow > 0 ? seat.grow * (longest - length) / grow : 0);
            if (seat.isValidSeat) {
                const straight = { x: x + width / 2, y: depth / 2 + index * distance };
                const place = getPlace(straight, zone);
                seats.push({ row, seat, straight, ...place, angle: place.angle + turn, width: width - gap, height: depth });
            }
            x += width;
        }
    }
    return seats;
}

/** The space the seats take when the rows are horizontal, seen from the middle of the front edge */
export function getSeatsExtent(section: SeatingPlanSection, zone: ZoneShape) {
    const corners = getLocalSeats(section, zone).flatMap(({ x, y, width, height, angle }) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sideX, sideY]) => {
        const p = rotate({ x: sideX * width / 2, y: sideY * height / 2 }, angle);
        return { x: x + p.x, y: y + p.y };
    }));
    const xs = corners.map(p => p.x);
    const ys = corners.map(p => p.y);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

/** Curved rows in a box: the seats reach every side of it, also when the front row is shorter than the last one */
export function fitCurvedSeats(zone: SeatingMasterplanZone, section: SeatingPlanSection, box: Box) {
    // The size of the seats, the circle and the distance between the rows change each other a little
    for (let i = 0; i < 12; i++) {
        const { left, right, top, bottom } = getSeatsExtent(section, zone);
        // A circle is as wide as it is high
        const isWide = getCurve(zone) > 180;
        const factor = isWide ? Math.min(box.width / (right - left), box.height / (bottom - top)) : box.width / (right - left);
        scaleCurve(zone, factor);
        zone.height = isWide ? zone.height * factor : zone.height + box.height - (bottom - top);
        zone.height = clampHeight(section, zone, zone.height);
    }
    const { left, right, top, bottom } = getSeatsExtent(section, zone);
    const p = rotate({ x: (left + right) / 2, y: (top + bottom) / 2 }, toRadians(zone.rotation));
    zone.x = box.x - p.x;
    zone.y = box.y - p.y;
}

/** A curved line as short straight ones, along the rows from `from` to `to` (angles) at this distance from the middle of the circle */
function getArc(radius: number, distance: number, from: number, to: number): Point[] {
    // A small circle still has to look round
    const steps = Math.max(1, Math.round(Math.abs(to - from) * Math.max(distance / 45, 8 / Math.PI)));
    return Array.from({ length: steps + 1 }, (_, i) => bend({ x: (from + (to - from) * i / steps) * distance, y: distance - radius }, radius));
}

function getCircle(radius: number, distance: number): Point[] {
    const count = 48;
    return Array.from({ length: count }, (_, i) => bend({ x: (i / count * 2 - 1) * Math.PI * distance, y: distance - radius }, radius));
}

/** The edge of the zone itself, also without seats */
export function getZoneOutline(zone: ZoneShape): Point[] {
    const { width, height, radius } = zone;
    if (radius === null) {
        return [{ x: -width / 2, y: 0 }, { x: width / 2, y: 0 }, { x: width / 2, y: height }, { x: -width / 2, y: height }].map(p => getPlace(p, zone));
    }
    if (isFullCircle(zone)) {
        return getCircle(radius, radius + height);
    }
    const half = width / radius / 2;
    return [...getArc(radius, radius, -half, half), ...getArc(radius, radius + height, half, -half)];
}

/** The highest line over these points, from the first to the last one */
function getEnvelope(points: Point[]): Point[] {
    const line: Point[] = [];
    for (const p of points) {
        while (line.length > 1) {
            const [a, b] = line.slice(-2);
            if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < 0) {
                break;
            }
            line.pop();
        }
        line.push(p);
    }
    return line;
}

/** A letter stands next to its own row. Only for a smaller difference than this (in seats) it lines up with the row before or after it. */
const maximumLabelGap = 0.6;

/**
 * Where the rows end on both sides, for their letters. The letters stand on one straight line next to the longest rows, also when
 * the rows do not have the same length. In a straight zone: use getPlace for the real place.
 */
export function getRowEnds(section: SeatingPlanSection, zone: ZoneShape): Map<SeatingPlanRow, { left: Point; right: Point }> {
    const { column } = getSeatGrid(section, zone);
    const rows = new Map<SeatingPlanRow, LocalSeat[]>();
    for (const seat of getLocalSeats(section, zone)) {
        rows.set(seat.row, [...(rows.get(seat.row) ?? []), seat]);
    }
    // Along the rows of a curved zone, the line between two blocks is an angle
    const getUnit = (y: number) => zone.radius === null ? 1 : zone.radius + y;
    const getSide = (direction: 1 | -1) => {
        const ends = [...rows].map(([row, seats]) => {
            const { y } = seats[0].straight;
            return { row, x: y, y: Math.max(...seats.map(s => direction * s.straight.x + s.width / 2)) / getUnit(y) };
        });
        // From front to back, so rows that shift by half a seat every time get their letters straight below each other
        const sorted = ends.sort((e, f) => e.x - f.x);
        return new Map(sorted.map(({ row, x, y }, index) => {
            const near = sorted.slice(Math.max(0, index - 1), index + 2).map(e => e.y).filter(other => (other - y) * getUnit(x) <= maximumLabelGap * column);
            return [row, { x: direction * Math.max(...near) * getUnit(x), y: x }];
        }));
    };
    const [left, right] = [getSide(-1), getSide(1)];
    return new Map([...rows.keys()].map(row => [row, { left: left.get(row)!, right: right.get(row)! }]));
}

/** The edge around the seats of a zone, with the same margin on every side */
export function getSeatsOutline(section: SeatingPlanSection, zone: ZoneShape): Point[] {
    const seats = getLocalSeats(section, zone);
    if (!seats.length) {
        return getZoneOutline(zone);
    }
    const front = Math.min(...seats.map(s => s.straight.y)) - seats[0].height / 2 - areaMargin;
    const back = Math.max(...seats.map(s => s.straight.y)) + seats[0].height / 2 + areaMargin;
    const { radius } = zone;

    // How far every row goes to both sides: a distance for straight rows, an angle for curved ones
    const getSide = (direction: 1 | -1) => {
        const ends = new Map<number, number>();
        for (const s of seats) {
            const end = (direction * s.straight.x + s.width / 2 + areaMargin) / (radius === null ? 1 : radius + s.straight.y);
            ends.set(s.straight.y, Math.max(ends.get(s.straight.y) ?? -Infinity, end));
        }
        const all = [...ends.values()];
        const widest = Math.max(...all);
        // Rows of a whole number of seats never end on exactly the same line
        if ((widest - Math.min(...all)) * (radius === null ? 1 : radius + back) < 1.5 * seatSize) {
            return [{ x: front, y: widest }, { x: back, y: widest }];
        }
        return getEnvelope([{ x: front, y: all[0] }, ...[...ends].map(([y, end]) => ({ x: y, y: end })), { x: back, y: all[all.length - 1] }]);
    };
    const right = getSide(1);
    const left = getSide(-1);
    if (radius !== null && left[left.length - 1].y + right[right.length - 1].y >= 2 * Math.PI) {
        return getCircle(radius, radius + back);
    }
    const toPoint = (side: Point, direction: 1 | -1) => getPlace({ x: direction * side.y * (radius === null ? 1 : radius + side.x), y: side.x }, zone);
    if (radius === null) {
        return [...right.map(p => toPoint(p, 1)), ...left.reverse().map(p => toPoint(p, -1))];
    }
    return [
        ...getArc(radius, Math.max(0, radius + front), -left[0].y, right[0].y),
        ...right.slice(1, -1).map(p => toPoint(p, 1)),
        ...getArc(radius, radius + back, right[right.length - 1].y, -left[left.length - 1].y),
        ...left.slice(1, -1).reverse().map(p => toPoint(p, -1)),
    ];
}

/** The tables of a zone: in the middle of the circle, or between two rows that look at each other */
export function getTableOutlines(section: SeatingPlanSection, zone: ZoneShape): Point[][] {
    const { radius } = zone;
    if (!zone.hasTable) {
        return [];
    }
    const { row: distance, depth } = getSeatGrid(section, zone);
    const tableGap = tableGapShare * depth;
    if (radius !== null && section.rows.length < 2) {
        return getCurve(zone) > 180 ? [getCircle(radius, Math.max(radius / 2, radius - tableGap))] : [];
    }
    const seats = getLocalSeats(section, zone);
    const tables: Point[][] = [];
    for (let index = 0; index + 1 < section.rows.length; index += 2) {
        const ends = seats.filter(s => s.row === section.rows[index] || s.row === section.rows[index + 1]).map(({ straight, width }) => {
            // Along a curved row the end is an angle
            const unit = radius === null ? 1 : radius + straight.y;
            return { left: (straight.x - width / 2) / unit, right: (straight.x + width / 2) / unit };
        });
        const front = index * distance + depth + tableGap;
        const back = (index + 1) * distance - tableGap;
        if (!ends.length) {
            continue;
        }
        const [left, right] = [Math.min(...ends.map(e => e.left)), Math.max(...ends.map(e => e.right))];
        tables.push(radius === null
            ? [{ x: left, y: front }, { x: right, y: front }, { x: right, y: back }, { x: left, y: back }].map(p => getPlace(p, zone))
            : [...getArc(radius, radius + front, left, right), ...getArc(radius, radius + back, right, left)]);
    }
    return tables;
}

/** A closed SVG path with rounded corners */
export function toPath(points: Point[], cornerRadius: number) {
    const toward = (from: Point, to: Point) => {
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        const t = length ? Math.min(cornerRadius, length / 2) / length : 0;
        return `${(from.x + (to.x - from.x) * t).toFixed(1)} ${(from.y + (to.y - from.y) * t).toFixed(1)}`;
    };
    return points.map((p, i) => {
        const previous = points[(i + points.length - 1) % points.length];
        const next = points[(i + 1) % points.length];
        return `${i ? 'L' : 'M'}${toward(p, previous)}Q${p.x.toFixed(1)} ${p.y.toFixed(1)} ${toward(p, next)}`;
    }).join('') + 'z';
}

export function getTablePaths(section: SeatingPlanSection, zone: ZoneShape) {
    // Many corners on a circle, which is already round
    return getTableOutlines(section, zone).map(outline => toPath(outline, zone.radius === null ? 6 : 2));
}

/** Where a line from the middle of a rectangle around (0, 0) leaves that rectangle */
export function getEdgePoint(direction: Point, halfWidth: number, halfHeight: number): Point {
    const t = Math.min(halfWidth / Math.max(1e-6, Math.abs(direction.x)), halfHeight / Math.max(1e-6, Math.abs(direction.y)));
    return { x: direction.x * t, y: direction.y * t };
}

export function getCorners(box: Box): Point[] {
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
        const p = rotate({ x: x * box.width / 2, y: y * box.height / 2 }, toRadians(box.rotation));
        return { x: box.x + p.x, y: box.y + p.y };
    });
}
