import { isFullCircle, SeatingMasterplanZone, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, SeatType } from '@stamhoofd/structures';
import { expect, test } from 'vitest';

import { curveAround, getCircleCenter, getCurve, getLocalSeats, getRotationToward, getRowEnds, getSeatGrid, getSeatsExtent, getTableOutlines, getZoneBox, getZoneExtent, keepSeatSize, mirrorZone, placeZone, resizeZone, setCurve, setSkew } from './geometry.ts';

const createSection = () => SeatingPlanSection.create({
    rows: ['A', 'B'].map(label => SeatingPlanRow.create({ label, seats: ['1', '2', '3'].map(seat => SeatingPlanSeat.create({ label: seat })) })),
});

test('a zone keeps its place when its rows become curved or slanted', () => {
    for (const change of [(z: SeatingMasterplanZone) => setCurve(z, 60), (z: SeatingMasterplanZone) => setSkew(z, 20)]) {
        const zone = SeatingMasterplanZone.create({ sectionId: '', x: 100, y: 50, rotation: 30 });
        const before = getZoneBox(zone);
        change(zone);
        placeZone(zone, before);
        const after = getZoneBox(zone);
        expect(after.x).toBeCloseTo(before.x);
        expect(after.y).toBeCloseTo(before.y);
        expect(after.rotation).toBeCloseTo(before.rotation);
    }
});

test('a curved zone turns around the stage', () => {
    const zone = SeatingMasterplanZone.create({ sectionId: '', x: 400, y: 900 });
    curveAround(zone, { x: 0, y: 0 });
    expect(getCurve(zone)).toBeGreaterThan(0);
    const center = getCircleCenter(zone)!;
    expect(center.x).toBeCloseTo(0);
    expect(center.y).toBeCloseTo(0);
});

test('a new zone looks at the stage', () => {
    const stage = { x: 0, y: 0, width: 400, height: 200, rotation: 0 };
    const zone = { width: 300, height: 200, rotation: 0 };
    expect(getRotationToward({ ...zone, x: 0, y: 500 }, stage)).toBe(0);
    expect(getRotationToward({ ...zone, x: 0, y: -500 }, stage)).toBe(180);
    expect(getRotationToward({ ...zone, x: -600, y: 0 }, stage)).toBe(90);
    expect(getRotationToward({ ...zone, x: 600, y: 0 }, stage)).toBe(-90);
    // Much higher than the stage
    expect(getRotationToward({ ...zone, x: 600, y: 0, width: 100, height: 900 }, stage)).toBe(-90);
    // Mostly below the stage, although it starts next to it
    expect(getRotationToward({ ...zone, x: 600, y: 700, width: 300, height: 1500 }, stage)).toBe(0);
});

test('the numbers move along when a zone is mirrored', () => {
    const zone = SeatingMasterplanZone.create({ sectionId: '', rotation: 30, skew: 10 });
    const section = createSection();
    const box = getZoneBox(zone);
    mirrorZone(zone, section, 'horizontal');
    expect(section.rows[0].seats.map(s => s.label)).toEqual(['3', '2', '1']);
    expect(zone.skew).toBe(-10);
    expect(getZoneBox(zone).x).toBeCloseTo(box.x);
    expect(getZoneBox(zone).y).toBeCloseTo(box.y);
});

test('the seats stay inside their zone', () => {
    const zone = SeatingMasterplanZone.create({ sectionId: '', width: 300, height: 200 });
    for (const seat of getLocalSeats(createSection(), zone)) {
        expect(Math.abs(seat.straight.x) + seat.width / 2).toBeLessThanOrEqual(zone.width / 2 + 0.001);
    }
});

test('the seats have the same small gap over the whole width of the zone, in straight and curved rows', () => {
    for (const radius of [null, 500]) {
        const zone = SeatingMasterplanZone.create({ sectionId: '', width: 300, height: 200, radius });
        const seats = getLocalSeats(createSection(), zone).slice(0, 3);
        for (const [index, seat] of seats.slice(1).entries()) {
            expect(seat.straight.x - seats[index].straight.x - seat.width).toBeCloseTo(seat.width * zone.seatGap / 100);
        }
        expect(getSeatGrid(createSection(), zone).column).toBeGreaterThanOrEqual(100);
    }
});

test('more rows and seats make the zone larger, not the seats smaller', () => {
    for (const radius of [null, 500]) {
        const zone = SeatingMasterplanZone.create({ sectionId: '', width: 300, height: 200, radius });
        const before = createSection();
        const after = createSection();
        after.rows.push(...createSection().rows);
        after.rows[0].seats.push(SeatingPlanSeat.create({ label: '4' }));
        const grid = getSeatGrid(before, zone);
        keepSeatSize(zone, before, after);
        const next = getSeatGrid(after, zone);
        expect(next.column).toBeCloseTo(grid.column);
        expect(next.row).toBeCloseTo(grid.row);
    }
});

test('long numbers do not make the seats larger than their zone allows', () => {
    const zone = SeatingMasterplanZone.create({ sectionId: '' });
    const createRow = (numbers: string[]) => SeatingPlanSection.create({ rows: [SeatingPlanRow.create({ label: 'A', seats: numbers.map(label => SeatingPlanSeat.create({ label })) })] });
    const getPlaces = (numbers: string[]) => getLocalSeats(createRow(numbers), zone).map(({ x, y, width, height }) => ({ x, y, width, height }));
    expect(getPlaces(['1001', '1002'])).toEqual(getPlaces(['1', '2']));
});

test('more space between the seats makes them narrower, and the outer seats stay at the edge of the zone', () => {
    const zone = SeatingMasterplanZone.create({ sectionId: '', width: 300, height: 200 });
    for (const seatGap of [0, 12, 50]) {
        zone.seatGap = seatGap;
        const { column, width } = getSeatGrid(createSection(), zone);
        expect(column).toBeCloseTo(width * (1 + seatGap / 100));
        const { left, right } = getSeatsExtent(createSection(), zone);
        expect(left).toBeCloseTo(-150);
        expect(right).toBeCloseTo(150);
    }
});

test('the letters of rows that shift by half a seat are straight below each other, and other rows keep their letter close', () => {
    const createRows = (counts: number[]) => SeatingPlanSection.create({
        rows: counts.map((count, i) => SeatingPlanRow.create({ label: String(i), seats: Array.from({ length: count }, (_, seat) => SeatingPlanSeat.create({ label: String(seat) })) })),
    });
    const zone = SeatingMasterplanZone.create({ sectionId: '', width: 600, height: 200 });
    const getSides = (counts: number[]) => [...getRowEnds(createRows(counts), zone).values()].map(({ left, right }) => [Math.round(left.x), Math.round(right.x)]);

    const almost = getSides([13, 14, 13, 14]);
    expect(new Set(almost.map(([left]) => left)).size).toBe(1);
    expect(new Set(almost.map(([, right]) => right)).size).toBe(1);

    for (const counts of [[4, 20, 20], [18, 20, 20]]) {
        const [short, long] = getSides(counts);
        expect(short[1]).toBeLessThan(long[1]);
    }
});

test('an aisle that is narrower than the space between two seats does not change the size of the seats', () => {
    const section = createSection();
    const zone = SeatingMasterplanZone.create({ sectionId: '', width: 300, height: 200, seatGap: 50 });
    const { width } = getSeatGrid(section, zone);
    section.rows.push(SeatingPlanRow.create({ label: '', seats: [SeatingPlanSeat.create({ type: SeatType.Space, blockWidth: 0.5 })] }));
    expect(getSeatGrid(section, zone).width).toBeCloseTo(width);
});

test.each([10, 90, 180, 185, 270, 355, 360])('a curve of %i degrees has a box around all its rows, and keeps its size when it is resized to that box', (degrees) => {
    const zone = SeatingMasterplanZone.create({ sectionId: '', width: 600, height: 150 });
    setCurve(zone, degrees);
    expect(getCurve(zone)).toBeCloseTo(degrees);
    const box = getZoneBox(zone);
    // The outline is made of short straight lines
    const { left, right, top, bottom } = getZoneExtent(zone);
    expect(Math.abs(right - left - box.width)).toBeLessThan(6);
    expect(Math.abs(bottom - top - box.height)).toBeLessThan(6);

    const row = () => SeatingPlanRow.create({ seats: Array.from({ length: 20 }, () => SeatingPlanSeat.create({ label: '1' })) });
    resizeZone(zone, SeatingPlanSection.create({ rows: [row(), row()] }), box);
    expect(getCurve(zone)).toBeCloseTo(degrees, 0);
    expect(getZoneBox(zone)).toMatchObject({ width: expect.closeTo(box.width, 0), height: expect.closeTo(box.height, 0) });
});

/** One row around a whole circle */
function createCircle(count: number, properties: Partial<SeatingMasterplanZone> = {}) {
    const section = SeatingPlanSection.create({
        rows: [SeatingPlanRow.create({ seats: Array.from({ length: count }, (_, i) => SeatingPlanSeat.create({ label: String(i + 1) })) })],
    });
    const zone = SeatingMasterplanZone.create({ sectionId: '', width: 300, height: 27, ...properties });
    setCurve(zone, 360);
    return { section, zone };
}

test('the first and last seat of a full circle are as far apart as the others', () => {
    const { section, zone } = createCircle(8);
    const seats = getLocalSeats(section, zone);
    const distances = seats.map((s, i) => Math.hypot(s.x - seats[(i + 1) % 8].x, s.y - seats[(i + 1) % 8].y));
    for (const distance of distances) {
        expect(distance).toBeCloseTo(distances[0]);
    }
});

test('a full circle stays a circle when it gets another size or one more seat', () => {
    const { section, zone } = createCircle(8);
    const { width } = getZoneBox(zone);
    resizeZone(zone, section, { width: 2 * width, height: 2 * width });
    expect(isFullCircle(zone)).toBe(true);
    expect(getZoneBox(zone)).toMatchObject({ width: expect.closeTo(2 * width, 0), height: expect.closeTo(2 * width, 0) });

    const after = section.clone();
    after.rows[0].seats.push(SeatingPlanSeat.create({ label: '9' }));
    const before = getZoneBox(zone).width;
    keepSeatSize(zone, section, after);
    expect(isFullCircle(zone)).toBe(true);
    expect(getZoneBox(zone).width).toBeGreaterThan(before);
});

test('a full circle that became as small as possible can get its old size again', () => {
    const { section, zone } = createCircle(8);
    const before = { box: getZoneBox(zone), grid: getSeatGrid(section, zone) };
    resizeZone(zone, section, { width: 1, height: 1 });
    expect(getSeatGrid(section, zone).width).toBeCloseTo(5);
    resizeZone(zone, section, before.box);
    expect(getZoneBox(zone).width).toBeCloseTo(before.box.width);
    expect(getSeatGrid(section, zone).width).toBeCloseTo(before.grid.width);
});

test('resizing never makes rows that are not a full circle go around the whole circle', () => {
    const row = (count: number) => SeatingPlanRow.create({ seats: Array.from({ length: count }, () => SeatingPlanSeat.create({ label: '1' })) });
    for (const [degrees, count, factor] of [[270, 80, 0.1], [350, 80, 0.1], [350, 6, 0.8]]) {
        const section = SeatingPlanSection.create({ rows: [row(count), row(count), row(count)] });
        const zone = SeatingMasterplanZone.create({ sectionId: '', width: 600, height: 150 });
        setCurve(zone, degrees);
        const { width, height } = getZoneBox(zone);
        resizeZone(zone, section, { width: factor * width, height });
        expect(getCurve(zone)).toBeLessThan(360);
        expect(isFullCircle(zone)).toBe(false);
    }
});

test('two rows at a table look at each other, with the table between them', () => {
    const zone = SeatingMasterplanZone.create({ sectionId: '', width: 100, height: 105, hasTable: true });
    const section = createSection();
    const seats = getLocalSeats(section, zone);
    expect(seats.map(s => s.angle)).toEqual([Math.PI, Math.PI, Math.PI, 0, 0, 0]);
    const [table, ...others] = getTableOutlines(section, zone);
    expect(others).toEqual([]);
    expect(Math.min(...table.map(p => p.y))).toBeGreaterThan(seats[0].y + seats[0].height / 2);
    expect(Math.max(...table.map(p => p.y))).toBeLessThan(seats[3].y - seats[3].height / 2);

    // Also when the zone is too low for deep seats
    const low = zone.clone();
    low.width = 300;
    const depth = getSeatGrid(section, low).depth;
    const ys = getTableOutlines(section, low)[0].map(p => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(depth / 3);

    zone.hasTable = false;
    expect(getTableOutlines(section, zone)).toEqual([]);
    expect(getLocalSeats(section, zone).every(s => s.angle === 0)).toBe(true);
});

test('a round table stands in the middle of its seats, without touching them', () => {
    const { section, zone } = createCircle(8, { hasTable: true });
    const [table] = getTableOutlines(section, zone);
    const center = { x: 0, y: -zone.radius! };
    const radius = Math.max(...table.map(p => Math.hypot(p.x - center.x, p.y - center.y)));
    for (const { x, y, height } of getLocalSeats(section, zone)) {
        expect(Math.hypot(x - center.x, y - center.y) - height / 2).toBeGreaterThan(radius);
    }
});
