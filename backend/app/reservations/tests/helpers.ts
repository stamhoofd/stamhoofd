import { randomUUID } from 'node:crypto';
import { execute, selectRows } from '../src/database.js';
import { releaseExpired } from '../src/release.js';
import type { ReservationStatus } from '../src/reservations.js';
import { setReservation } from '../src/reservations.js';
import type { StockDefinition } from '../src/stocks.js';
import { saveSale } from '../src/stocks.js';

export async function createSale(stocks: StockDefinition[]): Promise<string> {
    const id = randomUUID();
    await saveSale({ id, version: 1, status: 'active', stocks });
    return id;
}

/** The free and taken units of every stock of a sale. */
export async function countUnits(
    saleId: string,
): Promise<Record<string, { free: number; taken: number }>> {
    const rows = await selectRows<{ key: string; free: number; taken: number }>(
        'SELECT `key`, COUNT(`units`.`id`) - COUNT(`reservationId`) AS `free`, COUNT(`reservationId`) AS `taken` FROM `stocks` LEFT JOIN `units` ON `units`.`stockId` = `stocks`.`id` WHERE `saleId` = ? GROUP BY `key`',
        [saleId],
    );
    return Object.fromEntries(rows.map(({ key, free, taken }) => [key, { free, taken }]));
}

export async function getStatus(id: string): Promise<ReservationStatus> {
    const [row] = await selectRows<{ status: ReservationStatus }>(
        'SELECT `status` FROM `reservations` WHERE `id` = ?',
        [id],
    );
    return row.status;
}

/** Puts a visitor's product in the cart. */
export async function reserve(
    saleId: string,
    quantity: number,
    {
        id = randomUUID(),
        sessionId = randomUUID(),
        stock = 'product:a',
        partial = false,
    }: { id?: string; sessionId?: string; stock?: string; partial?: boolean } = {},
) {
    const reservation = await setReservation({
        saleId,
        sessionId,
        id,
        items: [{ stock, quantity }],
        partial,
    });
    return { ...reservation, sessionId };
}

/** Moves the clock for one reservation instead of waiting. */
export async function passTime(id: string, seconds: number): Promise<void> {
    await execute(
        'UPDATE `reservations` SET `expiresAt` = `expiresAt` - INTERVAL ? SECOND, `heldSince` = `heldSince` - INTERVAL ? SECOND WHERE `id` = ?',
        [seconds, seconds, id],
    );
}

export async function expire(id: string): Promise<void> {
    await passTime(id, 60 * 60);
    await releaseExpired();
}
