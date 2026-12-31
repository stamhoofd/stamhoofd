import type { SeatingMasterplanElement } from '@stamhoofd/structures';
import { SeatingMasterplanElementType, SeatingMasterplanPoint, seatingGridSize } from '@stamhoofd/structures';

import { Colors } from '@stamhoofd/utility';

import type { ImageCrop } from '@stamhoofd/ui/inputs/imageCrop.ts';

import type { Point } from './camera.ts';
import { rotate } from './camera.ts';
import { getElementBox, toRadians } from './geometry.ts';

/** From the front of one step to the front of the next one */
const stepDepth = 0.3 * seatingGridSize;

/** A corner of a line, and how far the line to the next corner bends (see SeatingMasterplanPoint) */
export type LinePoint = Point & { bulge: number };

/** The parts of a line, from corner to corner */
function getSegments<T extends Point>(points: T[], closed: boolean) {
    return points.slice(0, closed ? undefined : -1).map((from, i) => ({ from, to: points[(i + 1) % points.length] }));
}

/** Negative when the line bends counterclockwise */
function getArcRadius({ bulge, ...from }: LinePoint, to: Point) {
    return Math.hypot(to.x - from.x, to.y - from.y) * (1 + bulge * bulge) / (4 * bulge);
}

/** A point of the line between two corners: 0 is the first one, 0.5 the middle */
function getPointBetween(from: LinePoint, to: Point, t: number): Point {
    if (!from.bulge) {
        return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    }
    // From the middle between the corners to the middle of the circle
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const distance = from.bulge * length / 2 - getArcRadius(from, to);
    const center = { x: (from.x + to.x) / 2 + (to.y - from.y) / length * distance, y: (from.y + to.y) / 2 - (to.x - from.x) / length * distance };
    const p = rotate({ x: from.x - center.x, y: from.y - center.y }, 4 * Math.atan(from.bulge) * t);
    return { x: center.x + p.x, y: center.y + p.y };
}

/** The shape of a figure as an SVG path, around its middle and not turned */
export function getFigurePath({ type, width, height, roundness, points, closed }: SeatingMasterplanElement): string {
    const w = width / 2;
    const h = height / 2;
    if (type === SeatingMasterplanElementType.Line) {
        const [first] = points;
        return !first
            ? ''
            : `M${first.x} ${first.y}` + getSegments(points, closed).map(({ from, to }) => {
                if (!from.bulge) {
                    return `L${to.x} ${to.y}`;
                }
                const radius = Math.abs(getArcRadius(from, to));
                return `A${radius} ${radius} 0 ${Math.abs(from.bulge) > 1 ? 1 : 0} ${from.bulge > 0 ? 1 : 0} ${to.x} ${to.y}`;
            }).join('') + (closed ? 'Z' : '');
    }
    if (type === SeatingMasterplanElementType.Ellipse) {
        return `M${-w} 0A${w} ${h} 0 1 1 ${w} 0A${w} ${h} 0 1 1 ${-w} 0Z`;
    }
    if (type === SeatingMasterplanElementType.Stairs) {
        // Only the steps: without an edge around them it does not look like a wall
        const steps = Math.max(2, Math.round(height / stepDepth));
        return Array.from({ length: steps }, (_, i) => `M${-w} ${-h + (i + 0.5) * height / steps}H${w}`).join('');
    }
    const r = Math.min(w, h) * roundness / 100;
    return `M${-w + r} ${-h}H${w - r}A${r} ${r} 0 0 1 ${w} ${-h + r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${-w + r}A${r} ${r} 0 0 1 ${-w} ${h - r}V${-h + r}A${r} ${r} 0 0 1 ${-w + r} ${-h}Z`;
}

/** Has a colored area. A text or icon stands on it, like on a sign. */
export function canFill({ type, closed, fixed }: SeatingMasterplanElement) {
    return isSign({ type, fixed }) || type === SeatingMasterplanElementType.Rectangle || type === SeatingMasterplanElementType.Ellipse || (type === SeatingMasterplanElementType.Line && closed);
}

export function isFilled(element: SeatingMasterplanElement) {
    return element.filled && canFill(element);
}

/** A text or icon that is a part of the drawing */
export function isSign({ type, fixed }: Pick<SeatingMasterplanElement, 'type' | 'fixed'>) {
    return type === SeatingMasterplanElementType.Icon || (type === SeatingMasterplanElementType.Text && fixed);
}

/**
 * How far a text or icon has to turn back when the whole plan is turned (in degrees), so you can still read it. An arrow keeps
 * pointing to the same place, and a text only turns when it would be upside down, because beside its place there can be seats.
 */
export function getUprightAngle({ type, icon, rotation }: SeatingMasterplanElement, viewRotation: number) {
    if (type === SeatingMasterplanElementType.Icon) {
        return icon === 'arrow-right' ? 0 : -viewRotation;
    }
    return viewRotation && Math.cos(toRadians(rotation + viewRotation)) < -0.01 ? 180 : 0;
}

/** Keeps the same proportions when its size changes */
export function hasFixedRatio(element: SeatingMasterplanElement) {
    return element.type === SeatingMasterplanElementType.Image || isSign(element);
}

const textFont = '600 100px Metropolis, sans-serif';
/** Part of the height of a text that its letters take */
const textShare = 0.62;
let textContext: CanvasRenderingContext2D | null = null;

export function getFontSize({ height }: Pick<SeatingMasterplanElement, 'height'>) {
    return height * textShare;
}

/** A fixed text is as wide as its letters, with some room around them for a colored area */
export function fitText(element: SeatingMasterplanElement) {
    textContext ??= document.createElement('canvas').getContext('2d')!;
    textContext.font = textFont;
    // Wide enough for every language, because there is only one size
    const widths = element.label.values.map(label => textContext!.measureText(label || ' ').width);
    element.width = Math.max(...widths) / 100 * getFontSize(element) + element.height * 0.7;
}

/** Height in pixels from which a text or icon is still readable, for a plan on a small screen */
const minimumSignHeight = 18;

/**
 * How much larger or smaller a text or icon has to be drawn to keep the same size on the screen, whatever the scale of the plan is.
 * That size is the one in the overview.
 */
export function getSignScale({ height, scales }: Pick<SeatingMasterplanElement, 'height' | 'scales'>, scale: number, overviewScale: number) {
    return scales ? 1 : Math.max(minimumSignHeight, height * overviewScale) / (height * scale);
}

/** The icon is smaller on a colored area. In parts of the height of the element. */
export function getIconShare(element: SeatingMasterplanElement) {
    return isFilled(element) ? 0.7 : 1;
}

/** Color of a text or icon: readable on the colored area behind it, or the chosen color itself */
export function getSignColor(element: SeatingMasterplanElement, color: string) {
    return isFilled(element) ? Colors.getContrastColor(color) : color;
}

/**
 * From back to front. Pictures at the back, such as a floor plan, are below the areas of the zones, everything drawn on them is above these areas.
 * Show lights shine on the figures, but texts and icons stay readable above the light.
 */
export function splitLayers(elements: SeatingMasterplanElement[]) {
    const lights = elements.filter(e => e.type === SeatingMasterplanElementType.ShowLights);
    const others = elements.filter(e => e.type !== SeatingMasterplanElementType.ShowLights);
    const first = others.findIndex(e => e.type !== SeatingMasterplanElementType.Image || e.overlay);
    const count = first < 0 ? others.length : first;
    const figures = others.slice(count).filter(e => !e.overlay);
    const isAboveLights = (e: SeatingMasterplanElement) => lights.length > 0 && isSign(e);
    return {
        background: others.slice(0, count),
        figures: figures.filter(e => !isAboveLights(e)),
        lights,
        signs: figures.filter(isAboveLights),
        overlay: others.slice(count).filter(e => e.overlay),
    };
}

/** Thin lines stay visible when the plan is zoomed out */
export function getLineWidth(element: SeatingMasterplanElement, scale: number) {
    return Math.max(element.lineWidth, 1.25 / scale);
}

/** The part of the transform that is not its place or rotation, as [a, b, c, d] of a matrix */
export function getFigureMatrix({ skew, mirrored }: SeatingMasterplanElement): [number, number, number, number] {
    const direction = mirrored ? -1 : 1;
    return [direction, direction * Math.tan(toRadians(skew)), 0, 1];
}

/** The corners of a line on the masterplan */
export function getLinePoints(line: SeatingMasterplanElement): LinePoint[] {
    return line.points.map(p => ({ ...toMasterplan(line, p), bulge: p.bulge }));
}

/** Halfway every part of the line, where it can be bent */
export function getLineMiddles(line: SeatingMasterplanElement): Point[] {
    return getSegments(line.points, line.closed).map(({ from, to }) => toMasterplan(line, getPointBetween(from, to, 0.5)));
}

/** Bends one part of the line, so its middle comes as close as possible to this point. Snaps to a straight line and half a circle. */
export function bendLine(line: SeatingMasterplanElement, index: number, pointer: Point, snapDistance: number) {
    const points = getLinePoints(line);
    const from = points[index];
    const to = points[(index + 1) % points.length];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (!length) {
        return;
    }
    const height = ((pointer.x - (from.x + to.x) / 2) * (to.y - from.y) - (pointer.y - (from.y + to.y) / 2) * (to.x - from.x)) / length;
    const near = [0, length / 2, -length / 2].find(h => Math.abs(h - height) < snapDistance);
    from.bulge = Math.max(-4, Math.min(4, 2 * (near ?? height) / length));
    setLinePoints(line, points);
}

/** Adds a corner halfway this part of the line, which keeps its shape */
export function addLinePoint(line: SeatingMasterplanElement, index: number) {
    const points = getLinePoints(line);
    const middle = getLineMiddles(line)[index];
    const bulge = Math.tan(Math.atan(points[index].bulge) / 2);
    points[index].bulge = bulge;
    points.splice(index + 1, 0, { ...middle, bulge });
    setLinePoints(line, points);
}

function toMasterplan(element: SeatingMasterplanElement, p: Point): Point {
    const turned = rotate({ x: p.x, y: p.y + p.x * Math.tan(toRadians(element.skew)) }, toRadians(element.rotation));
    return { x: element.x + turned.x, y: element.y + turned.y };
}

/** A line keeps its corners around its own middle, so it moves and turns like other elements */
export function setLinePoints(line: SeatingMasterplanElement, points: (Point & { bulge?: number })[]) {
    const local = points.map((p): LinePoint => {
        const straight = rotate({ x: p.x - line.x, y: p.y - line.y }, -toRadians(line.rotation));
        return { x: straight.x, y: straight.y - straight.x * Math.tan(toRadians(line.skew)), bulge: p.bulge ?? 0 };
    });
    // Bent parts go further than their corners
    const bent = getSegments(local, line.closed).filter(({ from }) => from.bulge).flatMap(({ from, to }) => Array.from({ length: 63 }, (_, i) => getPointBetween(from, to, (i + 1) / 64)));
    const xs = [...local, ...bent].map(p => p.x);
    const ys = [...local, ...bent].map(p => p.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    line.width = Math.max(...xs) - left;
    line.height = Math.max(...ys) - top;
    const middle = { x: left + line.width / 2, y: top + line.height / 2 };
    Object.assign(line, toMasterplan(line, middle));
    line.points = local.map(p => SeatingMasterplanPoint.create({ x: p.x - middle.x, y: p.y - middle.y, bulge: p.bulge }));
}

const minimumSize = 6;

/** Changes the size of the box around the element, and keeps this point of the box where it is: (-1, -1) is the top left corner */
export function resizeElement(element: SeatingMasterplanElement, size: { width: number; height: number }, fixed: Point = { x: 0, y: 0 }) {
    const before = getElementBox(element);
    const isLine = element.type === SeatingMasterplanElementType.Line;
    if (hasFixedRatio(element)) {
        // The smallest side decides how small it can become
        const factor = Math.max(1, minimumSize / Math.min(size.width, size.height));
        size = { width: size.width * factor, height: size.height * factor };
    }
    // A straight line has no width or height to change
    const width = isLine && element.width < 1 ? element.width : Math.max(minimumSize, size.width);
    const height = isLine && element.height < 1 ? element.height : Math.max(minimumSize, size.height - width * Math.abs(Math.tan(toRadians(element.skew))));
    element.points.forEach((p) => {
        p.x *= element.width < 1 ? 1 : width / element.width;
        p.y *= element.height < 1 ? 1 : height / element.height;
    });
    element.width = width;
    element.height = height;
    if (element.points.some(p => p.bulge)) {
        // An arc stays part of a circle, so it does not become exactly as wide and high as the box
        setLinePoints(element, getLinePoints(element));
    }
    const after = getElementBox(element);
    const move = rotate({ x: fixed.x * (before.width - after.width) / 2, y: fixed.y * (before.height - after.height) / 2 }, toRadians(before.rotation));
    element.x = before.x + move.x;
    element.y = before.y + move.y;
}

/** Shows another part of an image. Everything on the image stays in the same place on the plan. */
export function cropElement(element: SeatingMasterplanElement, from: ImageCrop, to: ImageCrop) {
    const scale = { x: element.width / from.width, y: element.height / from.height };
    const x = (to.x + to.width / 2 - from.x - from.width / 2) * scale.x * (element.mirrored ? -1 : 1);
    const y = (to.y + to.height / 2 - from.y - from.height / 2) * scale.y;
    Object.assign(element, toMasterplan(element, { x, y }), { width: to.width * scale.x, height: to.height * scale.y });
}

/** Mirrors the element in its own place */
export function mirrorElement(element: SeatingMasterplanElement, direction: 'horizontal' | 'vertical') {
    element.skew = -element.skew;
    if ([SeatingMasterplanElementType.Image, SeatingMasterplanElementType.Icon, SeatingMasterplanElementType.ShowLights].includes(element.type)) {
        element.mirrored = !element.mirrored;
        element.rotation = direction === 'horizontal' ? -element.rotation : 180 - element.rotation;
        return;
    }
    element.rotation = -element.rotation;
    element.points.forEach((p) => {
        p[direction === 'horizontal' ? 'x' : 'y'] *= -1;
        p.bulge *= -1;
    });
}
