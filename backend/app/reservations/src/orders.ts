import { SimpleError } from '@stamhoofd/common-errors';
import { SQL, SQLDateAddSeconds, SQLWhereOr } from '@stamhoofd/node-sql';
import { randomUUID } from 'node:crypto';
import { now, transaction } from './database.js';
import { durations } from './durations.js';
import { Reservation } from './models/Reservation.js';
import { ReservedOrder } from './models/ReservedOrder.js';
import type { Stock } from './models/Stock.js';
import { assignUnitsToOrder, getStocks, lockSale } from './stocks.js';
import type { UnitRequest } from './units.js';
import { compareUnits, getHeldUnits, mergeItems, releaseUnits, setReleasing } from './units.js';

export function reservationExpiredError(reservationIds: string[]) {
    return new SimpleError({
        code: 'reservation_expired',
        message: 'The reservation does not exist or is no longer held',
        meta: { reservations: reservationIds },
        statusCode: 409,
    });
}

export type OrderLine = {
    /** Id of the line in the order */
    id: string;
    items: UnitRequest[];
};

/**
 * Orders are changed one message at a time. A message from before the last one is ignored, because
 * the API reads the order again after every change.
 *
 * @param version - time at which the API read the order, in milliseconds
 * @returns whether this message is still up to date
 */
async function lockOrder(saleId: string, orderId: string, version: number): Promise<boolean> {
    await ReservedOrder.insert()
        .columns('id', 'saleId', 'version')
        .values([orderId, saleId, version])
        .onDuplicateKeyUpdate(SQL.assignment('id', SQL.column('id')))
        .insert();
    const order = await ReservedOrder.select().where('id', orderId).forUpdate().first(true);
    if (version < order.version) {
        return false;
    }
    order.version = version;
    await order.save();
    return true;
}

/**
 * The decision whether an order can be placed: moves its reservations from the cart to the payment.
 * All of them, or none. Sending the same request again changes nothing.
 *
 * The API has checked that the visitor owns the reservations.
 *
 * @throws `reservation_expired` with the ids of the reservations that are not held any more, or that
 * don't contain what is in the order.
 */
export async function startPayment({
    saleId,
    orderId,
    version,
    lines,
}: {
    saleId: string;
    orderId: string;
    version: number;
    lines: (OrderLine & { reservationId: string })[];
}): Promise<void> {
    const ids = lines.map((line) => line.reservationId);
    if (ids.length === 0) {
        return;
    }

    await transaction(async () => {
        if (!(await lockOrder(saleId, orderId, version))) {
            throw reservationExpiredError(ids);
        }
        const reservations = await Reservation.select()
            .where('id', ids)
            .where('saleId', saleId)
            .where(
                new SQLWhereOr([
                    SQL.where('status', 'cart').and('expiresAt', '>', now),
                    SQL.where('status', ['payment', 'final']).and('orderId', orderId),
                ]),
            )
            .orderBy('id')
            .forUpdate()
            .fetch();
        const stocks = await getStocks(saleId, getStockKeys(lines));

        const invalid: string[] = [];
        for (const [index, line] of lines.entries()) {
            if (
                ids.indexOf(line.reservationId) !== index ||
                !reservations.some((reservation) => reservation.id === line.reservationId) ||
                !(await hasUnits(line.reservationId, line.items, stocks))
            ) {
                invalid.push(line.reservationId);
            }
        }
        if (invalid.length > 0) {
            throw reservationExpiredError(invalid);
        }

        for (const line of lines) {
            await Reservation.update()
                .set('status', 'payment')
                .set('expiresAt', null)
                .set('orderId', orderId)
                .set('lineId', line.id)
                .set('statusSince', now)
                .where('id', line.reservationId)
                .where('status', 'cart')
                .update();
        }
    });
}

function getStockKeys(lines: OrderLine[]): string[] {
    return [...new Set(lines.flatMap((line) => line.items.map((item) => item.stock)))];
}

/**
 * A stock that was not limited when the visitor reserved gave no units, but can be limited by now.
 * A stock that this service does not know yet is new: the visitor has to reserve it first.
 */
async function hasUnits(id: string, items: UnitRequest[], stocks: Map<string, Stock>) {
    const held = await getHeldUnits([id]);
    return mergeItems(items).every((item) => {
        const stock = stocks.get(item.stock);
        return (
            stock &&
            (stock.capacity === null ||
                compareUnits(
                    item,
                    held.filter((unit) => unit.stockId === stock.id),
                ).missing === 0)
        );
    });
}

/**
 * payment: waiting for an online payment.
 * final: the order is valid.
 * failed: the payment failed. The visitor keeps the reservation for a few minutes to try again.
 * canceled: the order no longer takes stock.
 */
export type OrderState = 'payment' | 'final' | 'failed' | 'canceled';

/**
 * Makes the reservations of an order match the order, unless a newer message did that already. The
 * order already exists, so this always succeeds, also when nothing is free any more. Used for everything that happens to an order after it
 * was placed, for orders of administrators, and for the import of existing orders.
 */
export async function saveOrder({
    saleId,
    orderId,
    version,
    state,
    lines,
}: {
    saleId: string;
    orderId: string;
    version: number;
    state: OrderState;
    lines: OrderLine[];
}): Promise<void> {
    if (new Set(lines.map((line) => line.id)).size !== lines.length) {
        throw new SimpleError({ code: 'invalid_lines', message: 'Duplicate order lines' });
    }

    await transaction(async () => {
        if (!(await lockOrder(saleId, orderId, version))) {
            return;
        }
        await lockSale(saleId);
        const rows = await Reservation.select()
            .where('orderId', orderId)
            .where('saleId', saleId)
            .orderBy('id')
            .forUpdate()
            .fetch();

        if (state === 'failed' || state === 'canceled') {
            for (const row of rows) {
                if (row.status !== 'payment' && row.status !== 'final') {
                    continue;
                }
                if (state === 'failed' && row.status === 'payment' && row.sessionId) {
                    await Reservation.update()
                        .set('status', 'cart')
                        .set('expiresAt', new SQLDateAddSeconds(now, durations.afterFailedPayment))
                        .set('statusSince', now)
                        .where('id', row.id)
                        .update();
                } else {
                    await setReleasing([row.id]);
                }
            }
            return;
        }

        const stocks = await getStocks(saleId, getStockKeys(lines));
        for (const line of lines) {
            const row = rows.find((r) => r.lineId === line.id);
            await saveOrderLine({ saleId, orderId, state, line, row, stocks });
        }
        for (const row of rows) {
            if (!lines.some((line) => line.id === row.lineId) && row.status !== 'released') {
                await setReleasing([row.id]);
            }
        }
    });
}

async function saveOrderLine({
    saleId,
    orderId,
    state,
    line,
    row,
    stocks,
}: {
    saleId: string;
    orderId: string;
    state: 'payment' | 'final';
    line: OrderLine;
    row: Reservation | undefined;
    stocks: Map<string, Stock>;
}) {
    const id = row?.id ?? randomUUID();
    if (!row) {
        await Reservation.insert()
            .columns(
                'id',
                'saleId',
                'status',
                'items',
                'orderId',
                'lineId',
                'heldSince',
                'statusSince',
            )
            .values([id, saleId, state, '[]', orderId, line.id, now, now])
            .insert();
    } else if (row.status !== state) {
        await Reservation.update()
            .set('status', state)
            .set('expiresAt', null)
            .set('statusSince', now)
            .where('id', id)
            .update();
    }

    const held = row ? await getHeldUnits([id]) : [];
    const surplus = held.filter(
        (unit) => !line.items.some((item) => stocks.get(item.stock)?.id === unit.stockId),
    );
    for (const item of mergeItems(line.items)) {
        const stock = stocks.get(item.stock);
        if (stock?.hasSeats !== !!item.seats) {
            // Not limited, or a product that got or lost its seating plan after the order
            continue;
        }
        const comparison = compareUnits(
            item,
            held.filter((unit) => unit.stockId === stock.id),
        );
        surplus.push(...comparison.surplus);
        await assignUnitsToOrder(stock, {
            quantity: comparison.missing,
            seats: comparison.missingSeats,
            reservationId: id,
        });
    }
    await releaseUnits({ saleId, units: surplus });
    const reservation = await Reservation.getByID(id, true);
    reservation.setItems(line.items);
    await reservation.save();
}
