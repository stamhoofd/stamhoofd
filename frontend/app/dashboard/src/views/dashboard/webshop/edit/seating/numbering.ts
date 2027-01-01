import { getLocalSeats } from '@stamhoofd/components/views/masterplan/geometry.ts';
import type { SeatingMasterplanZone, SeatingPlan, SeatingPlanRow, SeatingPlanSection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

/**
 * `middle` has odd numbers on one side of the middle and even numbers on the other side, starting in the middle. `outside`
 * is the same but starts at both ends of the row.
 */
export type SeatOrder = 'all' | 'odd' | 'even' | 'middle' | 'outside';

export type SeatNumbering = {
    order: SeatOrder;
    /** Starts at the right, seen from the back of the zone. For `middle` and `outside`: the odd numbers are on the right. */
    fromRight: boolean;
    start: number;
    /** The first number of every row, from front to back, when these are set one by one */
    starts: number[] | null;
    /** Every row continues after the highest number of the same row in this zone */
    afterSectionId: string | null;
    /** Every row continues after the row in front of it, for a zone without row labels */
    continueRows: boolean;
};

export type RowNumbering = {
    /** Letter or number of the first row. Empty when the rows have no label. */
    first: string;
    fromBack: boolean;
    /** Letters that are not used, such as IO because these look like 1 and 0 */
    skipLetters: string;
};

export const defaultSeatNumbering: SeatNumbering = { order: 'all', fromRight: false, start: 1, starts: null, afterSectionId: null, continueRows: false };

/**
 * The uuid of every seat without a number, or with one that another seat in its row has too. Without row labels all rows count as
 * one, and `taken` are the numbers of the other zones.
 */
export function getInvalidSeats(rows: SeatingPlanRow[], taken = new Set<string>()) {
    const invalid = new Set<string>();
    for (const rowSeats of hasNoRowLabels(rows) ? [rows.flatMap(r => r.seats)] : rows.map(r => r.seats)) {
        const seats = new Map<string, string>();
        for (const { uuid, label } of rowSeats.filter(s => !s.isSpace)) {
            const slug = Formatter.slug(label);
            const same = seats.get(slug);
            if (!slug || same || taken.has(slug)) {
                invalid.add(uuid);
            }
            if (same) {
                invalid.add(same);
            }
            seats.set(slug, uuid);
        }
    }
    return invalid;
}

// -- Rows

/** 1 = A, 26 = Z, 27 = AA */
function toLetters(value: number): string {
    return value <= 0 ? '' : toLetters(Math.floor((value - 1) / 26)) + String.fromCharCode(65 + (value - 1) % 26);
}

function fromLetters(letters: string) {
    return [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
}

export function isRowLabel(label: string) {
    return /^(?:[A-Z]{1,2}|\d{1,3})$/.test(label);
}

export function isLetter(label: string) {
    return /^[A-Z]+$/.test(label);
}

export function getRowLabels(count: number, { first, fromBack, skipLetters }: RowNumbering): string[] {
    if (!first) {
        return Array.from({ length: count }, () => '');
    }
    const labels: string[] = [];
    const letters = isLetter(first);
    const start = letters ? fromLetters(first) : parseInt(first);
    // Stops when every letter is skipped
    for (let value = start; labels.length < count && value < start + 20 * (count + 26); value++) {
        const label = letters ? toLetters(value) : value.toString();
        if (!letters || ![...label].some(letter => skipLetters.includes(letter))) {
            labels.push(label);
        }
    }
    return fromBack ? labels.reverse() : labels;
}

function hasSeats(row: SeatingPlanRow) {
    return row.seats.some(s => !s.isSpace);
}

/** Rows without seats are an aisle and have no letter */
export function getSeatRows(section: SeatingPlanSection) {
    return section.rows.filter(hasSeats);
}

/** Such as the seats around a table: they only have a number, which no other seat of the seating plan can have */
export function hasNoRowLabels(rows: SeatingPlanRow[]) {
    const seatRows = rows.filter(hasSeats);
    return seatRows.length > 0 && seatRows.every(r => !r.label);
}

/** How the rows are numbered now, or null when somebody chose their own letters */
export function detectRowNumbering(section: SeatingPlanSection): RowNumbering | null {
    if (hasNoRowLabels(section.rows)) {
        return { first: '', fromBack: false, skipLetters: '' };
    }
    const labels = getSeatRows(section).map(r => r.label);
    // The letters that nobody uses between the first and the last one
    const single = labels.filter(l => /^[A-Z]$/.test(l)).sort();
    const missing = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter(l => l > single[0] && l < single[single.length - 1] && !single.includes(l)).join('');
    for (const skipLetters of new Set(['', missing, 'IO'])) {
        for (const fromBack of [false, true]) {
            const numbering: RowNumbering = { first: labels[fromBack ? labels.length - 1 : 0] ?? '', fromBack, skipLetters };
            if (isRowLabel(numbering.first) && isSame(getRowLabels(labels.length, numbering), labels)) {
                return numbering;
            }
        }
    }
    return null;
}

/** The first row after the ones of the other blocks of the same zone */
export function getFirstFreeRow(seatingPlan: SeatingPlan, section: SeatingPlanSection) {
    const used = seatingPlan.sections.filter(s => s.id !== section.id && s.name.isEqualInSomeLanguage(section.name)).flatMap(s => s.rows.map(r => r.label)).filter(isLetter);
    return toLetters(Math.max(0, ...used.map(fromLetters)) + 1);
}

// -- Seats

function isSame(a: string[], b: string[]) {
    return a.length === b.length && a.every((label, index) => label === b[index]);
}

/** `places` is where the seats of the row are, from left to right, with 0 in the middle of the zone */
function getSeatLabels(places: number[], { order, fromRight }: SeatNumbering, start: number): string[] {
    const count = places.length;
    if (order === 'middle' || order === 'outside') {
        // A seat exactly in the middle belongs to the odd numbers
        const left = places.filter(x => fromRight ? x < -1 : x <= 1).length;
        if (order === 'outside') {
            const first = (even: boolean) => start + ((start % 2 === 0) === even ? 0 : 1);
            return places.map((_, i) => (i < left ? first(fromRight) + 2 * i : first(!fromRight) + 2 * (count - 1 - i)).toString());
        }
        const [leftStart, rightStart] = fromRight ? [2, 1] : [1, 2];
        return places.map((_, i) => (i < left ? leftStart + 2 * (left - 1 - i) : rightStart + 2 * (i - left)).toString());
    }
    const step = order === 'all' ? 1 : 2;
    const first = order === 'all' || (start % 2 === 1) === (order === 'odd') ? start : start + 1;
    return places.map((_, i) => (first + step * (fromRight ? count - 1 - i : i)).toString());
}

function getStart(row: SeatingPlanRow, index: number, numbering: SeatNumbering, seatingPlan: SeatingPlan) {
    const after = seatingPlan.sections.find(s => s.id === numbering.afterSectionId);
    if (!after) {
        return numbering.starts?.[index] ?? numbering.start;
    }
    const numbers = after.rows.filter(r => r.label === row.label).flatMap(r => r.seats).filter(s => !s.isSpace).map(s => parseInt(s.label)).filter(n => n > 0);
    return Math.max(0, ...numbers) + 1;
}

/** The first number after the ones in these zones. Zones with rows do not count: A1 is not the same as 1. */
export function getFirstFreeSeat(sections: SeatingPlanSection[]) {
    return sections.filter(s => hasNoRowLabels(s.rows)).flatMap(s => s.rows).flatMap(r => r.seats).filter(s => !s.isSpace).reduce((highest, { label }) => Math.max(highest, parseInt(label) || 0), 0) + 1;
}

/** Copied seats keep their order, but their numbers start here */
export function moveNumbers(rows: SeatingPlanRow[], start: number) {
    const seats = rows.flatMap(r => r.seats).filter(s => !s.isSpace && /^\d+$/.test(s.label));
    const lowest = seats.reduce((lowest, { label }) => Math.min(lowest, parseInt(label)), Infinity);
    for (const seat of seats) {
        seat.label = (parseInt(seat.label) - lowest + start).toString();
    }
}

/** Labels of the seats of every row, without the aisles */
function getLabels(section: SeatingPlanSection, numbering: SeatNumbering, seatingPlan: SeatingPlan, places: Map<SeatingPlanRow, number[]>) {
    let next = numbering.start;
    return getSeatRows(section).map((row, index) => {
        const labels = getSeatLabels(places.get(row)!, numbering, numbering.continueRows ? next : getStart(row, index, numbering, seatingPlan));
        next = Math.max(next, ...labels.map(label => parseInt(label) + 1));
        return labels;
    });
}

function getPlaces(section: SeatingPlanSection, zone: SeatingMasterplanZone) {
    // The place of a seat without a number is asked too
    const copy = section.clone();
    const rows = new Map(copy.rows.map((row, index) => [row, section.rows[index]]));
    copy.rows.forEach(r => r.seats.forEach((s) => {
        if (!s.isSpace) {
            s.label = '1';
        }
    }));
    const places = new Map<SeatingPlanRow, number[]>();
    for (const { row, straight } of getLocalSeats(copy, zone)) {
        const original = rows.get(row)!;
        places.set(original, [...(places.get(original) ?? []), straight.x]);
    }
    return places;
}

export function applySeatNumbering(section: SeatingPlanSection, zone: SeatingMasterplanZone, numbering: SeatNumbering, seatingPlan: SeatingPlan) {
    const labels = getLabels(section, numbering, seatingPlan, getPlaces(section, zone));
    getSeatRows(section).forEach((row, index) => row.seats.filter(s => !s.isSpace).forEach((seat, i) => seat.label = labels[index][i]));
}

export function applyRowNumbering(section: SeatingPlanSection, numbering: RowNumbering) {
    const rows = getSeatRows(section);
    const labels = getRowLabels(rows.length, numbering);
    rows.forEach((row, index) => row.label = labels[index] ?? '');
}

/** Zones with some of the same rows, in which the numbers can continue */
export function getNeighbours(seatingPlan: SeatingPlan, section: SeatingPlanSection) {
    const labels = getSeatRows(section).map(r => r.label);
    return seatingPlan.sections.filter(s => s.id !== section.id && s.rows.some(r => labels.includes(r.label)));
}

/** How the seats are numbered now, or null when somebody chose their own numbers */
export function detectSeatNumbering(section: SeatingPlanSection, zone: SeatingMasterplanZone, seatingPlan: SeatingPlan): SeatNumbering | null {
    const current = getSeatRows(section).map(r => r.seats.filter(s => !s.isSpace).map(s => s.label));
    const numbers = (current[0] ?? []).map(label => parseInt(label)).filter(n => n > 0);
    if (!numbers.length) {
        return null;
    }
    const places = getPlaces(section, zone);
    const noRowLabels = hasNoRowLabels(section.rows);
    const neighbours = noRowLabels ? [] : getNeighbours(seatingPlan, section).map(s => s.id);
    const matches = (numbering: SeatNumbering) => getLabels(section, numbering, seatingPlan, places).every((labels, index) => isSame(labels, current[index]));
    // A block that starts at 11 most likely continues after the 10 seats of the block next to it
    for (const afterSectionId of Math.min(...numbers) > 2 ? [...neighbours, null] : [null, ...neighbours]) {
        for (const order of ['all', 'odd', 'even', 'middle', 'outside'] as const) {
            for (const fromRight of [false, true]) {
                const numbering: SeatNumbering = { order, fromRight, start: Math.min(...numbers), starts: null, afterSectionId, continueRows: false };
                if (matches(numbering)) {
                    return order === 'middle' ? { ...numbering, start: 1, afterSectionId: null } : numbering;
                }
                if (noRowLabels && order !== 'middle' && matches({ ...numbering, continueRows: true })) {
                    return { ...numbering, continueRows: true };
                }
            }
        }
    }

    // Every row has its own first number
    const starts = current.map(labels => Math.min(...labels.map(label => parseInt(label)).filter(n => n > 0)));
    if (!starts.every(Number.isFinite)) {
        return null;
    }
    for (const order of ['all', 'odd', 'even', 'outside'] as const) {
        for (const fromRight of [false, true]) {
            const numbering: SeatNumbering = { order, fromRight, start: Math.min(...starts), starts, afterSectionId: null, continueRows: false };
            if (matches(numbering)) {
                return numbering;
            }
        }
    }
    return null;
}
