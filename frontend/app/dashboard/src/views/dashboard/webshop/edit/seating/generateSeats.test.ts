import { getLocalSeats, getSeatGrid, getSeatsExtent, getTableOutlines, getZoneBox, getZoneExtent, seatSize } from '@stamhoofd/components/views/masterplan/geometry.ts';
import { SeatingMasterplan, SeatingMasterplanElement, SeatingMasterplanElementType, SeatingMasterplanZone, SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, SeatType, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';

import type { SeatLayout } from './generateSeats.ts';
import { addStageRow, generateSeats, getAisleWidth, getCurrentLayout, getDefaultLayout, getFigure, getRowDistance, getRowsFromStage, setAisleWidth, startsAtBack } from './generateSeats.ts';
import { defaultSeatNumbering } from './numbering.ts';

const rowNumbering = { first: 'A', fromBack: false, skipLetters: '' };

function createPlan(zone: Partial<SeatingMasterplanZone> = {}, elements: SeatingMasterplanElement[] = []) {
    const section = SeatingPlanSection.create({ name: TranslatedString.create('Parterre') });
    const place = SeatingMasterplanZone.create({ sectionId: section.id, width: 1500, height: 700, ...zone });
    return {
        zone: place,
        seatingPlan: SeatingPlan.create({ sections: [section], categories: [SeatingPlanCategory.create({ id: '1' })], masterplan: SeatingMasterplan.create({ zones: [place], elements }) }),
    };
}

function generate({ seatingPlan, zone }: ReturnType<typeof createPlan>, layout: Partial<SeatLayout>) {
    return generateSeats(seatingPlan, zone, { ...getDefaultLayout(zone, layout.figure ?? 'rectangle'), ...layout }, rowNumbering, defaultSeatNumbering);
}

/** '-' is a seat and a number is the width of an aisle, in half seats */
function draw(section: SeatingPlanSection) {
    return section.rows.map(r => r.seats.map(s => s.isSpace ? s.blockWidth : '-').join(''));
}

describe('generateSeats', () => {
    test('the rows between the first and last row follow from these', () => {
        expect(draw(generate(createPlan(), { figure: 'wider', rows: 3, first: 2, last: 6 }).section)).toEqual(['--', '----', '------']);
    });

    test('an aisle does not take seats away, and stays straight', () => {
        expect(draw(generate(createPlan(), { counts: [6, 7], rows: 2, aisles: 1 }).section)).toEqual(['---2---', '----2---2']);
        const { section } = generate(createPlan(), { counts: [23, 27], rows: 2, aisles: 2 });
        expect(section.rows.map(r => r.seats.filter(s => !s.isSpace).length)).toEqual([23, 27]);
    });

    test('the numbers of rows that disappear are kept for when they come back', () => {
        const counts = [4, 6, 7];
        expect(draw(generate(createPlan(), { counts, rows: 1 }).section)).toEqual(['----']);
        expect(generate(createPlan(), { counts, rows: 3 }).section.rows.map(r => r.seats.filter(s => !s.isSpace).length)).toEqual(counts);
    });

    test('shorter rows are aligned to one side', () => {
        expect(draw(generate(createPlan(), { counts: [2, 4], rows: 2, align: 'left' }).section)).toEqual(['--4', '----']);
        expect(draw(generate(createPlan(), { counts: [2, 4], rows: 2, align: 'right' }).section)).toEqual(['4--', '----']);
    });

    test('without a picture every zone gets seats of the same size, however it was drawn', () => {
        for (const size of [{ width: 200, height: 100 }, { width: 3000, height: 2000 }]) {
            const plan = createPlan(size);
            const { section, zone } = generate(plan, { rows: 10, first: 20, last: 20 });
            expect(getSeatGrid(section, zone).width).toBeCloseTo(seatSize);
            const [box, drawn] = [getZoneBox(zone), getZoneBox(plan.zone)];
            expect([box.x, box.y]).toEqual([expect.closeTo(drawn.x), expect.closeTo(drawn.y)]);
        }
    });

    const picture = () => SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Image, width: 400, height: 300 });
    const addOtherZone = ({ seatingPlan }: ReturnType<typeof createPlan>) => {
        const other = SeatingPlanSection.create({ rows: [SeatingPlanRow.create({ label: 'A', seats: [SeatingPlanSeat.create({ label: '1' })] })] });
        seatingPlan.sections.push(other);
        seatingPlan.masterplan!.zones.push(SeatingMasterplanZone.create({ sectionId: other.id }));
    };

    test('the first zone on a picture decides the size of that picture', () => {
        const plan = createPlan({ width: 200, height: 160 }, [picture()]);
        const { section, zone, masterplan } = generate(plan, { rows: 10, first: 20, last: 20 });
        const factor = zone.width / plan.zone.width;
        expect(getSeatGrid(section, zone).width).toBeCloseTo(seatSize);
        // The zone keeps the proportions with which it was drawn
        expect(zone.height / plan.zone.height).toBeCloseTo(factor);
        expect(masterplan.elements[0].width / 400).toBeCloseTo(factor);
    });

    test('the seats of the next zones on a picture fill the zone exactly as it was drawn', () => {
        const plan = createPlan({ width: 217, height: 160, rotation: 30 }, [picture()]);
        addOtherZone(plan);
        const { section, zone, masterplan } = generate(plan, { rows: 4, first: 7, last: 7 });
        expect(getZoneBox(zone)).toEqual(getZoneBox(plan.zone));
        expect(masterplan.elements[0].width).toBe(400);
        const { width } = getSeatGrid(section, zone);
        const seats = getLocalSeats(section, zone);
        expect(seats[0].straight.x - width / 2).toBeCloseTo(-217 / 2);
        expect(seats[6].straight.x + width / 2).toBeCloseTo(217 / 2);
        expect(seats[seats.length - 1].straight.y + seats[0].height / 2).toBeCloseTo(160);
    });

    test('rows that do not fit in a zone on a picture make it higher, around its middle', () => {
        const plan = createPlan({ width: 400, height: 30 }, [picture()]);
        addOtherZone(plan);
        const { zone } = generate(plan, { rows: 4, first: 10, last: 10 });
        const [box, drawn] = [getZoneBox(zone), getZoneBox(plan.zone)];
        expect(box.height).toBeGreaterThan(60);
        expect([box.x, box.y, box.width]).toEqual([expect.closeTo(drawn.x), expect.closeTo(drawn.y), expect.closeTo(400)]);
    });

    test('an aisle can be narrower than a seat', () => {
        const { section } = generate(createPlan(), { rows: 2, first: 16, last: 16, aisles: 2, aisleWidth: 0.3, middle: 2 });
        expect(draw(section)).toEqual(['-------0.6--0.6-------', '-------0.6--0.6-------']);
        // Around a pillar
        section.rows[0].seats[0].type = section.rows[0].seats[3].type = SeatType.Space;
        setAisleWidth(section, 0.5);
        expect(getAisleWidth(section)).toBe(0.5);
        expect(draw(section)).toEqual(['2--2---1--1-------', '-------1--1-------']);
    });

    test('slanted rows keep their direction', () => {
        const { zone } = generate(createPlan({ rotation: 90 }), { figure: 'slanted', skew: 20 });
        expect(zone.skew).toBe(20);
        expect(zone.rotation).toBeCloseTo(90);
    });

    test('curved rows on a picture reach every side of the box that was drawn', () => {
        for (const curve of [20, 50, 80]) {
            const plan = createPlan({ width: 1200, height: 700 }, [picture()]);
            addOtherZone(plan);
            const drawn = getZoneBox(plan.zone);
            const { section, zone } = generate(plan, { figure: 'curved', curve, rows: 4, first: 10, last: 16 });
            const { left, right, top, bottom } = getSeatsExtent(section, zone);
            expect(zone.x + left).toBeCloseTo(drawn.x - drawn.width / 2, 0);
            expect(zone.x + right).toBeCloseTo(drawn.x + drawn.width / 2, 0);
            expect(zone.y + top).toBeCloseTo(drawn.y - drawn.height / 2, 0);
            expect(zone.y + bottom).toBeCloseTo(drawn.y + drawn.height / 2, 0);
        }
    });

    test('around the stage the middle block grows along with the rows', () => {
        const { section } = generate(createPlan(), { figure: 'curved', curve: 30, counts: [23, 27], rows: 2, aisles: 2 });
        expect(section.rows.map(r => r.seats.map(s => s.isSpace ? '|' : '-').join('').split('|').map(block => block.length))).toEqual([[6, 11, 6], [7, 13, 7]]);
    });

    test('slanted rows stay inside the box that was drawn', () => {
        const plan = createPlan({ width: 900, height: 500 }, [picture()]);
        addOtherZone(plan);
        const drawn = getZoneExtent(plan.zone);
        const { section, zone } = generate(plan, { figure: 'slanted', skew: 20, rows: 6, first: 10, last: 10 });
        const seats = getLocalSeats(section, zone).map(s => ({ x: zone.x - plan.zone.x + s.x, y: zone.y - plan.zone.y + s.y }));
        for (const { x, y } of seats) {
            expect(x).toBeGreaterThan(drawn.left);
            expect(x).toBeLessThan(drawn.right);
            expect(y).toBeGreaterThan(drawn.top);
            expect(y).toBeLessThan(drawn.bottom);
        }
        // Going back to straight rows uses the whole box again
        expect(generate({ ...plan, zone }, { figure: 'rectangle', rows: 6, first: 10, last: 10 }).zone.width).toBeCloseTo(900);
    });

    test.each([
        ['round-table', 2], ['round-table', 3], ['round-table', 8], ['round-table', 20], ['table', 2], ['table', 8],
    ] as const)('a %s with %i seats has seats of the normal size in the place that was drawn', (figure, count) => {
        const plan = createPlan({ width: 400, height: 250, x: 50, y: 70, rotation: 180 });
        const { section, zone } = generate(plan, { figure, first: count, last: count });
        const { width, depth } = getSeatGrid(section, zone);
        expect(width).toBeGreaterThan(0.9 * seatSize);
        expect(width).toBeLessThan(1.1 * seatSize);
        const [box, drawn] = [getZoneBox(zone), getZoneBox(plan.zone)];
        expect([box.x, box.y]).toEqual([expect.closeTo(drawn.x), expect.closeTo(drawn.y)]);
        expect(getTableOutlines(section, zone)).toHaveLength(1);

        const seats = getLocalSeats(section, zone);
        expect(seats).toHaveLength(figure === 'table' ? 2 * count : count);
        for (const [index, a] of seats.entries()) {
            for (const b of seats.slice(index + 1)) {
                expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.95 * Math.min(width, depth));
            }
        }
        expect(getFigure(zone)).toBe(figure);
        expect(getCurrentLayout(section, zone)).toMatchObject({ figure, first: count, counts: null });
    });

    test('a round table on a picture fills the box that was drawn', () => {
        const plan = createPlan({ width: 200, height: 200 }, [picture()]);
        addOtherZone(plan);
        const { section, zone } = generate(plan, { figure: 'round-table', first: 8, last: 8 });
        const { left, right, top, bottom } = getSeatsExtent(section, zone);
        expect(right - left).toBeCloseTo(200, 0);
        expect(bottom - top).toBeCloseTo(200, 0);
    });

    test('a small table as the first zone on a picture decides the scale with its real seats, and has room for the table', () => {
        for (const [figure, count] of [['round-table', 2], ['round-table', 4], ['round-table', 8], ['table', 2], ['table', 3]] as const) {
            const { section, zone } = generate(createPlan({ width: 100, height: 100 }, [picture()]), { figure, first: count, last: count });
            expect(getSeatGrid(section, zone).width).toBeCloseTo(seatSize, 0);
            expect(getTableOutlines(section, zone)).toHaveLength(1);
        }
    });

    test('a round table that becomes a straight one gets the normal size of a table', () => {
        const { seatingPlan, zone } = createPlan();
        const round = generate({ seatingPlan, zone }, { figure: 'round-table', first: 8, last: 8 });
        const straight = { figure: 'table', first: 4, last: 4 } as const;
        expect(generate({ seatingPlan, zone: round.zone }, straight).zone.height).toBeCloseTo(generate({ seatingPlan, zone }, straight).zone.height);
    });

    test('the distance between the rows of a new zone does not come from a table', () => {
        const { seatingPlan, zone } = createPlan();
        const table = generate({ seatingPlan, zone }, { figure: 'table', first: 4, last: 4 });
        expect(getRowDistance(SeatingPlan.create({ sections: [table.section], masterplan: table.masterplan }), 'other')).toBeUndefined();
    });

    test('placing the seats again starts from the seats that are there, with their price category', () => {
        const { seatingPlan, zone } = createPlan();
        const first = generate({ seatingPlan, zone }, { counts: [6, 9, 7], rows: 3, aisles: 1, aisleWidth: 0.4 });
        first.section.rows.forEach(r => r.seats.filter(s => !s.isSpace).forEach(s => s.category = 'vip'));
        const layout = getCurrentLayout(first.section, first.zone);
        expect(layout).toMatchObject({ rows: 3, counts: [6, 9, 7], aisles: 1, aisleWidth: 0.4 });
        const again = generateSeats(SeatingPlan.create({ sections: [first.section], masterplan: first.masterplan }), first.zone, layout, rowNumbering, defaultSeatNumbering);
        expect(draw(again.section)).toEqual(draw(first.section));
        expect(new Set(again.section.rows.flatMap(r => r.seats).filter(s => !s.isSpace).map(s => s.category))).toEqual(new Set(['vip']));
    });
});

describe('seating plans without a masterplan', () => {
    const createSection = (labels: string[]) => SeatingPlanSection.create({
        rows: labels.map(label => SeatingPlanRow.create({ label, seats: ['1', '2'].map(seat => SeatingPlanSeat.create({ label: seat })) })),
    });

    test('rows that end at the stage are turned, so the first row is at the stage', () => {
        const section = createSection(['C', 'B', 'A']);
        expect(startsAtBack(section)).toBe(true);
        expect(getRowsFromStage(section).map(r => r.label + r.seats.map(s => s.label).join(''))).toEqual(['A21', 'B21', 'C21']);
        expect(startsAtBack(createSection(['A', 'B', 'C']))).toBe(false);
        expect(startsAtBack(createSection(['1', '2', '10']))).toBe(false);
    });

    test('the rows for the stage itself are not a part of the zone, on both sides', () => {
        const stage = () => [SeatingPlanRow.create({ seats: [SeatingPlanSeat.create({ label: 'Podium', type: SeatType.Space })] }), SeatingPlanRow.create({ seats: [] })];
        const before = createSection(['A', 'B']);
        before.rows.unshift(...stage());
        expect(getRowsFromStage(before).map(r => r.label)).toEqual(['A', 'B']);
        const after = createSection(['B', 'A']);
        after.rows.push(...stage().reverse());
        expect(getRowsFromStage(after).map(r => r.label)).toEqual(['A', 'B']);
    });

    test('a zone that leaves the masterplan and comes back keeps its seats', () => {
        const section = createSection(['A', 'B']);
        section.rows = addStageRow(section, 'Podium');
        expect(section.rows[0].seats[0].label).toBe('Podium');
        expect(getRowsFromStage(section).map(r => r.label + r.seats.map(s => s.label).join(''))).toEqual(['A12', 'B12']);
    });
});
