import { randomUUID } from 'node:crypto';
import { now } from './database.js';
import { Reservation } from './models/Reservation.js';
import { Unit } from './models/Unit.js';
import { assignUnits } from './stocks.js';

/** What a line of a cart or order needs of one stock. */
export type UnitRequest = {
    /** Key of the stock */
    stock: string;
    quantity: number;
    /** Keys of the seats, as many as the quantity */
    seats?: string[] | null;
};

/**
 * Compares what is held with what is asked: which units are too many, and how much is missing.
 */
export function compareUnits(item: UnitRequest | undefined, held: Unit[]) {
    if (!item) {
        return { surplus: held, missing: 0 };
    }
    const { seats } = item;
    if (seats) {
        const missingSeats = seats.filter((seat) => !held.some((unit) => unit.seatKey === seat));
        return {
            surplus: held.filter((unit) => !unit.seatKey || !seats.includes(unit.seatKey)),
            missing: missingSeats.length,
            missingSeats,
        };
    }
    return {
        surplus: held.slice(item.quantity),
        missing: Math.max(0, item.quantity - held.length),
    };
}

/** One line can need the same stock twice, e.g. the same option in two menus. */
export function mergeItems(items: UnitRequest[]): UnitRequest[] {
    const merged = new Map<string, UnitRequest>();
    for (const item of items) {
        const other = merged.get(item.stock);
        merged.set(item.stock, {
            stock: item.stock,
            quantity: item.quantity + (other?.quantity ?? 0),
            seats: item.seats && [...new Set([...item.seats, ...(other?.seats ?? [])])],
        });
    }
    return [...merged.values()].filter((item) => item.quantity > 0);
}

export async function getHeldUnits(reservationIds: string[]): Promise<Unit[]> {
    if (reservationIds.length === 0) {
        return [];
    }
    return await Unit.select().where('reservationId', reservationIds).orderBy('id').fetch();
}

/** Lets reservations go. Their units become free in the next round of the release job. */
export async function setReleasing(reservationIds: string[]): Promise<void> {
    if (reservationIds.length === 0) {
        return;
    }
    await Reservation.update()
        .set('status', 'releasing')
        .set('expiresAt', null)
        .set('statusSince', now)
        .where('id', reservationIds)
        .update();
}

/**
 * Lets units go without making them free here: only the release job does that, so nobody passes a
 * visitor that is waiting.
 *
 * @param sessionId - the visitor that can take them back until then
 */
export async function releaseUnits({
    saleId,
    sessionId = null,
    units,
}: {
    saleId: string;
    sessionId?: string | null;
    units: Unit[];
}): Promise<void> {
    if (units.length === 0) {
        return;
    }
    const id = randomUUID();
    await Reservation.insert()
        .columns('id', 'saleId', 'sessionId', 'status', 'items', 'heldSince', 'statusSince')
        .values([id, saleId, sessionId, 'releasing', '[]', now, now])
        .insert();
    await assignUnits(
        units.map((unit) => unit.id),
        id,
    );
}
