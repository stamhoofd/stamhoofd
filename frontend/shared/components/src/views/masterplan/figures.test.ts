import { SeatingMasterplanElement, SeatingMasterplanElementType, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';

import { addLinePoint, bendLine, cropElement, fitText, getFigurePath, getLineMiddles, getLinePoints, getSignScale, getUprightAngle, mirrorElement, resizeElement, setLinePoints, splitLayers } from './figures.ts';

const createLine = (points: [number, number][]) => {
    const line = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Line });
    setLinePoints(line, points.map(([x, y]) => ({ x, y })));
    return line;
};
const round = (points: { x: number; y: number }[]) => points.map(p => [Math.round(p.x), Math.round(p.y)]);

describe('lines', () => {
    test('the corners stay where they are drawn, also on a line that is turned', () => {
        const line = createLine([[10, 10], [110, 10], [110, 60]]);
        expect(round(getLinePoints(line))).toEqual([[10, 10], [110, 10], [110, 60]]);
        line.rotation = 30;
        const turned = round(getLinePoints(line));
        setLinePoints(line, getLinePoints(line));
        expect(round(getLinePoints(line))).toEqual(turned);
    });

    test('a straight line without a width can be made longer', () => {
        const line = createLine([[0, 0], [0, 100]]);
        expect(line.width).toBe(0);
        resizeElement(line, { width: 0, height: 200 });
        const points = getLinePoints(line);
        expect(points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
        expect(Math.abs(points[1].y - points[0].y)).toBeCloseTo(200);
    });

    test('a part of a line bends to where its middle is pulled, and snaps to half a circle and a straight line', () => {
        const line = createLine([[0, 0], [100, 0], [100, 40]]);
        bendLine(line, 0, { x: 50, y: -20 }, 3);
        expect(round(getLineMiddles(line))).toEqual([[50, -20], [100, 20]]);
        expect(round(getLinePoints(line))).toEqual([[0, 0], [100, 0], [100, 40]]);
        // The box around it also contains the bent part
        expect(line.height).toBeCloseTo(60, 0);

        bendLine(line, 0, { x: 50, y: -48 }, 3);
        expect(getLinePoints(line)[0].bulge).toBe(1);
        expect(getFigurePath(line)).toContain('A50 50 0 0 1');
        bendLine(line, 0, { x: 50, y: 2 }, 3);
        expect(getLinePoints(line)[0].bulge).toBe(0);
    });

    test('a corner that is added to a bent part keeps its shape', () => {
        const line = createLine([[0, 0], [100, 0]]);
        bendLine(line, 0, { x: 50, y: 50 }, 1);
        const box = [line.x, line.y, line.width, line.height];
        addLinePoint(line, 0);
        expect(round(getLinePoints(line))).toEqual([[0, 0], [50, 50], [100, 0]]);
        [line.x, line.y, line.width, line.height].forEach((value, index) => expect(value).toBeCloseTo(box[index], 0));
    });

    test('a mirrored line bends to the other side', () => {
        const line = createLine([[0, 0], [100, 0], [100, 100]]);
        bendLine(line, 1, { x: 130, y: 50 }, 1);
        const middle = line.x;
        const before = getLineMiddles(line)[1];
        mirrorElement(line, 'horizontal');
        expect(getLineMiddles(line)[1].x).toBeCloseTo(2 * middle - before.x);
    });

    test('what is on an image stays in its place after cropping it, and after choosing a larger part again', () => {
        const image = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Image, x: 10, y: 20, width: 200, height: 100, rotation: 90 });
        const whole = { x: 0, y: 0, width: 400, height: 200 };
        const right = { x: 200, y: 0, width: 200, height: 200 };
        cropElement(image, whole, right);
        expect([image.x, image.y, image.width, image.height].map(Math.round)).toEqual([10, 70, 100, 100]);
        cropElement(image, right, whole);
        expect([image.x, image.y, image.width, image.height].map(Math.round)).toEqual([10, 20, 200, 100]);

        image.mirrored = true;
        cropElement(image, whole, right);
        expect([image.x, image.y].map(Math.round)).toEqual([10, -30]);
    });

    test('mirroring twice changes nothing', () => {
        const line = createLine([[0, 0], [100, 0], [100, 40]]);
        line.rotation = 20;
        const before = round(getLinePoints(line));
        mirrorElement(line, 'horizontal');
        expect(round(getLinePoints(line))).not.toEqual(before);
        mirrorElement(line, 'horizontal');
        expect(round(getLinePoints(line))).toEqual(before);
    });
});

describe('texts and icons on the plan', () => {
    test('a text is as wide as its letters', () => {
        const text = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Text, fixed: true, label: TranslatedString.create('Bar'), height: 40 });
        fitText(text);
        const short = text.width;
        text.label = TranslatedString.create('Bar and cloakroom');
        fitText(text);
        expect(text.width).toBeGreaterThan(short * 2);
        expect(text.height).toBe(40);
    });

    test('a text is wide enough for every language', () => {
        const getWidth = (label: TranslatedString) => {
            const text = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Text, fixed: true, label, height: 40 });
            fitText(text);
            return text.width;
        };
        expect(getWidth(TranslatedString.create({ nl: 'Bar', fr: 'Bar et vestiaire' }))).toBe(getWidth(TranslatedString.create('Bar et vestiaire')));
    });

    test('they keep the size they have in the overview, unless they scale with the plan', () => {
        const icon = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Icon, height: 60 });
        const getHeight = (scale: number, overviewScale: number) => icon.height * scale * getSignScale(icon, scale, overviewScale);
        expect(getHeight(0.5, 0.5)).toBeCloseTo(30);
        expect(getHeight(2, 0.5)).toBeCloseTo(30);
        // Still visible in a large hall on a phone
        expect(getHeight(0.1, 0.1)).toBeGreaterThan(15);

        icon.scales = true;
        expect(getHeight(2, 0.5)).toBeCloseTo(120);
    });

    test('they stay readable when the plan is turned, but an arrow keeps pointing to the same place', () => {
        const createIcon = (icon: string) => SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Icon, icon });
        expect(getUprightAngle(createIcon('toilet'), 90)).toBe(-90);
        expect(getUprightAngle(createIcon('arrow-right'), 90)).toBe(0);

        const text = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Text, fixed: true });
        expect(getUprightAngle(text, 180)).toBe(180);
        expect(getUprightAngle(text, 45)).toBe(0);
    });
});

test('an image keeps its shape, also when it becomes very small', () => {
    const image = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Image, width: 400, height: 200 });
    resizeElement(image, { width: 2, height: 1 });
    expect(image.width / image.height).toBeCloseTo(2);
    expect(image.height).toBeGreaterThan(1);
});

describe('layers', () => {
    const { Icon, Image, Line, Rectangle, ShowLights, Text } = SeatingMasterplanElementType;
    const create = (id: string, type: SeatingMasterplanElementType, properties: Partial<SeatingMasterplanElement> = {}) => SeatingMasterplanElement.create({ id, type, ...properties });
    const getIds = (elements: SeatingMasterplanElement[]) => Object.fromEntries(Object.entries(splitLayers(elements)).map(([name, layer]) => [name, layer.map(e => e.id)]));

    test('without show lights everything keeps its order', () => {
        expect(getIds([
            create('floor plan', Image),
            create('icon', Icon),
            create('stage', Rectangle),
            create('balcony', Line, { overlay: true }),
            create('logo', Image),
            create('text', Text, { fixed: true }),
        ])).toEqual({ background: ['floor plan'], figures: ['icon', 'stage', 'logo', 'text'], lights: [], signs: [], overlay: ['balcony'] });
    });

    test('show lights shine on all figures, and texts and icons stay above the light', () => {
        expect(getIds([
            create('lights', ShowLights),
            create('floor plan', Image),
            create('icon', Icon),
            create('stage', Rectangle),
            create('balcony', Line, { overlay: true }),
            create('exit', Icon, { overlay: true }),
            create('text', Text, { fixed: true }),
        ])).toEqual({ background: ['floor plan'], figures: ['stage'], lights: ['lights'], signs: ['icon', 'text'], overlay: ['balcony', 'exit'] });
    });
});

test('mirrored show lights shine from the other side, and mirroring them twice changes nothing', () => {
    const createLights = () => SeatingMasterplanElement.create({ id: 'lights', type: SeatingMasterplanElementType.ShowLights, rotation: 20, skew: 10 });
    const horizontal = createLights();
    mirrorElement(horizontal, 'horizontal');
    expect(horizontal).toMatchObject({ mirrored: true, rotation: -20, skew: -10 });
    mirrorElement(horizontal, 'horizontal');
    expect(horizontal).toEqual(createLights());

    // The lamps are at the bottom now
    const vertical = createLights();
    mirrorElement(vertical, 'vertical');
    expect(vertical).toMatchObject({ mirrored: true, rotation: 160, skew: -10 });
});
