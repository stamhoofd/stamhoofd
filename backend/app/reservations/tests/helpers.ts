import { randomUUID } from 'node:crypto';
import { SQL, SQLAlias, SQLCount, SQLDateAddSeconds, SQLSelectAs } from '@stamhoofd/node-sql';
import { SimpleError } from '@stamhoofd/common-errors';
import type { CartLine } from '../src/cart.js';
import { getCart, setCart as setCartVersion } from '../src/cart.js';
import { Reservation } from '../src/models/Reservation.js';
import type { ReservationStatus } from '../src/models/Reservation.js';
import { Stock } from '../src/models/Stock.js';
import { Unit } from '../src/models/Unit.js';
import { releaseExpired } from '../src/release.js';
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
    const count = (name: string, column: string) =>
        new SQLSelectAs(
            new SQLCount(SQL.column(Unit.table, column)),
            new SQLAlias('units__' + name),
        );
    const stocks = await Stock.select(
        SQL.wildcard(),
        count('total', 'id'),
        count('taken', 'reservationId'),
    )
        .join(SQL.leftJoin(Unit.table).where('stockId', SQL.parentColumn('id')))
        .where('saleId', saleId)
        .groupBy(SQL.column('id'))
        .fetch();
    return Object.fromEntries(
        stocks.map(({ key, rawSelectedRow }) => {
            const { total, taken } = rawSelectedRow!.units as { total: number; taken: number };
            return [key, { free: total - taken, taken }];
        }),
    );
}

export async function getStatus(id: string): Promise<ReservationStatus> {
    return (await Reservation.getByID(id, true)).status;
}

let lastVersion = 0;

/** Sends a newer cart than all the ones before. */
export async function setCart(cart: { saleId: string; sessionId: string; lines: CartLine[] }) {
    return await setCartVersion({ ...cart, version: ++lastVersion });
}

/** Adds a line to the cart of a visitor, or changes it. Throws when it can not be reserved. */
export async function addToCart(saleId: string, sessionId: string, line: CartLine) {
    const { reservations } = await getCart(saleId, sessionId);
    const others = reservations.filter(({ id }) => id !== line.id);
    const problems = await setCart({ saleId, sessionId, lines: [...others, line] });
    if (problems.length > 0) {
        throw new SimpleError({ code: problems[0].reason, message: 'Not reserved' });
    }
}

/** Puts a visitor's product in the cart. */
export async function reserve(
    saleId: string,
    quantity: number,
    {
        id = randomUUID(),
        sessionId = randomUUID(),
        stock = 'product:a',
    }: { id?: string; sessionId?: string; stock?: string } = {},
) {
    await addToCart(saleId, sessionId, { id, items: [{ stock, quantity }] });
    return { id, sessionId };
}

/** Moves the clock for one reservation instead of waiting. */
export async function passTime(id: string, seconds: number): Promise<void> {
    await Reservation.update()
        .set('expiresAt', new SQLDateAddSeconds(SQL.column('expiresAt'), -seconds))
        .set('heldSince', new SQLDateAddSeconds(SQL.column('heldSince'), -seconds))
        .where('id', id)
        .update();
}

export async function expire(id: string): Promise<void> {
    await passTime(id, 60 * 60);
    await releaseExpired();
}
