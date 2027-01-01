import { SimpleError } from '@stamhoofd/common-errors';
import { scalarToSQLExpression, SQL } from '@stamhoofd/node-sql';
import type { ReservationSaleStatus } from '@stamhoofd/structures/reservations/Reservation.js';
import { now, transaction } from './database.js';
import { Sale } from './models/Sale.js';
import { Stock } from './models/Stock.js';
import { Unit } from './models/Unit.js';

/** More free units than this are only added when others are taken, to keep big stocks small. */
export const maxFreeUnits = 20_000;

const insertBatchSize = 1000;

export type SeatDefinition = {
    key: string;
    adminOnly: boolean;
};

export type StockDefinition = {
    /** Identifies what can run out within the sale, e.g. `product:<id>` */
    key: string;
    capacity: number;
    /** Most units in the cart of one visitor */
    maximumPerVisitor?: number | null;
    /** Every unit is one of these seats. The capacity is the number of seats then. */
    seats?: SeatDefinition[] | null;
};

export type SaleDefinition = {
    id: string;
    /** Time at which the API read the webshop, in milliseconds */
    version: number;
    status: `${ReservationSaleStatus}`;
    stocks: StockDefinition[];
};

export async function getStocks(saleId: string, keys: string[]): Promise<Map<string, Stock>> {
    if (keys.length === 0) {
        return new Map();
    }
    const stocks = await Stock.select().where('saleId', saleId).where('key', keys).fetch();
    return new Map(stocks.map((stock) => [stock.key, stock]));
}

/** Only one process at a time changes how many units the stocks of a sale have. */
export async function lockSale(saleId: string): Promise<Sale> {
    const sale = await Sale.select().where('id', saleId).forUpdate().first(false);
    if (!sale) {
        throw new SimpleError({ code: 'unknown_sale', message: 'Unknown sale', statusCode: 404 });
    }
    return sale;
}

/**
 * Stores everything that can run out in a webshop. A stock that is no longer in the list is not
 * limited any more.
 */
export async function saveSale(sale: SaleDefinition): Promise<void> {
    await transaction(async () => {
        await Sale.insert()
            .columns('id', 'status', 'version', 'createdAt')
            .values([sale.id, sale.status, sale.version, now])
            .onDuplicateKeyUpdate(SQL.assignment('id', SQL.column('id')))
            .insert();
        const saved = await lockSale(sale.id);
        if (sale.version < saved.version) {
            return;
        }
        saved.status = sale.status as ReservationSaleStatus;
        saved.version = sale.version;
        await saved.save();

        const keys = sale.stocks.map((stock) => stock.key);
        // An empty NOT IN matches every stock
        await Stock.update()
            .set('capacity', null)
            .where('saleId', sale.id)
            .whereNot('key', keys)
            .update();
        for (const stock of sale.stocks) {
            const capacity = stock.seats?.length ?? stock.capacity;
            const hasSeats = !!stock.seats;
            const maximumPerVisitor = stock.maximumPerVisitor ?? null;
            await Stock.insert()
                .columns('saleId', 'key', 'capacity', 'maximumPerVisitor', 'hasSeats')
                .values([sale.id, stock.key, capacity, maximumPerVisitor, hasSeats])
                .onDuplicateKeyUpdate(
                    SQL.assignment('capacity', capacity),
                    SQL.assignment('maximumPerVisitor', scalarToSQLExpression(maximumPerVisitor)),
                    SQL.assignment('hasSeats', hasSeats),
                )
                .insert();
        }

        const stocks = await getStocks(sale.id, keys);
        for (const definition of sale.stocks) {
            const stock = stocks.get(definition.key)!;
            if (definition.seats) {
                await saveSeats(stock.id, definition.seats);
            } else {
                await adjustUnits([stock.id]);
            }
        }
    });
}

/**
 * Only touches the seats that changed: a visitor can not choose a seat while this transaction has
 * it locked.
 */
async function saveSeats(stockId: number, seats: SeatDefinition[]) {
    const units = await Unit.select().where('stockId', stockId).fetch();
    const existing = new Set(units.map((unit) => unit.seatKey));
    await insertUnits(
        seats
            .filter((seat) => !existing.has(seat.key))
            .map((seat) => ({ stockId, seatKey: seat.key, adminOnly: seat.adminOnly })),
    );

    const definitions = new Map(seats.map((seat) => [seat.key, seat]));
    for (const unit of units) {
        const seat = definitions.get(unit.seatKey!);
        // Only writes when something changed. Not the whole model: a visitor can take the seat now
        unit.adminOnly = seat?.adminOnly ?? unit.adminOnly;
        unit.removed = !seat;
        await unit.save();
    }
    await deleteRemovedSeats(stockId);
}

async function insertUnits(
    units: {
        stockId: number;
        seatKey?: string;
        adminOnly?: boolean;
        removed?: boolean;
        reservationId?: string;
    }[],
) {
    for (let index = 0; index < units.length; index += insertBatchSize) {
        await Unit.insert()
            .columns('stockId', 'seatKey', 'adminOnly', 'removed', 'reservationId')
            .values(
                ...units
                    .slice(index, index + insertBatchSize)
                    .map((unit) => [
                        unit.stockId,
                        unit.seatKey ?? null,
                        unit.adminOnly ?? false,
                        unit.removed ?? false,
                        unit.reservationId ?? null,
                    ]),
            )
            .insert();
    }
}

/**
 * Adds or removes free units until the stock has as many units as its capacity. Units that are taken
 * are never removed, so a stock can have more units than its capacity.
 *
 * Reserving a unit does not change the difference this calculates, so it is safe while visitors are
 * reserving. The caller has locked the sale.
 */
export async function adjustUnits(stockIds: number[]): Promise<void> {
    for (const stockId of stockIds) {
        const stock = await Stock.getByID(stockId, true);
        if (stock.hasSeats) {
            await deleteRemovedSeats(stockId);
            continue;
        }

        const units = Unit.select().where('stockId', stockId);
        const total = await units.clone().count();
        const free = total - (await units.count(SQL.column('reservationId')));
        const missing = Math.min((stock.capacity ?? 0) - total, maxFreeUnits - free);
        if (missing > 0) {
            await insertUnits(Array.from({ length: missing }, () => ({ stockId })));
        } else if (missing < 0) {
            await Unit.delete()
                .where('stockId', stockId)
                .where('reservationId', null)
                .limit(-missing)
                .delete();
        }
    }
}

/**
 * Removes free seats that are gone from the seating plan, and seats that exist twice after an order
 * took a seat that was already sold.
 */
async function deleteRemovedSeats(stockId: number) {
    const units = await Unit.select().where('stockId', stockId).orderBy('id').fetch();
    const seen = new Set(units.filter((unit) => unit.reservationId).map((unit) => unit.seatKey));
    const ids: number[] = [];
    for (const unit of units) {
        if (unit.reservationId) {
            continue;
        }
        if (unit.removed || seen.has(unit.seatKey)) {
            ids.push(unit.id);
        }
        seen.add(unit.seatKey);
    }
    if (ids.length > 0) {
        await Unit.delete().where('id', ids).where('reservationId', null).delete();
    }
}

export type MissingUnits = { key: string; quantity: number; seats?: string[] };

/**
 * Whether trying again makes sense after there were too few free units: a unit that another
 * transaction is only looking at is skipped, and a big stock keeps only some of its units ready.
 *
 * @param lines - what is missing in every line. One line that can succeed is enough.
 */
export async function canTryAgain(saleId: string, lines: MissingUnits[][]): Promise<boolean> {
    const missing = lines.flat();
    const stocks = await getStocks(saleId, [...new Set(missing.map((item) => item.key))]);
    const big = [...stocks.values()].filter((stock) => (stock.capacity ?? 0) > maxFreeUnits);
    if (big.length > 0) {
        await transaction(async () => {
            await lockSale(saleId);
            await adjustUnits(big.map((stock) => stock.id));
        });
    }

    const available = new Map<MissingUnits, boolean>();
    for (const item of missing) {
        const query = freeUnits(stocks.get(item.key)!);
        const free = await (item.seats ? query.where('seatKey', item.seats) : query).count();
        available.set(item, free >= item.quantity);
    }
    return lines.some((line) => line.every((item) => available.get(item)));
}

function freeUnits(stock: Stock) {
    return Unit.select()
        .where('stockId', stock.id)
        .where('reservationId', null)
        .where('adminOnly', false)
        .where('removed', false);
}

/**
 * The last unit this process gave away, per stock. Only used to know where to start looking: MySQL has
 * to step over every unit that was given away recently, which makes a search from the start slower
 * with every reservation of a busy sale.
 */
const lastTakenUnit = new Map<number, number>();

/**
 * Locks free units for the current transaction. Units that another transaction is taking are
 * skipped, so visitors never wait for each other.
 *
 * @returns possibly less units than asked
 */
export async function lockFreeUnits(
    stock: Stock,
    { quantity, seats }: { quantity: number; seats?: string[] },
): Promise<Unit[]> {
    if (quantity <= 0) {
        return [];
    }
    if (seats) {
        return await freeUnits(stock)
            .where('seatKey', seats)
            .forceIndex('stockId_seatKey')
            .forUpdate({ skipLocked: true })
            .fetch();
    }

    const last = lastTakenUnit.get(stock.id) ?? 0;
    let units = await lockFreeUnitsAfter(stock, last, quantity);
    if (units.length < quantity && last > 0) {
        // Units that became free again have a lower id
        units = await lockFreeUnitsAfter(stock, 0, quantity);
    }
    if (units.length > 0) {
        lastTakenUnit.set(stock.id, units[units.length - 1].id);
    }
    return units;
}

/** MySQL would otherwise walk through the units of all stocks, because of the order on the id. */
async function lockFreeUnitsAfter(stock: Stock, id: number, quantity: number): Promise<Unit[]> {
    return await Unit.select()
        .where('stockId', stock.id)
        .where('reservationId', null)
        .where('id', '>', id)
        .orderBy('id')
        .limit(quantity)
        .forceIndex('stockId_reservationId')
        .forUpdate({ skipLocked: true })
        .fetch();
}

export async function assignUnits(unitIds: number[], reservationId: string): Promise<void> {
    if (unitIds.length > 0) {
        await Unit.update().set('reservationId', reservationId).where('id', unitIds).update();
    }
}

/**
 * Gives units to an order that already exists, also when nothing is free any more: the stock gets
 * more units than its capacity then. Waits for units that a visitor is taking, so it only adds units
 * when there really are too few. The caller has locked the sale.
 */
export async function assignUnitsToOrder(
    stock: Stock,
    {
        quantity,
        seats,
        reservationId,
    }: { quantity: number; seats?: string[]; reservationId: string },
): Promise<void> {
    if (quantity <= 0) {
        return;
    }
    const free = Unit.select().where('stockId', stock.id).where('reservationId', null).forUpdate();
    const units = await (seats ? free.where('seatKey', seats) : free.limit(quantity)).fetch();
    await assignUnits(
        units.map((unit) => unit.id),
        reservationId,
    );

    if (!seats) {
        const extra = quantity - units.length;
        await insertUnits(
            Array.from({ length: extra }, () => ({ stockId: stock.id, reservationId })),
        );
        return;
    }

    const taken = seats.filter((seat) => !units.some((unit) => unit.seatKey === seat));
    if (taken.length === 0) {
        return;
    }
    const originals = await Unit.select()
        .where('stockId', stock.id)
        .where('seatKey', taken)
        .fetch();
    await insertUnits(
        taken.map((seatKey) => {
            const original = originals.find((unit) => unit.seatKey === seatKey);
            return {
                stockId: stock.id,
                seatKey,
                reservationId,
                adminOnly: original?.adminOnly ?? false,
                removed: original?.removed ?? true,
            };
        }),
    );
}
