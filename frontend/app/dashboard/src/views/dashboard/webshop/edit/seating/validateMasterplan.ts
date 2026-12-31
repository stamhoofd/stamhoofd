import { getLocalSeats } from '@stamhoofd/components/views/masterplan/geometry.ts';
import type { ReservedSeat, SeatingMasterplanZone, SeatingPlan, SeatingPlanRow, SeatingPlanSection } from '@stamhoofd/structures';
import { SeatingMasterplanElementType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { hasNoRowLabels } from './numbering.ts';

function getSeats(row: SeatingPlanRow) {
    return row.seats.filter(s => !s.isSpace);
}

function findDuplicate(labels: string[]) {
    const slugs = labels.map(l => Formatter.slug(l));
    return labels.find((_, index) => slugs.indexOf(slugs[index]) !== index);
}

/** Whether everything can be drawn. The editor never makes other sizes, but a changed file can have them. */
export function hasValidSizes({ masterplan, sections }: SeatingPlan) {
    if (sections.some(s => s.rows.some(r => r.seats.some(seat => !(seat.blockWidth > 0))))) {
        return false;
    }
    const { zones, elements } = masterplan ?? { zones: [], elements: [] };
    // The rows never go around more than one circle
    const isValidCurve = (radius: number | null, width: number) => radius === null || (radius > 0 && width / radius <= 2 * Math.PI + 1e-6);
    return zones.every(z => z.width > 0 && z.height > 0 && isValidCurve(z.radius, z.width) && z.seatGap >= 0 && z.seatGap <= 100 && Math.abs(z.skew) < 90)
        // A straight line has no width or no height
        && elements.every(e => (e.type === SeatingMasterplanElementType.Line ? e.points.length > 1 : e.width > 0 && e.height > 0) && Math.abs(e.skew) < 90);
}

/** Without a row the number is the only name of a seat, so it can exist only once in all zones without rows */
function getProblemWithoutRowLabels(section: SeatingPlanSection, seatingPlan: SeatingPlan): string | null {
    const labels = section.rows.flatMap(getSeats).map(s => s.label);
    if (labels.some(l => !Formatter.slug(l))) {
        return $t('Er staat een zetel zonder nummer in deze zone.');
    }
    const duplicate = findDuplicate(labels);
    if (duplicate !== undefined) {
        return $t('Zetel {seat} komt twee keer voor in deze zone. Zonder rijen heeft elke zetel een ander nummer nodig.', { seat: duplicate });
    }
    const slugs = new Set(labels.map(l => Formatter.slug(l)));
    for (const other of seatingPlan.sections.filter(s => s.id !== section.id && hasNoRowLabels(s.rows))) {
        const seat = other.rows.flatMap(getSeats).find(s => slugs.has(Formatter.slug(s.label)));
        if (seat) {
            return $t('Zetel {seat} bestaat ook in de zone "{name}". Zonder rijen heeft elke zetel in de zaal een ander nummer nodig.', { seat: seat.label, name: other.name });
        }
    }
    return null;
}

/** Why customers could not choose a seat in this zone without mistakes */
export function getZoneProblem(section: SeatingPlanSection, seatingPlan: SeatingPlan): string | null {
    // A single zone is the whole hall
    if (!section.name.hasMinimumLength(1) && seatingPlan.sections.length > 1) {
        return $t('%abY');
    }
    if (hasNoRowLabels(section.rows)) {
        return getProblemWithoutRowLabels(section, seatingPlan);
    }
    const rows = section.rows.filter(r => getSeats(r).length);
    if (rows.some(r => !Formatter.slug(r.label))) {
        return $t('Geef elke rij een letter of nummer, of laat ze allemaal leeg.');
    }
    const row = findDuplicate(section.rows.map(r => r.label).filter(l => !!l));
    if (row !== undefined) {
        return $t('%agJ', { row });
    }
    for (const r of rows) {
        const labels = getSeats(r).map(s => s.label);
        if (labels.some(l => !Formatter.slug(l))) {
            return $t('%ahm', { row: r.label });
        }
        const seat = findDuplicate(labels);
        if (seat !== undefined) {
            return $t('%aeA', { row: r.label, seat });
        }
    }

    // Customers and tickets only know the name of the zone, so two zones with the same name share their numbers
    for (const other of seatingPlan.sections.filter(s => s.id !== section.id && s.name.isEqualInSomeLanguage(section.name))) {
        for (const r of rows) {
            const taken = other.rows.filter(o => Formatter.slug(o.label) === Formatter.slug(r.label)).flatMap(o => getSeats(o).map(s => Formatter.slug(s.label)));
            const seat = getSeats(r).find(s => taken.includes(Formatter.slug(s.label)));
            if (seat) {
                return $t('%agM', { row: r.label, seat: seat.label, name: other.name.toString() });
            }
        }
    }
    return null;
}

/** The first of these zones customers could not choose their seats in without mistakes */
export function findMasterplanProblem(seatingPlan: SeatingPlan, sectionIds: string[]) {
    for (const section of seatingPlan.sections.filter(s => sectionIds.includes(s.id))) {
        const message = getZoneProblem(section, seatingPlan);
        if (message) {
            return { sectionId: section.id, message };
        }
    }
    return null;
}

export function formatSeatCount(count: number) {
    return Formatter.pluralText(count, $t('%abd'), $t('%ado'));
}

/** Above the seats of a zone, or in a question before changing it */
export function describeSoldSeats(count: number) {
    return count === 1 ? $t('%aiB') : $t('%afV', { count: count.toString() });
}

type PlacedSection = { section: SeatingPlanSection; zone: SeatingMasterplanZone };

/** Where every number stands: on the plan, and as its order in the rows */
function getSeatPlaces({ section, zone }: PlacedSection) {
    const rows = section.rows.filter(r => getSeats(r).length);
    return new Map(getLocalSeats(section, zone).map(({ row, seat, x, y }) => [row.label + '/' + seat.label, { x, y, order: rows.indexOf(row) + '/' + getSeats(row).indexOf(seat) }]));
}

/** Sold seats that are gone, or whose number is now on another chair. Moving a chair a little is fine: the ticket still leads to it. */
export function findMovedSeats(soldSeats: ReservedSeat[], before: PlacedSection, after: PlacedSection) {
    const [from, to] = [getSeatPlaces(before), getSeatPlaces(after)];
    return soldSeats.filter(({ row, seat }) => {
        const [old, current] = [from.get(row + '/' + seat), to.get(row + '/' + seat)];
        return old && (!current || (current.order !== old.order && Math.hypot(current.x - old.x, current.y - old.y) > 20));
    });
}
