import { SeatType, SeatingMasterplanZone, SeatingPlan, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';

import type { SeatNumbering } from './numbering.ts';
import { applyRowNumbering, applySeatNumbering, defaultSeatNumbering, detectRowNumbering, detectSeatNumbering, getFirstFreeRow, getFirstFreeSeat, getInvalidSeats, getRowLabels, moveNumbers } from './numbering.ts';

/** '-' is a seat and ' ' is an aisle of one seat wide */
function createSection(rows: string[], name = 'Parterre') {
    return SeatingPlanSection.create({
        name: TranslatedString.create(name),
        rows: rows.map(seats => SeatingPlanRow.create({
            seats: [...seats].map(char => SeatingPlanSeat.create(char === ' ' ? { type: SeatType.Space, blockWidth: 2 } : { label: '1' })),
        })),
    });
}

function number(section: SeatingPlanSection, numbering: Partial<SeatNumbering>, seatingPlan = SeatingPlan.create({ sections: [section] })) {
    const zone = SeatingMasterplanZone.create({ sectionId: section.id });
    const full = { ...defaultSeatNumbering, ...numbering };
    applySeatNumbering(section, zone, full, seatingPlan);
    return {
        labels: section.rows.map(r => r.seats.filter(s => !s.isSpace).map(s => s.label).join(' ')),
        detected: detectSeatNumbering(section, zone, seatingPlan),
    };
}

test('a seat needs a number that no other seat in its row has', () => {
    const { rows } = createSection(['--- ---', '--']);
    const labels = [['1', 'a', '', '', 'A', '2', 'a'], ['1', '3']];
    rows.forEach((row, r) => {
        row.label = ['A', 'B'][r];
        row.seats.forEach((seat, s) => seat.label = labels[r][s]);
    });

    const invalid = getInvalidSeats(rows);
    // The aisle has no number either, and the 1 of the other row does not count
    expect(rows.map(row => row.seats.map(seat => invalid.has(seat.uuid)))).toEqual([[false, true, true, false, true, false, true], [false, false]]);
});

describe('rows', () => {
    test('when every letter is skipped the rows stay empty, so they are marked as wrong', () => {
        const section = createSection(['--', '--']);
        applyRowNumbering(section, { first: 'A', fromBack: false, skipLetters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' });
        expect(section.rows.map(r => r.label)).toEqual(['', '']);
    });

    test('skipped letters are not used, and letters continue after Z', () => {
        expect(getRowLabels(4, { first: 'H', fromBack: false, skipLetters: 'IJ' })).toEqual(['H', 'K', 'L', 'M']);
        expect(getRowLabels(3, { first: 'Z', fromBack: false, skipLetters: '' })).toEqual(['Z', 'AA', 'AB']);
        expect(getRowLabels(3, { first: '9', fromBack: true, skipLetters: '' })).toEqual(['11', '10', '9']);
    });

    test('the numbering of existing rows is recognized', () => {
        const section = createSection(['--', '--', '--', '--']);
        for (const numbering of [{ first: 'H', fromBack: false, skipLetters: 'J' }, { first: 'C', fromBack: true, skipLetters: '' }]) {
            applyRowNumbering(section, numbering);
            expect(detectRowNumbering(section)).toEqual(numbering);
        }
        section.rows[1].label = 'VIP';
        expect(detectRowNumbering(section)).toBeNull();
    });

    test('a block with the same name continues with the next free letter', () => {
        const front = createSection(['--', '--']);
        applyRowNumbering(front, { first: 'A', fromBack: false, skipLetters: '' });
        const back = createSection(['--']);
        expect(getFirstFreeRow(SeatingPlan.create({ sections: [front, back] }), back)).toBe('C');
    });
});

describe('seats', () => {
    test.each<[Partial<SeatNumbering>, string]>([
        [{}, '1 2 3 4 5'],
        [{ fromRight: true, start: 11 }, '15 14 13 12 11'],
        [{ order: 'odd' }, '1 3 5 7 9'],
        [{ order: 'even', start: 2 }, '2 4 6 8 10'],
        [{ order: 'middle' }, '5 3 1 2 4'],
        [{ order: 'middle', fromRight: true }, '4 2 1 3 5'],
        [{ order: 'outside' }, '1 3 5 4 2'],
    ])('%o', (numbering, expected) => {
        const { labels, detected } = number(createSection(['-----']), numbering);
        expect(labels).toEqual([expected]);
        expect(detected).toMatchObject(numbering);
    });

    test('an aisle does not use a number', () => {
        expect(number(createSection(['-- --']), {}).labels).toEqual(['1 2 3 4']);
    });

    test('every row can have its own first number', () => {
        const { labels, detected } = number(createSection(['---', '----']), { starts: [15, 17] });
        expect(labels).toEqual(['15 16 17', '17 18 19 20']);
        expect(detected).toMatchObject({ order: 'all', starts: [15, 17] });
    });

    test('the numbers continue after the same row of another zone', () => {
        const left = createSection(['---', '-----'], 'Links');
        const right = createSection(['--', '--'], 'Rechts');
        for (const section of [left, right]) {
            applyRowNumbering(section, { first: 'A', fromBack: false, skipLetters: '' });
        }
        const seatingPlan = SeatingPlan.create({ sections: [left, right] });
        number(left, {}, seatingPlan);
        const { labels, detected } = number(right, { afterSectionId: left.id }, seatingPlan);
        expect(labels).toEqual(['4 5', '6 7']);
        expect(detected?.afterSectionId).toBe(left.id);
    });

    test('numbers that were chosen one by one have no numbering', () => {
        const section = createSection(['---']);
        section.rows[0].seats.forEach((seat, i) => seat.label = ['3', '9', '4'][i]);
        expect(detectSeatNumbering(section, SeatingMasterplanZone.create({ sectionId: section.id }), SeatingPlan.create({ sections: [section] }))).toBeNull();
    });
});

describe('without row labels', () => {
    const noRows = { first: '', fromBack: false, skipLetters: '' };

    test('the numbers continue in the next row', () => {
        const section = createSection(['---', '---']);
        applyRowNumbering(section, noRows);
        const { labels, detected } = number(section, { start: 5, continueRows: true });
        expect(labels).toEqual(['5 6 7', '8 9 10']);
        expect(detected).toMatchObject({ order: 'all', start: 5, continueRows: true });
        expect(detectRowNumbering(section)).toEqual(noRows);
    });

    test('a number can not come back in another row or in one of the taken numbers', () => {
        const { rows } = createSection(['--', '--']);
        const labels = [['1', '2'], ['2', '3']];
        rows.forEach((row, r) => row.seats.forEach((seat, s) => seat.label = labels[r][s]));
        const getInvalid = (taken?: Set<string>) => {
            const invalid = getInvalidSeats(rows, taken);
            return rows.map(row => row.seats.map(seat => invalid.has(seat.uuid)));
        };
        expect(getInvalid()).toEqual([[false, true], [true, false]]);
        expect(getInvalid(new Set(['1']))).toEqual([[true, true], [true, false]]);
    });

    test('a copy continues after the other tables, and not after zones with rows', () => {
        const table = createSection(['---']);
        number(table, { start: 4 });
        const stalls = createSection(['---']);
        stalls.rows[0].label = 'A';
        number(stalls, { start: 90 });
        const start = getFirstFreeSeat([table, stalls]);
        expect(start).toBe(7);
        const copy = table.clone();
        moveNumbers(copy.rows, start);
        expect(copy.rows[0].seats.map(s => s.label)).toEqual(['7', '8', '9']);
    });
});
