import { SimpleError } from '@stamhoofd/common-errors';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { execute, selectRows, transaction } from './database.js';
import { durations } from './durations.js';
import type { SaleStatus, Stock } from './stocks.js';
import {
    assignUnits,
    assignUnitsToOrder,
    canTryAgain,
    getStocks,
    lockFreeUnits,
    lockSale,
} from './stocks.js';

/** Most units one request can ask of a stock. */
export const maxQuantity = 200;

const maxAttempts = 4;

export type ReservationItem = {
    /** Key of the stock */
    stock: string;
    quantity: number;
    /** Keys of the seats, as many as the quantity */
    seats?: string[];
};

/**
 * cart: held for a visitor until it expires.
 * payment: part of an order that is not paid yet, never expires on its own.
 * final: part of a valid order.
 * releasing: let go, its units become free in the next round of the release job.
 * released: holds nothing any more.
 */
export type ReservationStatus = 'cart' | 'payment' | 'final' | 'releasing' | 'released';

export type Reservation = {
    id: string;
    items: ReservationItem[];
    expiresAt: Date | null;
};

type ReservationRow = {
    id: string;
    saleId: string;
    sessionId: string | null;
    status: ReservationStatus;
    items: string;
    orderId: string | null;
    lineId: string | null;
    expiresAt: Date | null;
    expired: number | null;
};

const columns =
    '`id`, `saleId`, `sessionId`, `status`, `items`, `orderId`, `lineId`, `expiresAt`, `expiresAt` <= NOW(3) AS `expired`';

type Held = { id: number; stockId: number; seatKey: string | null };

type MissingUnits = { key: string; quantity: number; seats?: string[] };

class NotAvailableError extends SimpleError {
    constructor(readonly missing: MissingUnits[]) {
        super({
            code: 'not_available',
            message: 'Not enough free units',
            meta: { stocks: missing.map((item) => item.key) },
            statusCode: 409,
        });
    }
}

export function reservationExpiredError(reservationIds: string[]) {
    return new SimpleError({
        code: 'reservation_expired',
        message: 'The reservation does not exist or is no longer held',
        meta: { reservations: reservationIds },
        statusCode: 409,
    });
}

function assertValidItems(items: ReservationItem[]) {
    const isValid =
        new Set(items.map((item) => item.stock)).size === items.length &&
        items.every(
            ({ quantity, seats }) =>
                Number.isInteger(quantity) &&
                quantity > 0 &&
                quantity <= maxQuantity &&
                (!seats || (seats.length === quantity && new Set(seats).size === quantity)),
        );

    if (!isValid || items.length === 0) {
        throw new SimpleError({ code: 'invalid_items', message: 'Invalid reservation items' });
    }
}

/**
 * Compares what is held with what is asked: which units have to be let go, and how much is missing.
 */
function compareUnits(item: ReservationItem | undefined, held: Held[]) {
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

/**
 * Lets units go without making them free here: only the release job does that, so nobody passes a
 * visitor that is waiting.
 */
async function releaseUnits(saleId: string, units: Held[]) {
    if (units.length === 0) {
        return;
    }
    const id = randomUUID();
    await execute(
        "INSERT INTO `reservations` (`id`, `saleId`, `status`, `items`, `heldSince`, `statusSince`) VALUES (?, ?, 'releasing', '[]', NOW(3), NOW(3))",
        [id, saleId],
    );
    await assignUnits(
        units.map((unit) => unit.id),
        id,
    );
}

async function getHeldUnits(reservationId: string): Promise<Held[]> {
    return await selectRows<Held>(
        'SELECT `id`, `stockId`, `seatKey` FROM `units` WHERE `reservationId` = ? ORDER BY `id`',
        [reservationId],
    );
}

/**
 * Reserves the items for a visitor, or changes an existing reservation to exactly these items. The
 * browser chooses the id, so sending the same request again changes nothing.
 *
 * With `partial`, every item has the same quantity (pieces of one product with its price and
 * options), and the visitor gets as many complete pieces as possible. Otherwise it is all or nothing.
 *
 * @throws `not_available` when nothing (or without `partial`: not everything) is free. An existing
 * reservation stays as it was.
 */
export async function setReservation(request: {
    saleId: string;
    sessionId: string;
    id: string;
    items: ReservationItem[];
    partial?: boolean;
}): Promise<Reservation> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await trySetReservation(request);
        } catch (error) {
            if (
                attempt >= maxAttempts ||
                !(error instanceof NotAvailableError) ||
                !(await canTryAgain(request.saleId, error.missing))
            ) {
                throw error;
            }
            await sleep(20 + Math.random() * 50);
        }
    }
}

async function trySetReservation({
    saleId,
    sessionId,
    id,
    items,
    partial = false,
}: Parameters<typeof setReservation>[0]): Promise<Reservation> {
    assertValidItems(items);
    if (partial && items.some((item) => item.quantity !== items[0].quantity || item.seats)) {
        throw new SimpleError({
            code: 'invalid_items',
            message: 'A partial reservation needs one quantity and no seats',
        });
    }

    return await transaction(async () => {
        const [sale] = await selectRows<{ status: SaleStatus }>(
            'SELECT `status` FROM `sales` WHERE `id` = ?',
            [saleId],
        );
        if (!sale || sale.status !== 'active') {
            throw new SimpleError({
                code: 'sale_paused',
                message: 'This sale does not accept reservations',
                statusCode: 409,
            });
        }

        // The whole cart has one timer. Always locked in this order, before any unit.
        const cart = await selectRows<{ heldSince: Date; expiresAt: Date }>(
            "SELECT `heldSince`, `expiresAt` FROM `reservations` WHERE `saleId` = ? AND `sessionId` = ? AND `status` = 'cart' AND `expiresAt` > NOW(3) ORDER BY `id` FOR UPDATE",
            [saleId, sessionId],
        );
        const [existing] = await selectRows<ReservationRow>(
            `SELECT ${columns} FROM \`reservations\` WHERE \`id\` = ? FOR UPDATE`,
            [id],
        );
        if (
            existing &&
            (existing.saleId !== saleId ||
                existing.sessionId !== sessionId ||
                existing.status !== 'cart' ||
                existing.expired)
        ) {
            throw reservationExpiredError([id]);
        }

        // Before taking units: the same request a second time waits here until the first one is done
        if (!existing) {
            // Same start and end as the rest of the cart. After a failed payment that end can be
            // later than the maximum.
            const times = (key: 'heldSince' | 'expiresAt') => cart.map((row) => row[key].getTime());
            await execute(
                "INSERT INTO `reservations` (`id`, `saleId`, `sessionId`, `status`, `items`, `expiresAt`, `heldSince`, `statusSince`) VALUES (?, ?, ?, 'cart', '[]', COALESCE(?, NOW(3)), COALESCE(?, NOW(3)), NOW(3))",
                [
                    id,
                    saleId,
                    sessionId,
                    cart.length ? new Date(Math.max(...times('expiresAt'))) : null,
                    cart.length ? new Date(Math.min(...times('heldSince'))) : null,
                ],
            );
        }

        const stocks = await getStocks(
            saleId,
            items.map((item) => item.stock),
        );
        const held = existing ? await getHeldUnits(id) : [];
        const taken: { item: ReservationItem; stock: Stock; held: Held[]; units: number[] }[] = [];

        for (const item of items) {
            const stock = stocks.get(item.stock);
            if (!stock || !!stock.hasSeats !== !!item.seats) {
                throw new SimpleError({
                    code: 'unknown_stock',
                    message: 'Unknown stock in this sale: ' + item.stock,
                });
            }
            if (stock.capacity === null) {
                // The administrator just removed the limit
                continue;
            }
            const current = held.filter((unit) => unit.stockId === stock.id);
            const { missing, missingSeats } = compareUnits(item, current);
            const units = await lockFreeUnits(stock, { quantity: missing, seats: missingSeats });
            taken.push({ item, stock, held: current, units });
        }

        const short = taken.filter(({ item, held, units }) => {
            const { surplus } = compareUnits(item, held);
            return held.length - surplus.length + units.length < item.quantity;
        });
        let granted = items;
        if (short.length > 0) {
            const quantity = partial
                ? Math.min(...short.map(({ held, units }) => held.length + units.length))
                : 0;
            if (quantity === 0) {
                throw new NotAvailableError(
                    short.map(({ item, stock, held }) => {
                        const { missing, missingSeats } = compareUnits(item, held);
                        // One more piece is enough to try again when a part is fine too
                        return {
                            key: stock.key,
                            quantity: partial ? 1 : missing,
                            seats: missingSeats,
                        };
                    }),
                );
            }
            granted = items.map((item) => ({ ...item, quantity }));
        }

        const surplus = held.filter((unit) => !taken.some((t) => t.stock.id === unit.stockId));
        const added: number[] = [];
        for (const { item, held: current, units } of taken) {
            const { quantity } = granted.find((g) => g.stock === item.stock)!;
            const comparison = compareUnits({ ...item, quantity }, current);
            surplus.push(...comparison.surplus);
            added.push(...units.slice(0, comparison.missing));
        }
        await assignUnits(added, id);
        await releaseUnits(saleId, surplus);
        await execute('UPDATE `reservations` SET `items` = ? WHERE `id` = ?', [
            JSON.stringify(granted),
            id,
        ]);

        await updateExpiry({ saleId, sessionId, includeId: id });
        const [{ expiresAt }] = await selectRows<{ expiresAt: Date }>(
            'SELECT `expiresAt` FROM `reservations` WHERE `id` = ?',
            [id],
        );
        return { id, items: granted, expiresAt };
    });
}

/** Starts the timer of the whole cart again. */
export async function extendCart(cart: { saleId: string; sessionId: string }): Promise<void> {
    await transaction(() => updateExpiry({ ...cart, includeId: null }));
}

/**
 * Gives everything in the cart of a visitor the same new end time.
 *
 * @param includeId - a reservation made in this transaction, which can have no time left yet
 */
async function updateExpiry({
    saleId,
    sessionId,
    includeId,
}: {
    saleId: string;
    sessionId: string;
    includeId: string | null;
}) {
    await execute(
        "UPDATE `reservations` SET `expiresAt` = GREATEST(`expiresAt`, LEAST(NOW(3) + INTERVAL ? SECOND, `heldSince` + INTERVAL ? SECOND)) WHERE `saleId` = ? AND `sessionId` = ? AND `status` = 'cart' AND (`expiresAt` > NOW(3) OR `id` = ?)",
        [durations.cart, durations.cartMaximum, saleId, sessionId, includeId],
    );
}

/** What a visitor currently holds in the cart. */
export async function getCart(saleId: string, sessionId: string): Promise<Reservation[]> {
    const rows = await selectRows<ReservationRow>(
        `SELECT ${columns} FROM \`reservations\` WHERE \`saleId\` = ? AND \`sessionId\` = ? AND \`status\` = 'cart' AND \`expiresAt\` > NOW(3) ORDER BY \`heldSince\`, \`id\``,
        [saleId, sessionId],
    );
    return rows.map((row) => ({
        id: row.id,
        items: JSON.parse(row.items) as ReservationItem[],
        expiresAt: row.expiresAt,
    }));
}

/** Removing something from the cart. A reservation that is already part of an order stays. */
export async function releaseReservation({
    saleId,
    sessionId,
    id,
}: {
    saleId: string;
    sessionId: string;
    id: string;
}): Promise<void> {
    await transaction(() =>
        execute(
            "UPDATE `reservations` SET `status` = 'releasing', `expiresAt` = NULL, `statusSince` = NOW(3) WHERE `id` = ? AND `saleId` = ? AND `sessionId` = ? AND `status` = 'cart'",
            [id, saleId, sessionId],
        ),
    );
}

export type OrderLine = {
    /** Id of the line in the order */
    id: string;
    items: ReservationItem[];
};

function isSameItems(a: ReservationItem[], b: ReservationItem[]) {
    const describe = (items: ReservationItem[]) =>
        items
            .map((item) =>
                JSON.stringify([item.stock, item.quantity, [...(item.seats ?? [])].sort()]),
            )
            .sort()
            .join();
    return describe(a) === describe(b);
}

/**
 * Orders are changed one message at a time. A message from before the last one is ignored, because
 * the API reads the order again after every change.
 *
 * @param version - time at which the API read the order, in milliseconds
 * @returns whether this message is still up to date
 */
async function lockOrder(saleId: string, orderId: string, version: number): Promise<boolean> {
    await execute(
        'INSERT INTO `orders` (`id`, `saleId`, `version`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `id` = `id`',
        [orderId, saleId, version],
    );
    const [order] = await selectRows<{ version: number }>(
        'SELECT `version` FROM `orders` WHERE `id` = ? FOR UPDATE',
        [orderId],
    );
    if (version < order.version) {
        return false;
    }
    await execute('UPDATE `orders` SET `version` = ? WHERE `id` = ?', [version, orderId]);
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
        const rows = await selectRows<ReservationRow>(
            `SELECT ${columns} FROM \`reservations\` WHERE \`id\` IN (?) AND \`saleId\` = ? ORDER BY \`id\` FOR UPDATE`,
            [ids, saleId],
        );
        const stocks = await getStocks(saleId, getStockKeys(lines));

        const invalid: string[] = [];
        for (const [index, line] of lines.entries()) {
            const row = rows.find((r) => r.id === line.reservationId);
            const isHeld =
                row &&
                (row.status === 'cart'
                    ? !row.expired
                    : (row.status === 'payment' || row.status === 'final') &&
                      row.orderId === orderId);
            if (
                !isHeld ||
                ids.indexOf(line.reservationId) !== index ||
                !isSameItems(JSON.parse(row.items) as ReservationItem[], line.items) ||
                !(await hasUnits(row.id, line.items, stocks))
            ) {
                invalid.push(line.reservationId);
            }
        }
        if (invalid.length > 0) {
            throw reservationExpiredError(invalid);
        }

        for (const line of lines) {
            await execute(
                "UPDATE `reservations` SET `status` = 'payment', `expiresAt` = NULL, `orderId` = ?, `lineId` = ?, `statusSince` = NOW(3) WHERE `id` = ? AND `status` = 'cart'",
                [orderId, line.id, line.reservationId],
            );
        }
    });
}

function getStockKeys(lines: OrderLine[]): string[] {
    return [...new Set(lines.flatMap((line) => line.items.map((item) => item.stock)))];
}

/** A stock that was not limited when the visitor reserved gave no units, but can be limited by now. */
async function hasUnits(id: string, items: ReservationItem[], stocks: Map<string, Stock>) {
    const held = await getHeldUnits(id);
    return items.every((item) => {
        const stock = stocks.get(item.stock);
        return (
            !stock ||
            stock.capacity === null ||
            compareUnits(
                item,
                held.filter((unit) => unit.stockId === stock.id),
            ).missing === 0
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
        const rows = await selectRows<ReservationRow>(
            `SELECT ${columns} FROM \`reservations\` WHERE \`orderId\` = ? AND \`saleId\` = ? ORDER BY \`id\` FOR UPDATE`,
            [orderId, saleId],
        );

        if (state === 'failed' || state === 'canceled') {
            for (const row of rows) {
                if (row.status !== 'payment' && row.status !== 'final') {
                    continue;
                }
                if (state === 'failed' && row.status === 'payment' && row.sessionId) {
                    await execute(
                        "UPDATE `reservations` SET `status` = 'cart', `expiresAt` = NOW(3) + INTERVAL ? SECOND, `statusSince` = NOW(3) WHERE `id` = ?",
                        [durations.afterFailedPayment, row.id],
                    );
                } else {
                    await setReleasing(row.id);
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
                await setReleasing(row.id);
            }
        }
    });
}

/** An administrator can add the same product twice to one line. */
function mergeItems(items: ReservationItem[]): ReservationItem[] {
    const merged = new Map<string, ReservationItem>();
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

async function setReleasing(id: string) {
    await execute(
        "UPDATE `reservations` SET `status` = 'releasing', `expiresAt` = NULL, `statusSince` = NOW(3) WHERE `id` = ?",
        [id],
    );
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
    row: ReservationRow | undefined;
    stocks: Map<string, Stock>;
}) {
    const id = row?.id ?? randomUUID();
    if (!row) {
        await execute(
            "INSERT INTO `reservations` (`id`, `saleId`, `status`, `items`, `orderId`, `lineId`, `heldSince`, `statusSince`) VALUES (?, ?, ?, '[]', ?, ?, NOW(3), NOW(3))",
            [id, saleId, state, orderId, line.id],
        );
    } else if (row.status !== state) {
        await execute(
            'UPDATE `reservations` SET `status` = ?, `expiresAt` = NULL, `statusSince` = NOW(3) WHERE `id` = ?',
            [state, id],
        );
    }

    const held = row ? await getHeldUnits(id) : [];
    const surplus = held.filter(
        (unit) => !line.items.some((item) => stocks.get(item.stock)?.id === unit.stockId),
    );
    for (const item of mergeItems(line.items)) {
        const stock = stocks.get(item.stock);
        if (!stock || !!stock.hasSeats !== !!item.seats) {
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
    await releaseUnits(saleId, surplus);
    await execute('UPDATE `reservations` SET `items` = ? WHERE `id` = ?', [
        JSON.stringify(line.items),
        id,
    ]);
}
