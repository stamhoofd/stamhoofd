import type { ReservedSeat, SeatingPlan } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

function formatSeats(amount: number) {
    return Formatter.pluralText(amount, $t('%12Y'), $t('%UL'));
}

/**
 * What is left to do while choosing seats, e.g. 'Kies nog 2 plaatsen'
 */
export function getSeatSelectionTitle(amount: number, selectedAmount: number): string {
    const remaining = amount - selectedAmount;
    if (remaining === 0) {
        return $t('%12X');
    }
    if (remaining === amount) {
        return $t('%sL', { seats: formatSeats(remaining) });
    }
    return $t('%sM', { seats: formatSeats(remaining) });
}

export function getSeatSelectionDescription(amount: number): string {
    return $t('%12Z') + ' ' + formatSeats(amount) + ' ' + $t('%12a');
}

/** Seats around a table can have no row */
export function getSeatLabel(row: string, seat: string): string {
    return row ? $t('%aca', { row, seat }) : $t('Zetel {seat}', { seat });
}

/** Which seats are chosen, e.g. 'Balkon, rij A, zetel 1, 2' */
export function describeSeats(seatingPlan: SeatingPlan, seats: ReservedSeat[]): string {
    const rows = new Map<string, ReservedSeat[]>();
    for (const seat of seats) {
        const key = JSON.stringify([seat.section, seat.row]);
        rows.set(key, [...(rows.get(key) ?? []), seat]);
    }
    return [...rows.values()].map((inRow) => {
        const { section, row } = inRow[0];
        const zone = seatingPlan.sections.length > 1 ? seatingPlan.sections.find(s => s.id === section)?.name.toString() : undefined;
        const numbers = inRow.map(s => s.seat).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', ');
        if (!row) {
            return zone ? $t('{zone}, zetel {seats}', { zone, seats: numbers }) : getSeatLabel(row, numbers);
        }
        return zone ? $t('%agr', { zone, row, seats: numbers }) : $t('Rij {row}, zetel {seats}', { row, seats: numbers });
    }).join(' • ');
}
