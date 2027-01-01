import { ReservedSeat, SeatingMasterplan, SeatingMasterplanElement, SeatingMasterplanElementType, SeatingMasterplanPoint, SeatingMasterplanZone, SeatingPlan, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';

import { findMasterplanProblem, findMovedSeats, getZoneProblem, hasValidSizes } from './validateMasterplan.ts';

function createSection(name: string, rows: Record<string, string[]>) {
    return SeatingPlanSection.create({
        name: TranslatedString.create(name),
        rows: Object.entries(rows).map(([label, seats]) => SeatingPlanRow.create({ label, seats: seats.map(seat => SeatingPlanSeat.create({ label: seat })) })),
    });
}

describe('getZoneProblem', () => {
    const hasProblem = (...sections: SeatingPlanSection[]) => getZoneProblem(sections[0], SeatingPlan.create({ sections })) !== null;

    test('every seat needs its own number', () => {
        expect(hasProblem(createSection('Parterre', { A: ['1', '2'], B: ['1', '2'] }))).toBe(false);
        expect(hasProblem(createSection('Parterre', { A: ['1', '1'] }))).toBe(true);
        expect(hasProblem(createSection('Parterre', { A: ['1', ''] }))).toBe(true);
        expect(hasProblem(createSection('Parterre', { '': ['1'], 'B': ['2'] }))).toBe(true);
    });

    test('only a hall with several zones needs their names', () => {
        expect(hasProblem(createSection('', { A: ['1'] }))).toBe(false);
        expect(hasProblem(createSection('', { A: ['1'] }), createSection('Balkon', { A: ['1'] }))).toBe(true);
    });

    test('zones with the same name can not have the same seats', () => {
        expect(hasProblem(createSection('Parterre', { A: ['1'] }), createSection('Parterre', { A: ['2'] }))).toBe(false);
        expect(hasProblem(createSection('Parterre', { A: ['1'] }), createSection('Parterre', { A: ['1'] }))).toBe(true);
    });

    test('without rows, a number can exist only once in all zones without rows', () => {
        const table = createSection('Tafel 1', { '': ['1', '2'] });
        expect(hasProblem(table)).toBe(false);
        expect(hasProblem(table, createSection('Tafel 2', { '': ['3', '4'] }))).toBe(false);
        expect(hasProblem(table, createSection('Tafel 2', { '': ['2', '3'] }))).toBe(true);
        expect(hasProblem(createSection('Tafel 1', { '': ['1', '1'] }))).toBe(true);
        // A space is not a row, but not the same as no row either
        expect(hasProblem(createSection('Tafel 1', { ' ': ['1', '2'] }))).toBe(true);
        // A1 is not the same place as 1
        expect(hasProblem(table, createSection('Parterre', { A: ['1', '2'] }))).toBe(false);
    });

    test('zones with the same name in one language can not have the same seats', () => {
        const [left, right] = [createSection('Links', { A: ['1'] }), createSection('Rechts', { A: ['1'] })];
        left.name = TranslatedString.create({ nl: 'Links', fr: 'Parterre' });
        expect(hasProblem(left, right)).toBe(false);
        right.name = TranslatedString.create({ nl: 'Rechts', fr: 'Parterre' });
        expect(getZoneProblem(left, SeatingPlan.create({ sections: [left, right] }))).toContain('Rechts');
    });

    test('a zone needs a name in every language that was added', () => {
        const zone = createSection('Parterre', { A: ['1'] });
        zone.name = TranslatedString.create({ nl: 'Parterre', fr: '' });
        expect(hasProblem(zone, createSection('Balkon', { A: ['1'] }))).toBe(true);
    });

    test('only the given zones are checked', () => {
        const [good, bad] = [createSection('Parterre', { A: ['1'] }), createSection('Balkon', { A: ['1', '1'] })];
        const seatingPlan = SeatingPlan.create({ sections: [good, bad] });
        expect(findMasterplanProblem(seatingPlan, [good.id])).toBeNull();
        expect(findMasterplanProblem(seatingPlan, [good.id, bad.id])?.sectionId).toBe(bad.id);
    });
});

describe('findMovedSeats', () => {
    const zone = SeatingMasterplanZone.create({ width: 600, height: 300 });
    const before = createSection('Parterre', { A: ['1', '2', '3', '4'], B: ['1', '2', '3', '4'] });
    const findMoved = (row: string, seat: string, after: SeatingPlanSection, size = {}) => findMovedSeats(
        [ReservedSeat.create({ section: before.id, row, seat })],
        { section: before, zone },
        { section: after, zone: SeatingMasterplanZone.create({ width: 600, height: 300, ...size }) },
    ).length === 1;

    test('a seat that is gone or whose number is on another chair', () => {
        expect(findMoved('B', '1', createSection('Parterre', { A: ['1', '2', '3', '4'] }))).toBe(true);
        expect(findMoved('A', '1', createSection('Parterre', { A: ['4', '3', '2', '1'], B: ['1', '2', '3', '4'] }))).toBe(true);
        expect(findMoved('B', '1', createSection('Parterre', { B: ['1', '2', '3', '4'], A: ['1', '2', '3', '4'] }))).toBe(true);
    });

    test('other seats can change, and the whole zone can grow', () => {
        expect(findMoved('A', '1', createSection('Parterre', { A: ['1', '2', '3', '4', '5'], C: ['1'] }))).toBe(false);
        expect(findMoved('A', '1', before.clone(), { width: 900, height: 500 })).toBe(false);
    });
});

test('a file with sizes that can not be drawn is refused', () => {
    const check = (zone: Partial<SeatingMasterplanZone>, element: Partial<SeatingMasterplanElement> = {}, seat: Partial<SeatingPlanSeat> = {}) => hasValidSizes(SeatingPlan.create({
        sections: [SeatingPlanSection.create({ rows: [SeatingPlanRow.create({ seats: [SeatingPlanSeat.create(seat)] })] })],
        masterplan: SeatingMasterplan.create({
            zones: [SeatingMasterplanZone.create({ sectionId: '', ...zone })],
            elements: [SeatingMasterplanElement.create(element)],
        }),
    }));
    expect(check({})).toBe(true);
    expect(check({ width: 0 })).toBe(false);
    expect(check({ height: -10 })).toBe(false);
    expect(check({ radius: 0 })).toBe(false);
    expect(check({ radius: 0.001 })).toBe(false);
    expect(check({ radius: 400 })).toBe(true);
    expect(check({ width: 2 * Math.PI * 40, radius: 40 })).toBe(true);
    expect(check({ width: 7 * 40, radius: 40 })).toBe(false);
    expect(check({}, {}, { blockWidth: -2 })).toBe(false);
    expect(check({ seatGap: 500 })).toBe(false);
    expect(check({}, { height: 0 })).toBe(false);
    const points = [SeatingMasterplanPoint.create({}), SeatingMasterplanPoint.create({ x: 100 })];
    expect(check({}, { type: SeatingMasterplanElementType.Line, height: 0, points })).toBe(true);
    expect(check({}, { type: SeatingMasterplanElementType.Line, points: [] })).toBe(false);
});
