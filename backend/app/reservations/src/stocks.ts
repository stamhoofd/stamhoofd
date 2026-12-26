import { SimpleError } from '@stamhoofd/common-errors';
import { execute, selectRows, transaction } from './database.js';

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
    /** Every unit is one of these seats. The capacity is the number of seats then. */
    seats?: SeatDefinition[];
};

export type SaleStatus = 'active' | 'paused';

export type SaleDefinition = {
    id: string;
    /** Time at which the API read the webshop, in milliseconds */
    version: number;
    status: SaleStatus;
    stocks: StockDefinition[];
};

export type Stock = {
    id: number;
    key: string;
    /** NULL when the administrator removed the limit */
    capacity: number | null;
    hasSeats: number;
};

export async function getStocks(saleId: string, keys: string[]): Promise<Map<string, Stock>> {
    if (keys.length === 0) {
        return new Map();
    }
    const rows = await selectRows<Stock>(
        'SELECT `id`, `key`, `capacity`, `hasSeats` FROM `stocks` WHERE `saleId` = ? AND `key` IN (?)',
        [saleId, keys],
    );
    return new Map(rows.map((row) => [row.key, row]));
}

/** Only one process at a time changes how many units the stocks of a sale have. */
export async function lockSale(saleId: string): Promise<{ version: number }> {
    const [sale] = await selectRows<{ version: number }>(
        'SELECT `version` FROM `sales` WHERE `id` = ? FOR UPDATE',
        [saleId],
    );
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
        await execute(
            'INSERT INTO `sales` (`id`, `status`, `createdAt`) VALUES (?, ?, NOW(3)) ON DUPLICATE KEY UPDATE `id` = `id`',
            [sale.id, sale.status],
        );
        const { version } = await lockSale(sale.id);
        if (sale.version < version) {
            return;
        }
        await execute('UPDATE `sales` SET `status` = ?, `version` = ? WHERE `id` = ?', [
            sale.status,
            sale.version,
            sale.id,
        ]);

        const keys = sale.stocks.map((stock) => stock.key);
        await execute(
            `UPDATE \`stocks\` SET \`capacity\` = NULL WHERE \`saleId\` = ?${keys.length ? ' AND `key` NOT IN (?)' : ''}`,
            keys.length ? [sale.id, keys] : [sale.id],
        );
        for (const stock of sale.stocks) {
            const capacity = stock.seats?.length ?? stock.capacity;
            const hasSeats = stock.seats !== undefined;
            await execute(
                'INSERT INTO `stocks` (`saleId`, `key`, `capacity`, `hasSeats`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `capacity` = ?, `hasSeats` = ?',
                [sale.id, stock.key, capacity, hasSeats, capacity, hasSeats],
            );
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
    const units = await selectRows<{
        id: number;
        seatKey: string;
        adminOnly: number;
        removed: number;
    }>('SELECT `id`, `seatKey`, `adminOnly`, `removed` FROM `units` WHERE `stockId` = ?', [
        stockId,
    ]);
    const existing = new Set(units.map((unit) => unit.seatKey));
    await insertUnits(
        seats
            .filter((seat) => !existing.has(seat.key))
            .map((seat) => ({ stockId, seatKey: seat.key, adminOnly: seat.adminOnly })),
    );

    const definitions = new Map(seats.map((seat) => [seat.key, seat]));
    for (const unit of units) {
        const seat = definitions.get(unit.seatKey);
        const adminOnly = seat?.adminOnly ?? !!unit.adminOnly;
        if (adminOnly !== !!unit.adminOnly || !seat !== !!unit.removed) {
            await execute('UPDATE `units` SET `adminOnly` = ?, `removed` = ? WHERE `id` = ?', [
                adminOnly,
                !seat,
                unit.id,
            ]);
        }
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
        await execute(
            'INSERT INTO `units` (`stockId`, `seatKey`, `adminOnly`, `removed`, `reservationId`) VALUES ?',
            [
                units
                    .slice(index, index + insertBatchSize)
                    .map((unit) => [
                        unit.stockId,
                        unit.seatKey ?? null,
                        unit.adminOnly ?? false,
                        unit.removed ?? false,
                        unit.reservationId ?? null,
                    ]),
            ],
        );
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
        const [stock] = await selectRows<Stock>(
            'SELECT `id`, `key`, `capacity`, `hasSeats` FROM `stocks` WHERE `id` = ?',
            [stockId],
        );
        if (stock.hasSeats) {
            await deleteRemovedSeats(stockId);
            continue;
        }

        const [{ total, free }] = await selectRows<{ total: number; free: number }>(
            'SELECT COUNT(*) AS `total`, COUNT(*) - COUNT(`reservationId`) AS `free` FROM `units` WHERE `stockId` = ?',
            [stockId],
        );
        const missing = Math.min((stock.capacity ?? 0) - total, maxFreeUnits - free);
        if (missing > 0) {
            await insertUnits(Array.from({ length: missing }, () => ({ stockId })));
        } else if (missing < 0) {
            await execute(
                'DELETE FROM `units` WHERE `stockId` = ? AND `reservationId` IS NULL LIMIT ?',
                [stockId, -missing],
            );
        }
    }
}

/**
 * Removes free seats that are gone from the seating plan, and seats that exist twice after an order
 * took a seat that was already sold.
 */
async function deleteRemovedSeats(stockId: number) {
    const units = await selectRows<{
        id: number;
        seatKey: string;
        removed: number;
        reservationId: string | null;
    }>(
        'SELECT `id`, `seatKey`, `removed`, `reservationId` FROM `units` WHERE `stockId` = ? ORDER BY `id`',
        [stockId],
    );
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
        await execute('DELETE FROM `units` WHERE `id` IN (?) AND `reservationId` IS NULL', [ids]);
    }
}

/**
 * Whether trying again makes sense after there were too few free units: a unit that another
 * transaction is only looking at is skipped, and a big stock keeps only some of its units ready.
 */
export async function canTryAgain(
    saleId: string,
    missing: { key: string; quantity: number; seats?: string[] }[],
): Promise<boolean> {
    const stocks = await getStocks(
        saleId,
        missing.map((item) => item.key),
    );
    const big = [...stocks.values()].filter((stock) => (stock.capacity ?? 0) > maxFreeUnits);
    if (big.length > 0) {
        await transaction(async () => {
            await lockSale(saleId);
            await adjustUnits(big.map((stock) => stock.id));
        });
    }

    for (const { key, quantity, seats } of missing) {
        const [{ free }] = await selectRows<{ free: number }>(
            `SELECT COUNT(*) AS \`free\` FROM \`units\` WHERE \`stockId\` = ? AND \`reservationId\` IS NULL AND \`adminOnly\` = 0 AND \`removed\` = 0${seats ? ' AND `seatKey` IN (?)' : ''}`,
            [stocks.get(key)!.id, seats],
        );
        if (free < quantity) {
            return false;
        }
    }
    return true;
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
 * @returns the ids of the units, possibly less than asked
 */
export async function lockFreeUnits(
    stock: Stock,
    { quantity, seats }: { quantity: number; seats?: string[] },
): Promise<number[]> {
    if (quantity <= 0) {
        return [];
    }
    if (seats) {
        const units = await selectRows<{ id: number }>(
            'SELECT `id` FROM `units` FORCE INDEX (`stockId_seatKey`) WHERE `stockId` = ? AND `seatKey` IN (?) AND `reservationId` IS NULL AND `adminOnly` = 0 AND `removed` = 0 FOR UPDATE SKIP LOCKED',
            [stock.id, seats],
        );
        return units.map((unit) => unit.id);
    }

    const last = lastTakenUnit.get(stock.id) ?? 0;
    let units = await lockFreeUnitsAfter(stock, last, quantity);
    if (units.length < quantity && last > 0) {
        // Units that became free again have a lower id
        units = await lockFreeUnitsAfter(stock, 0, quantity);
    }
    if (units.length > 0) {
        lastTakenUnit.set(stock.id, units[units.length - 1]);
    }
    return units;
}

/** MySQL would otherwise walk through the units of all stocks, because of the order on the id. */
async function lockFreeUnitsAfter(stock: Stock, id: number, quantity: number): Promise<number[]> {
    const units = await selectRows<{ id: number }>(
        'SELECT `id` FROM `units` FORCE INDEX (`stockId_reservationId`) WHERE `stockId` = ? AND `reservationId` IS NULL AND `id` > ? ORDER BY `id` LIMIT ? FOR UPDATE SKIP LOCKED',
        [stock.id, id, quantity],
    );
    return units.map((unit) => unit.id);
}

export async function assignUnits(unitIds: number[], reservationId: string): Promise<void> {
    if (unitIds.length > 0) {
        await execute('UPDATE `units` SET `reservationId` = ? WHERE `id` IN (?)', [
            reservationId,
            unitIds,
        ]);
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
    const units: { id: number; seatKey: string | null }[] = seats
        ? await selectRows(
              'SELECT `id`, `seatKey` FROM `units` WHERE `stockId` = ? AND `seatKey` IN (?) AND `reservationId` IS NULL FOR UPDATE',
              [stock.id, seats],
          )
        : await selectRows(
              'SELECT `id`, `seatKey` FROM `units` WHERE `stockId` = ? AND `reservationId` IS NULL LIMIT ? FOR UPDATE',
              [stock.id, quantity],
          );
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
    const originals = await selectRows<{ seatKey: string; adminOnly: number; removed: number }>(
        'SELECT `seatKey`, `adminOnly`, `removed` FROM `units` WHERE `stockId` = ? AND `seatKey` IN (?)',
        [stock.id, taken],
    );
    await insertUnits(
        taken.map((seatKey) => {
            const original = originals.find((unit) => unit.seatKey === seatKey);
            return {
                stockId: stock.id,
                seatKey,
                reservationId,
                adminOnly: !!original?.adminOnly,
                removed: original ? !!original.removed : true,
            };
        }),
    );
}
