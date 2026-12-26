import { SimpleError } from '@stamhoofd/common-errors';
import {
    PendingOrderReservation,
    SaleAvailability,
    StockAvailability,
    StockUsage,
} from '@stamhoofd/structures/reservations/Reservation.js';
import type { SQLExpression } from '@stamhoofd/node-sql';
import { SQL, SQLAlias, SQLCount, SQLDateAddSeconds, SQLSelectAs } from '@stamhoofd/node-sql';
import { now as databaseTime } from './database.js';
import { Reservation } from './models/Reservation.js';
import { Sale } from './models/Sale.js';
import { Stock } from './models/Stock.js';
import { Unit } from './models/Unit.js';

const cacheDuration = 1000;
const cache = new Map<string, { loadedAt: number; availability: Promise<SaleAvailability> }>();

/**
 * What is free in a sale. All visitors of a busy sale ask this every few seconds, so every process
 * counts at most once per second.
 */
export async function getAvailability(saleId: string): Promise<SaleAvailability> {
    const now = Date.now();
    const cached = cache.get(saleId);
    if (cached && now - cached.loadedAt < cacheDuration) {
        return await cached.availability;
    }

    for (const [id, { loadedAt }] of cache) {
        if (now - loadedAt >= cacheDuration) {
            cache.delete(id);
        }
    }
    const availability = loadAvailability(saleId);
    cache.set(saleId, { loadedAt: now, availability });
    return await availability;
}

async function loadAvailability(saleId: string): Promise<SaleAvailability> {
    const sale = await Sale.getByID(saleId);
    if (!sale) {
        throw new SimpleError({ code: 'unknown_sale', message: 'Unknown sale', statusCode: 404 });
    }

    // A big stock does not have a row for every free unit, so its capacity is what counts
    const [stocks, takenSeats] = await Promise.all([
        selectStocks(
            saleId,
            {
                total: SQL.column(Unit.table, 'id'),
                taken: SQL.column(Unit.table, 'reservationId'),
                held: inReservation(['cart', 'payment', 'releasing']),
            },
            { includeAdminOnly: false },
        ).fetch(),
        Unit.select()
            .join(
                SQL.innerJoin(Stock.table)
                    .where('id', SQL.parentColumn('stockId'))
                    .where('saleId', saleId)
                    .where('hasSeats', true),
            )
            .where('reservationId', '!=', null)
            .fetch(),
    ]);

    return SaleAvailability.create({
        status: sale.status,
        stocks: stocks.map((stock) => {
            const { total, taken, held } = getCounts(stock);
            return StockAvailability.create({
                key: stock.key,
                // Negative when more was sold than there is
                free: Math.max(0, (stock.hasSeats ? total : stock.capacity!) - taken),
                held,
                takenSeats: stock.hasSeats
                    ? takenSeats
                          .filter((unit) => unit.stockId === stock.id)
                          .map((unit) => unit.seatKey!)
                    : null,
            });
        }),
    });
}

/** Counts the units of every stock with a limit. An expression that is NULL does not count. */
function selectStocks(
    saleId: string,
    counts: Record<string, SQLExpression>,
    { includeAdminOnly }: { includeAdminOnly: boolean },
) {
    return Stock.select(
        SQL.wildcard(),
        ...Object.entries(counts).map(
            ([name, expression]) =>
                new SQLSelectAs(new SQLCount(expression), new SQLAlias('counts__' + name)),
        ),
    )
        .join(
            SQL.leftJoin(Unit.table)
                .where('stockId', SQL.parentColumn('id'))
                .where('adminOnly', includeAdminOnly ? [true, false] : [false]),
        )
        .join(SQL.leftJoin(Reservation.table).where('id', SQL.column(Unit.table, 'reservationId')))
        .where('saleId', saleId)
        .where('capacity', '!=', null)
        .groupBy(SQL.column('id'));
}

function getCounts(stock: Stock) {
    return stock.rawSelectedRow!.counts as Record<string, number>;
}

function inReservation(status: string[]) {
    return SQL.if(SQL.column(Reservation.table, 'status'), status).then(1);
}

/** What is in orders, for the comparison with the orders in the API. */
export async function getUsage(saleId: string): Promise<StockUsage[]> {
    const stocks = await selectStocks(
        saleId,
        { payment: inReservation(['payment']), final: inReservation(['final']) },
        { includeAdminOnly: true },
    ).fetch();
    return stocks.map((stock) => {
        const { payment, final } = getCounts(stock);
        return StockUsage.create({ key: stock.key, payment, final });
    });
}

/** Orders of all sales that have been waiting for their payment for more than five minutes, sorted by id. */
export async function getPendingOrders(
    afterOrderId: string,
    limit = 1000,
): Promise<PendingOrderReservation[]> {
    const rows = await SQL.select(
        'saleId',
        'orderId',
        new SQLSelectAs(SQL.min(SQL.column('statusSince')), new SQLAlias('orders__since')),
    )
        .from(Reservation.table)
        .where('status', 'payment')
        .where('statusSince', '<', new SQLDateAddSeconds(databaseTime, -5 * 60))
        .where('orderId', '>', afterOrderId)
        .groupBy(SQL.column('orderId'), SQL.column('saleId'))
        .orderBy('orderId')
        .limit(limit)
        .fetch();
    return rows.map((row) =>
        PendingOrderReservation.create({
            saleId: row[Reservation.table].saleId as string,
            orderId: row[Reservation.table].orderId as string,
            since: row.orders.since as Date,
        }),
    );
}
