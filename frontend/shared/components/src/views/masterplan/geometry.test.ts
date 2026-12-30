import { SeatingMasterplanZone, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, SeatType } from '@stamhoofd/structures';
import { expect, test } from 'vitest';

import { curveAround, getCircleCenter, getCurve, getLocalSeats, getRotationToward, getRowEnds, getSeatGrid, getSeatsExtent, getZoneBox, keepSeatSize, mirrorZone, placeZone, setCurve, setSkew } from './geometry.ts';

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
