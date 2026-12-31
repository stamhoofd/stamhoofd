import { fitCurve, fitCurvedSeats, getCapacity, getCurve, getNormalHeight, getNormalScale, getSeatGrid, getZoneBox, placeZone, resizeZone, scaleMasterplan, scaleZone, seatSize, setNormalSize, toDegrees, toRadians, usualColumn } from '@stamhoofd/components/views/masterplan/geometry.ts';
import type { SeatingMasterplanZone, SeatingPlan } from '@stamhoofd/structures';
import { isFullCircle, SeatingMasterplan, SeatingMasterplanElementType, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, SeatType } from '@stamhoofd/structures';

import type { RowNumbering, SeatNumbering } from './numbering.ts';
import { applyRowNumbering, applySeatNumbering, getSeatRows } from './numbering.ts';

/** The shapes most halls are made of */
export type ZoneFigure = 'rectangle' | 'wider' | 'narrower' | 'curved' | 'slanted' | 'table' | 'round-table';

export function isTable(figure: ZoneFigure) {
    return figure === 'table' || figure === 'round-table';
}

export type SeatLayout = {
    figure: ZoneFigure;
    rows: number;
    /** Seats in the first and last row. The rows in between follow from these. */
    first: number;
    last: number;
    /** The seats of every row, when they are set one by one */
    counts: number[] | null;
    aisles: 0 | 1 | 2;
    /** Width of an aisle, in seats */
    aisleWidth: number;
    /** The seats between two aisles, or about half of the row when null */
    middle: number | null;
    /** Where shorter rows stand, seen from the back of the zone */
    align: 'middle' | 'left' | 'right';
    /** In degrees, only for that figure */
    curve: number;
    skew: number;
};

/** Room for two seats */
const minimumRowWidth = 2 * usualColumn;

/** From one side of a table to the other, with the table in between */
const usualTableDistance = 78;
/** More seats fit in a large zone, but then it does not look like a table anymore */
const maximumRoundTable = 12;

/** The zone is not curved like this yet, so it still has to be placed in the box that was drawn */
function isNewCurve(zone: SeatingMasterplanZone, { figure, curve }: Pick<SeatLayout, 'figure' | 'curve'>) {
    return figure === 'curved' && (getFigure(zone) !== 'curved' || Math.round(getCurve(zone)) !== Math.round(curve));
}

/** Gives the zone the shape of the figure */
export function shapeZone(original: SeatingMasterplanZone, { figure, curve, skew }: Pick<SeatLayout, 'figure' | 'curve' | 'skew'>): SeatingMasterplanZone {
    const zone = original.clone();
    const getShift = (degrees: number) => zone.height * Math.abs(Math.tan(toRadians(degrees)));
    // The box as it was drawn, along the rows
    const box = { ...getZoneBox(zone), rotation: zone.rotation };
    zone.hasTable = isTable(figure);
    if (figure === 'round-table') {
        if (getFigure(original) !== 'round-table') {
            const outside = Math.min(box.width, box.height) / 2;
            zone.skew = 0;
            zone.radius = Math.max(outside - seatSize, outside / 2);
            zone.width = 2 * Math.PI * zone.radius;
            zone.height = outside - zone.radius;
            // The first seat is at the top
            placeZone(zone, { ...box, rotation: 0 });
        }
        return zone;
    }
    if (zone.skew) {
        Object.assign(box, { width: zone.width + getShift(zone.skew), height: zone.height });
    }
    if (figure === 'curved') {
        if (isNewCurve(original, { figure, curve })) {
            fitCurve(zone, box, Math.max(1, curve));
        }
        return zone;
    }
    // Slanted rows keep their direction and shift, like in the example. They become shorter, so the zone stays inside the box.
    zone.radius = null;
    zone.height = box.height;
    zone.skew = figure === 'slanted' ? skew : 0;
    zone.width = Math.max(minimumRowWidth, box.width - getShift(zone.skew));
    placeZone(zone, { ...box, rotation: box.rotation - zone.skew });
    return zone;
}

/** What fits in the zone as it is drawn, with the distance between the rows of the other zones */
export function getDefaultLayout(zone: SeatingMasterplanZone, figure: ZoneFigure, rowDistance?: number, curve?: number): SeatLayout {
    const shape = { figure, curve: curve ?? (zone.radius === null || zone.hasTable ? 40 : Math.round(zone.width / zone.radius / Math.PI * 180)), skew: zone.skew ? Math.round(zone.skew) : Math.min(20, Math.round(toDegrees(Math.atan2(zone.width / 2, zone.height)))) };
    const shaped = shapeZone(zone, shape);
    const available = (seats: number | undefined) => Math.max(2, seats ?? 10);
    const other = { counts: null, aisles: 0, aisleWidth: 1, middle: null, align: 'middle' } as const;
    if (figure === 'round-table') {
        const seats = Math.min(maximumRoundTable, available(Math.round(Math.PI / Math.atan(usualColumn / 2 / shaped.radius!))));
        return { ...shape, ...other, rows: 1, first: seats, last: seats };
    }
    const capacity = getCapacity(shaped, rowDistance).filter(seats => seats > 0);
    if (figure === 'table') {
        const seats = available(capacity[0]);
        return { ...shape, ...other, rows: 2, first: seats, last: seats };
    }
    const first = available(capacity[0]);
    const last = available(capacity[capacity.length - 1]);
    return {
        ...shape,
        ...other,
        rows: capacity.length || 5,
        first: figure === 'wider' ? Math.max(2, Math.round(first / 3)) : first,
        last: figure === 'narrower' ? Math.max(2, Math.round(last / 3)) : last,
    };
}

/** The seats that are already there, to start from when they are placed again */
export function getCurrentLayout(section: SeatingPlanSection, zone: SeatingMasterplanZone): SeatLayout {
    const counts = getSeatRows(section).map(r => r.seats.filter(s => !s.isSpace).length);
    const [first, last] = [counts[0], counts[counts.length - 1]];
    const figure = getFigure(zone);
    const aisles = getSeatRows(section).map(getAisles);
    const layout: SeatLayout = {
        ...getDefaultLayout(zone, figure !== 'rectangle' || first === last ? figure : (first < last ? 'wider' : 'narrower')),
        rows: counts.length,
        first,
        last,
        aisles: Math.min(2, Math.max(...aisles.map(a => a.length))) as 0 | 1 | 2,
        aisleWidth: getAisleWidth(section) ?? 1,
    };
    layout.middle = layout.aisles === 2 ? getMiddleSeats(section) : null;
    const isRegular = getCounts(layout).every((count, index) => count === counts[index]);
    return { ...layout, counts: isRegular ? null : counts };
}

/** The spaces between the seats of a row. Space at its ends is not an aisle. */
function getAisles(row: SeatingPlanRow) {
    const isSeat = (s: SeatingPlanSeat) => !s.isSpace;
    return row.seats.slice(0, row.seats.findLastIndex(isSeat) + 1).slice(Math.max(0, row.seats.findIndex(isSeat))).filter(s => s.isSpace);
}

/** The value that is used the most */
function getUsual(values: number[]): number | null {
    const count = (value: number) => values.filter(v => v === value).length;
    return values.length ? values.reduce((a, b) => count(b) > count(a) ? b : a) : null;
}

/** The width that most aisles of the zone have, in seats */
export function getAisleWidth(section: SeatingPlanSection) {
    const width = getUsual(section.rows.flatMap(getAisles).map(s => s.blockWidth));
    return width === null ? null : width / 2;
}

/** Makes the aisles with the usual width wider or narrower. Other spaces, such as around a pillar, stay. */
export function setAisleWidth(section: SeatingPlanSection, width: number) {
    const current = getAisleWidth(section);
    for (const aisle of section.rows.flatMap(getAisles)) {
        if (aisle.blockWidth / 2 === current) {
            aisle.blockWidth = Math.max(0.1, width) * 2;
        }
    }
}

/** The seats between two aisles, when that is the same number in every row */
function getMiddleSeats(section: SeatingPlanSection) {
    const numbers = getSeatRows(section).flatMap((row) => {
        const [first, second] = getAisles(row).map(s => row.seats.indexOf(s));
        return second === undefined ? [] : [second - first - 1];
    });
    return new Set(numbers).size === 1 ? numbers[0] : null;
}

/** The figure that a zone already looks like on the plan */
export function getFigure(zone: SeatingMasterplanZone): ZoneFigure {
    if (zone.hasTable) {
        return isFullCircle(zone) ? 'round-table' : 'table';
    }
    return zone.radius !== null ? 'curved' : (zone.skew ? 'slanted' : 'rectangle');
}

/** The price category that all seats of the zone have, or null when they are different */
export function getZoneCategory(section: SeatingPlanSection): string | null {
    const categories = new Set(section.rows.flatMap(r => r.seats).filter(s => s.isValidSeat).map(s => s.category));
    return categories.size === 1 ? [...categories][0] : null;
}

/** The seats of the row in the middle block. In straight rows it is the same everywhere, so the aisles stay straight. Around the stage it grows along. */
export function getMiddle({ aisles, figure, middle }: SeatLayout, counts: number[], count: number) {
    if (aisles !== 2) {
        return 0;
    }
    return middle === null ? Math.floor((figure === 'curved' ? count : Math.min(...counts)) / 2) : Math.min(middle, count);
}

/** The seats of every row, from front to back */
export function getCounts({ counts, rows, first, last }: SeatLayout): number[] {
    return counts?.slice(0, rows) ?? Array.from({ length: rows }, (_, i) => rows > 1 ? Math.round(first + (last - first) * i / (rows - 1)) : first);
}

function createSeats(count: number, category: string | null) {
    return Array.from({ length: count }, () => SeatingPlanSeat.create({ label: '1', category }));
}

/** The hall is drawn over a picture, so the zones already have their real place */
export function isTraced(seatingPlan: SeatingPlan) {
    return !!seatingPlan.masterplan?.elements.some(e => e.type === SeatingMasterplanElementType.Image);
}

/** The distance between the rows of another zone, which is most likely the same in the whole hall */
export function getRowDistance(seatingPlan: SeatingPlan, sectionId: string) {
    for (const zone of seatingPlan.masterplan?.zones ?? []) {
        const section = seatingPlan.sections.find(s => s.id === zone.sectionId);
        if (section && zone.sectionId !== sectionId && !zone.hasTable && section.rows.length > 1) {
            return getSeatGrid(section, zone).row;
        }
    }
    return undefined;
}

/**
 * On a picture the seats fill the zone exactly as it was drawn. The first zone decides how large the whole plan is, so seats have
 * their normal size on every plan. Without a picture all seats have the same size, and the zone gets the size of its seats.
 */
export function fitZone(seatingPlan: SeatingPlan, section: SeatingPlanSection, original: SeatingMasterplanZone): { zone: SeatingMasterplanZone; masterplan: SeatingMasterplan } {
    const masterplan = seatingPlan.masterplan ?? SeatingMasterplan.create({});
    const isFirst = !seatingPlan.sections.some(s => s.id !== section.id && s.seatCount && masterplan.zones.some(z => z.sectionId === s.id));
    const scale = isTraced(seatingPlan) && isFirst ? getNormalScale(section, original) : 1;
    const zone = scaleZone(original, scale);
    const box = getZoneBox(zone);
    if (!isTraced(seatingPlan)) {
        setNormalSize(zone, section);
        zone.height = getNormalHeight(section, zone.height);
        placeZone(zone, box);
    } else {
        resizeZone(zone, section, box);
    }
    const { zones, elements } = scale === 1 ? masterplan : scaleMasterplan(masterplan, scale);
    return { zone, masterplan: SeatingMasterplan.create({ zones: zones.map(z => z.sectionId === zone.sectionId ? zone : z), elements }) };
}

/** The seats and the zone in which they fit */
export function generateSeats(seatingPlan: SeatingPlan, original: SeatingMasterplanZone, layout: SeatLayout, rowNumbering: RowNumbering, seatNumbering: SeatNumbering): { section: SeatingPlanSection; zone: SeatingMasterplanZone; masterplan: SeatingMasterplan } {
    const existing = seatingPlan.sections.find(s => s.id === original.sectionId);
    const category = (existing && getZoneCategory(existing)) ?? seatingPlan.categories[0]?.id ?? null;
    const counts = getCounts(layout);
    const longest = Math.max(...counts);
    const createAisle = (seats: number) => SeatingPlanSeat.create({ type: SeatType.Space, blockWidth: seats * 2 });
    const section = SeatingPlanSection.create({
        id: original.sectionId,
        rows: counts.map((count) => {
            const missing = layout.align === 'middle' || count === longest ? [] : [createAisle(longest - count)];
            if (!layout.aisles) {
                const seats = createSeats(count, category);
                return SeatingPlanRow.create({ seats: layout.align === 'left' ? [...seats, ...missing] : [...missing, ...seats] });
            }
            const middle = getMiddle(layout, counts, count);
            const left = Math.ceil((count - middle) / 2);
            const right = count - middle - left;
            return SeatingPlanRow.create({
                seats: [
                    ...createSeats(left, category),
                    createAisle(layout.aisleWidth),
                    ...(layout.aisles === 2 ? [...createSeats(middle, category), createAisle(layout.aisleWidth)] : []),
                    ...createSeats(right, category),
                    // As wide as the seat that is missing on this side, so the aisles stay straight
                    ...(right < left ? [createAisle(1)] : []),
                ],
            });
        }),
    });

    const shaped = shapeZone(original, layout);
    if (layout.figure === 'table' && getFigure(original) !== 'table' && !isTraced(seatingPlan)) {
        const box = getZoneBox(shaped);
        shaped.height = seatSize + usualTableDistance;
        placeZone(shaped, box);
    }
    if (isTraced(seatingPlan) && (isNewCurve(original, layout) || (layout.figure === 'round-table' && getFigure(original) !== 'round-table'))) {
        // Before the seats have a number, they are seats too
        fitCurvedSeats(shaped, section, { ...getZoneBox(original), rotation: original.rotation });
    }
    const { zone, masterplan } = fitZone(seatingPlan, section, shaped);
    applyRowNumbering(section, rowNumbering);
    applySeatNumbering(section, zone, seatNumbering, seatingPlan);
    return { section, zone, masterplan };
}

/** In other seating plans the stage is a row of its own, usually at the bottom. On the masterplan the first row is always at the stage. */
export function startsAtBack(section: SeatingPlanSection) {
    const isSeatRow = (row: SeatingPlanRow) => row.seats.some(s => !s.isSpace);
    const first = section.rows.findIndex(isSeatRow);
    const last = section.rows.findLastIndex(isSeatRow);
    if (first === -1) {
        return false;
    }
    const stage = section.rows.findIndex(row => !isSeatRow(row) && row.seats.some(s => s.label.trim()));
    if (stage !== -1) {
        return stage > first;
    }
    const [front, back] = [section.rows[first].label, section.rows[last].label];
    return front.localeCompare(back, undefined, { numeric: true }) > 0;
}

/** The rows for the masterplan: from the stage to the back, without the rows for the stage itself */
export function getRowsFromStage(section: SeatingPlanSection) {
    const rows = section.rows.map(r => r.clone());
    if (startsAtBack(section)) {
        rows.reverse();
        rows.forEach(r => r.seats.reverse());
    }
    return rows.slice(Math.max(0, rows.findIndex(row => row.seats.some(s => !s.isSpace))));
}

/** Without a masterplan the stage is a row again, so everybody sees where the front is */
export function addStageRow(section: SeatingPlanSection, stage: string) {
    return [
        SeatingPlanRow.create({ seats: [SeatingPlanSeat.create({ label: stage, grow: 1, type: SeatType.Space })] }),
        SeatingPlanRow.create({ seats: [] }),
        ...section.rows.map(r => r.clone()),
    ];
}
