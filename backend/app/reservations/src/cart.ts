import { SimpleError } from '@stamhoofd/common-errors';
import {
    SQL,
    SQLAlias,
    SQLDateAddSeconds,
    SQLGreatest,
    SQLLeast,
    SQLSelectAs,
    SQLWhereOr,
} from '@stamhoofd/node-sql';
import { ReservationProblemReason } from '@stamhoofd/structures/reservations/Reservation.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { now, transaction } from './database.js';
import { durations } from './durations.js';
import { Reservation } from './models/Reservation.js';
import { Sale } from './models/Sale.js';
import type { Stock } from './models/Stock.js';
import type { Unit } from './models/Unit.js';
import { assignUnits, canTryAgain, getStocks, lockFreeUnits } from './stocks.js';
import type { MissingUnits } from './stocks.js';
import type { UnitRequest } from './units.js';
import { compareUnits, getHeldUnits, releaseUnits, setReleasing } from './units.js';

/** Most units one line can ask of a stock. */
export const maxQuantity = 200;

/** Most stocks in one line: a product with its price, options, seats and time slot. */
const maxItems = 100;

/** Every answer to a visitor signs all reservations in the cart. */
export const maxReservations = 200;

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const maxAttempts = 4;

/** One line of the cart, as the visitor wants it. */
export type CartLine = {
    /** Chosen by the browser, so a request that is sent twice reserves nothing twice */
    id: string;
    items: UnitRequest[];
    /** Reserve as many complete pieces as possible instead of all or nothing */
    partial?: boolean;
};

export type CartProblem = {
    /** Id of the reservation */
    id: string;
    reason: ReservationProblemReason;
    /** Keys of the stocks that caused it */
    stocks: string[];
};

function assertValidCart(lines: CartLine[]) {
    const isValid =
        lines.length <= maxReservations &&
        new Set(lines.map((line) => line.id)).size === lines.length &&
        lines.every(({ id, items, partial }) => {
            return (
                uuid.test(id) &&
                items.length > 0 &&
                items.length <= maxItems &&
                new Set(items.map((item) => item.stock)).size === items.length &&
                items.every(
                    ({ quantity, seats }) =>
                        Number.isInteger(quantity) &&
                        quantity > 0 &&
                        (!seats || (seats.length === quantity && new Set(seats).size === quantity)),
                ) &&
                // A part of the pieces: the same quantity of everything, and nobody to choose the seats
                (!partial ||
                    items.every((item) => item.quantity === items[0].quantity && !item.seats))
            );
        });

    if (!isValid) {
        throw new SimpleError({ code: 'invalid_cart', message: 'Invalid cart' });
    }
}

type Cart = {
    saleId: string;
    sessionId: string;
    /** Reservations made in this transaction, which can have no time left yet */
    includeIds?: string[];
};

function isInCart({ saleId, sessionId, includeIds = [] }: Cart) {
    return SQL.where('saleId', saleId)
        .and('sessionId', sessionId)
        .and('status', 'cart')
        .and(new SQLWhereOr([SQL.where('expiresAt', '>', now), SQL.where('id', includeIds)]));
}

/** Always locked in this order, before any unit. */
async function lockCart(cart: Cart): Promise<Reservation[]> {
    return await Reservation.select().where(isInCart(cart)).orderBy('id').forUpdate().fetch();
}

/**
 * Makes the reservations of a visitor match the cart. The browser always sends the whole cart, so
 * units move from one line to another without anybody else getting them in between. Sending the same
 * cart again changes nothing.
 *
 * A line that can not be completed keeps what it already holds of it.
 *
 * @returns the lines that are not (completely) reserved
 */
export async function setCart(cart: {
    saleId: string;
    sessionId: string;
    lines: CartLine[];
}): Promise<CartProblem[]> {
    assertValidCart(cart.lines);

    for (let attempt = 1; ; attempt++) {
        const { problems, missing } = await trySetCart(cart);
        if (
            missing.length === 0 ||
            attempt >= maxAttempts ||
            !(await canTryAgain(cart.saleId, missing))
        ) {
            return problems;
        }
        await sleep(20 + Math.random() * 50);
    }
}

async function trySetCart({
    saleId,
    sessionId,
    lines,
}: Parameters<typeof setCart>[0]): Promise<{ problems: CartProblem[]; missing: MissingUnits[] }> {
    return await transaction(async () => {
        const sale = await Sale.getByID(saleId);
        if (sale?.status !== 'active') {
            throw new SimpleError({
                code: 'sale_paused',
                message: 'This sale does not accept reservations',
                statusCode: 409,
            });
        }

        const problems: CartProblem[] = [];
        const missing: MissingUnits[] = [];

        const { newIds, unusable } = await addReservations({ saleId, sessionId, lines });
        problems.push(...unusable);
        // Two requests of one visitor at the same time both added their own rows already. Locking
        // those of the other makes one of them wait, or start again after a deadlock.
        const cart = await lockCart({ saleId, sessionId, includeIds: newIds });

        // Units that became superfluous go to the other lines first. That includes what this visitor
        // let go a moment ago and is not free yet.
        const releasing = await Reservation.select()
            .where('saleId', saleId)
            .where('sessionId', sessionId)
            .where('status', 'releasing')
            .orderBy('id')
            .forUpdate()
            .fetch();
        const removed = cart.filter((row) => !lines.some((line) => line.id === row.id));
        const held = await getHeldUnits([...cart, ...releasing].map((row) => row.id));

        const stocks = await getStocks(saleId, [
            ...new Set(lines.flatMap((line) => line.items.map((item) => item.stock))),
        ]);
        const pool = new Set(held);
        const usable = cart.flatMap((reservation) => {
            const line = lines.find((l) => l.id === reservation.id);
            if (!line) {
                return [];
            }
            const kept = line.items.flatMap((item) => {
                const stockId = stocks.get(item.stock)?.id;
                const units = held.filter(
                    (unit) => unit.reservationId === reservation.id && unit.stockId === stockId,
                );
                const { surplus } = compareUnits(item, units);
                return units.filter((unit) => !surplus.includes(unit));
            });
            for (const unit of kept) {
                pool.delete(unit);
            }
            return [{ line, reservation, kept }];
        });
        // The order of the cart decides who goes first
        usable.sort((a, b) => lines.indexOf(a.line) - lines.indexOf(b.line));

        const totals = new Map<number, number>();
        for (const unit of usable.flatMap(({ kept }) => kept)) {
            totals.set(unit.stockId, (totals.get(unit.stockId) ?? 0) + 1);
        }

        let isChanged = removed.length > 0;
        const empty: string[] = [];
        for (const { line, reservation, kept } of usable) {
            const result = await reserveLine({ line, kept, pool, stocks, totals });
            if (result.reason) {
                problems.push({ id: line.id, reason: result.reason, stocks: result.stocks });
            }
            missing.push(...result.missing);

            for (const unit of result.taken) {
                pool.delete(unit);
                totals.set(unit.stockId, (totals.get(unit.stockId) ?? 0) + 1);
            }
            for (const unit of result.returned) {
                pool.add(unit);
                totals.set(unit.stockId, totals.get(unit.stockId)! - 1);
            }
            await assignUnits(
                result.taken.map((unit) => unit.id),
                reservation.id,
            );

            if (result.items.length === 0) {
                empty.push(reservation.id);
                continue;
            }
            reservation.setItems(result.items);
            isChanged = (await reservation.save()) || isChanged;
        }

        // What is left on a removed or releasing reservation becomes free together with it
        const gone = new Set([...removed, ...releasing].map((row) => row.id));
        await releaseUnits({
            saleId,
            sessionId,
            units: [...pool].filter((unit) => !gone.has(unit.reservationId!)),
        });
        await setReleasing(removed.map((row) => row.id));
        if (empty.length > 0) {
            await Reservation.delete().where('id', empty).delete();
        }

        if (isChanged) {
            await updateExpiry({ saleId, sessionId, includeIds: newIds });
        }
        return { problems, missing };
    });
}

/**
 * Adds a row for everything that is new in the cart. Done before taking units: the same request a
 * second time waits here until the first one is done.
 */
async function addReservations({
    saleId,
    sessionId,
    lines,
}: {
    saleId: string;
    sessionId: string;
    lines: CartLine[];
}): Promise<{ newIds: string[]; unusable: CartProblem[] }> {
    const cart = await lockCart({ saleId, sessionId });
    const ids = lines
        .map((line) => line.id)
        .filter((id) => !cart.some((reservation) => reservation.id === id));
    if (ids.length === 0) {
        return { newIds: [], unusable: [] };
    }

    const existing = await Reservation.select().where('id', ids).fetch();
    const unusable = existing.map((reservation) => {
        const isOrdered =
            reservation.saleId === saleId &&
            reservation.sessionId === sessionId &&
            (reservation.status === 'payment' || reservation.status === 'final');
        return {
            id: reservation.id,
            reason: isOrdered ? ReservationProblemReason.Ordered : ReservationProblemReason.Expired,
            stocks: [],
        };
    });

    const newIds = ids.filter((id) => !existing.some((row) => row.id === id)).sort();
    if (newIds.length === 0) {
        return { newIds, unusable };
    }
    // The whole cart has one timer: the same start and end as the rest. After a failed payment that
    // end can be later than the maximum.
    const times = (key: 'heldSince' | 'expiresAt') => cart.map((row) => row[key]!.getTime());
    const expiresAt = cart.length ? new Date(Math.max(...times('expiresAt'))) : now;
    const heldSince = cart.length ? new Date(Math.min(...times('heldSince'))) : now;
    await Reservation.insert()
        .columns(
            'id',
            'saleId',
            'sessionId',
            'status',
            'items',
            'expiresAt',
            'heldSince',
            'statusSince',
        )
        .values(
            ...newIds.map((id) => [id, saleId, sessionId, 'cart', '[]', expiresAt, heldSince, now]),
        )
        .insert();
    return { newIds, unusable };
}

type LineResult = {
    /** What the line holds from now on */
    items: UnitRequest[];
    taken: Unit[];
    /** Units the line had, but can not use */
    returned: Unit[];
    reason: ReservationProblemReason | null;
    stocks: string[];
    missing: MissingUnits[];
};

/** Looks for the units that a line needs: first those that this visitor has left, then free ones. */
async function reserveLine({
    line,
    kept,
    pool,
    stocks,
    totals,
}: {
    line: CartLine;
    kept: Unit[];
    pool: Set<Unit>;
    stocks: Map<string, Stock>;
    /** Units in the whole cart, per stock */
    totals: Map<number, number>;
}): Promise<LineResult> {
    const keptOf = (stock: Stock) => kept.filter((unit) => unit.stockId === stock.id);
    const fail = (
        reason: ReservationProblemReason,
        keys: string[],
        missing: MissingUnits[] = [],
    ): LineResult => ({
        items: line.items.flatMap((item) => {
            const units = stocks.has(item.stock) ? keptOf(stocks.get(item.stock)!) : [];
            const seats = item.seats ? units.map((unit) => unit.seatKey!) : null;
            return units.length > 0 ? [{ stock: item.stock, quantity: units.length, seats }] : [];
        }),
        taken: [],
        returned: [],
        reason,
        stocks: keys,
        missing,
    });

    const unknown = line.items.filter((item) => stocks.get(item.stock)?.hasSeats !== !!item.seats);
    if (unknown.length > 0) {
        return fail(
            ReservationProblemReason.UnknownStock,
            unknown.map((item) => item.stock),
        );
    }

    // Without a capacity the administrator just removed the limit
    const needs = line.items
        .map((item) => ({ item, stock: stocks.get(item.stock)! }))
        .filter(({ stock }) => stock.capacity !== null)
        .map(({ item, stock }) => {
            const others = (totals.get(stock.id) ?? 0) - keptOf(stock).length;
            const maximum = Math.min(maxQuantity, (stock.maximumPerVisitor ?? Infinity) - others);
            return { item, stock, maximum, ...compareUnits(item, keptOf(stock)) };
        });
    const tooMany = needs.filter(
        ({ item, maximum, missing }) => missing > 0 && item.quantity > maximum,
    );
    let quantity = line.items[0].quantity;
    if (tooMany.length > 0) {
        quantity = Math.min(...tooMany.map(({ maximum }) => maximum));
        if (!line.partial || quantity <= 0) {
            return fail(
                ReservationProblemReason.MaximumReached,
                tooMany.map(({ item }) => item.stock),
            );
        }
    }

    const found: { stock: Stock; item: UnitRequest; units: Unit[]; needed: number }[] = [];
    for (const { item, stock, missingSeats } of needs) {
        const own = keptOf(stock);
        const needed = line.partial ? quantity : item.quantity;
        const missing = missingSeats?.length ?? Math.max(0, needed - own.length);
        const left = [...pool]
            .filter(
                (unit) =>
                    unit.stockId === stock.id &&
                    (!missingSeats || missingSeats.includes(unit.seatKey!)),
            )
            .slice(0, missing);
        const free = await lockFreeUnits(stock, {
            quantity: missing - left.length,
            seats: missingSeats?.filter((seat) => !left.some((unit) => unit.seatKey === seat)),
        });
        found.push({ stock, item, needed, units: [...own, ...left, ...free] });
    }

    const short = found.filter(({ units, needed }) => units.length < needed);
    if (short.length > 0) {
        quantity = Math.min(...short.map(({ units }) => units.length));
        if (!line.partial || quantity === 0) {
            return fail(
                ReservationProblemReason.NotAvailable,
                short.map(({ item }) => item.stock),
                short.map(({ item, stock, units, needed }) => ({
                    key: stock.key,
                    // One more piece is enough to try again when a part is fine too
                    quantity: line.partial ? 1 : needed - units.length,
                    seats: item.seats?.filter(
                        (seat) => !units.some((unit) => unit.seatKey === seat),
                    ),
                })),
            );
        }
    }

    const granted = found.flatMap(({ units, needed }) =>
        units.slice(0, line.partial ? quantity : needed),
    );
    let reason: ReservationProblemReason | null = null;
    if (short.length > 0) {
        reason = ReservationProblemReason.NotAvailable;
    } else if (tooMany.length > 0) {
        reason = ReservationProblemReason.MaximumReached;
    }
    return {
        items: line.partial ? line.items.map((item) => ({ ...item, quantity })) : line.items,
        taken: granted.filter((unit) => !kept.includes(unit)),
        returned: kept.filter((unit) => !granted.includes(unit)),
        reason,
        stocks: (short.length > 0 ? short : tooMany).map(({ item }) => item.stock),
        missing: [],
    };
}

/** Starts the timer of the whole cart again. */
export async function extendCart(cart: { saleId: string; sessionId: string }): Promise<void> {
    await transaction(() => updateExpiry(cart));
}

/** Gives everything in the cart of a visitor the same new end time. */
async function updateExpiry(cart: Cart) {
    await Reservation.update()
        .set(
            'expiresAt',
            new SQLGreatest(
                SQL.column('expiresAt'),
                new SQLLeast(
                    new SQLDateAddSeconds(now, durations.cart),
                    new SQLDateAddSeconds(SQL.column('heldSince'), durations.cartMaximum),
                ),
            ),
        )
        .where(isInCart(cart))
        .update();
}

/** What a visitor currently holds in the cart, and how many milliseconds are left. */
export async function getCart(
    saleId: string,
    sessionId: string,
): Promise<{ expiresIn: number | null; reservations: Reservation[] }> {
    const reservations = await Reservation.select(
        SQL.wildcard(),
        new SQLSelectAs(now, new SQLAlias('clock__now')),
    )
        .where(isInCart({ saleId, sessionId }))
        .orderBy('heldSince')
        .orderBy('id')
        .fetch();
    const expiresIn = reservations.map(
        ({ expiresAt, rawSelectedRow }) =>
            expiresAt!.getTime() - (rawSelectedRow!.clock.now as Date).getTime(),
    );
    return { expiresIn: expiresIn.length ? Math.min(...expiresIn) : null, reservations };
}
