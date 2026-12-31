import type { SeatingMasterplan, SeatingPlan, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection } from '@stamhoofd/structures';
import { isFullCircle } from '@stamhoofd/structures';
import { toRaw } from 'vue';

import type { Point } from './camera.ts';
import { rotate } from './camera.ts';
import type { LocalSeat } from './geometry.ts';
import { getLocalSeats, getPlace, getRowEnds, getTableOutlines } from './geometry.ts';

export type SceneSeat = Point & {
    /** Turned towards the stage in a curved row, on top of the rotation of its block (in radians) */
    angle: number;
    key: string;
    section: SeatingPlanSection;
    row: SeatingPlanRow;
    seat: SeatingPlanSeat;
    width: number;
    height: number;
    color: string;
    adminOnly: boolean;
};

export type RowEnd = Point & { direction: Point; hasRoom: boolean };

export type SceneRow = {
    label: string;
    /** The middle of every seat */
    points: Point[];
    /** Where the letter of the row stands on the left and right, and in which direction it moves away from the seats */
    ends: [RowEnd, RowEnd];
    curved: boolean;
};

export type SceneBlock = {
    /** In radians */
    rotation: number;
    /** The corners of every table */
    tables: Point[][];
    seats: SceneSeat[];
    rows: SceneRow[];
};

/** Blocks with the same name are one zone for the customer */
export type SceneZone = {
    name: string;
    rotation: number;
    blocks: SceneBlock[];
    seats: SceneSeat[];
    center: Point;
};

export type Scene = { zones: SceneZone[]; seats: SceneSeat[] };

/** A label can contain any character that fits on one line, so only a new line keeps row 1 seat 2/3 apart from row 1/2 seat 3 */
export function seatKey(section: string, row: string, seat: string) {
    return section + '\n' + row + '\n' + seat;
}

export function buildScene(plan: SeatingPlan, masterplan: SeatingMasterplan): Scene {
    const zones = new Map<string, SceneZone>();

    for (const placement of masterplan.zones) {
        const section = toRaw(plan.sections.find(s => s.id === placement.sectionId));
        if (!section) {
            continue;
        }
        const rotation = placement.rotation / 180 * Math.PI;
        const toWorld = (local: Point): Point => {
            const p = rotate(local, rotation);
            return { x: placement.x + p.x, y: placement.y + p.y };
        };

        const block: SceneBlock = { rotation, tables: getTableOutlines(section, placement).map(table => table.map(toWorld)), seats: [], rows: [] };
        const rows = new Map<SeatingPlanRow, LocalSeat[]>();
        for (const local of getLocalSeats(section, placement)) {
            const { row, seat, width, height, angle } = local;
            block.seats.push({
                ...toWorld(local),
                key: seatKey(section.id, row.label, seat.label),
                section, row, seat, width, height, angle,
                color: plan.getSeatColor(seat),
                adminOnly: plan.categories.find(c => c.id === seat.category)?.adminOnly ?? false,
            });
            rows.set(row, [...(rows.get(row) ?? []), local]);
        }
        const rowEnds = getRowEnds(section, placement);
        for (const [row, seats] of rows) {
            const getEnd = ({ x, y }: Point, side: 1 | -1): RowEnd => {
                const p = toWorld(getPlace({ x, y }, placement));
                const next = toWorld(getPlace({ x: x + side, y }, placement));
                const length = Math.hypot(next.x - p.x, next.y - p.y);
                return { ...p, direction: { x: (next.x - p.x) / length, y: (next.y - p.y) / length }, hasRoom: !isFullCircle(placement) };
            };
            const { left, right } = rowEnds.get(row)!;
            block.rows.push({ label: row.label, ends: [getEnd(left, -1), getEnd(right, 1)], curved: placement.radius !== null, points: seats.map(toWorld) });
        }

        const name = section.name.toString();
        const zone = zones.get(name) ?? { name, rotation, blocks: [], seats: [], center: { x: 0, y: 0 } };
        zone.blocks.push(block);
        zone.seats.push(...block.seats);
        zones.set(name, zone);
    }

    const list = [...zones.values()].filter(z => z.seats.length);
    const blocks = list.flatMap(z => z.blocks);
    for (const block of blocks) {
        const others = blocks.filter(b => b !== block).flatMap(b => b.seats);
        for (const end of block.rows.flatMap(r => r.ends)) {
            const p = { x: end.x + end.direction.x * 16, y: end.y + end.direction.y * 16 };
            end.hasRoom &&= !others.some(s => Math.hypot(s.x - p.x, s.y - p.y) < s.width / 2 + 7);
        }
    }
    for (const zone of list) {
        // The camera turns to the largest block, unless the zone stands around the stage: then no side is the right one
        const largest = zone.blocks.reduce((a, b) => b.seats.length > a.seats.length ? b : a);
        const isAround = zone.blocks.some(a => zone.blocks.some(b => Math.cos(a.rotation - b.rotation) < -0.01));
        zone.rotation = isAround ? 0 : largest.rotation;
        zone.center = {
            x: zone.seats.reduce((sum, s) => sum + s.x, 0) / zone.seats.length,
            y: zone.seats.reduce((sum, s) => sum + s.y, 0) / zone.seats.length,
        };
        if (zone.blocks.length === 1 && !largest.tables.length && largest.rows.some(r => r.curved)) {
            // The average of a wide curve is in front of its rows
            const { center } = zone;
            const { x, y } = zone.seats.reduce((a, b) => Math.hypot(b.x - center.x, b.y - center.y) < Math.hypot(a.x - center.x, a.y - center.y) ? b : a);
            zone.center = { x, y };
        }
    }
    return { zones: list, seats: list.flatMap(z => z.seats) };
}
