import { logs } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { Database } from '@stamhoofd/node-database';
import { SQL, SQLAlias, SQLDateAddSeconds, SQLSelectAs, SQLWhereOr } from '@stamhoofd/node-sql';
import { now, transaction } from './database.js';
import { durations } from './durations.js';
import { Cart } from './models/Cart.js';
import { Reservation } from './models/Reservation.js';
import { ServiceState } from './models/ServiceState.js';
import { Unit } from './models/Unit.js';
import { adjustUnits, lockSale } from './stocks.js';

const logger = logs.getLogger('@stamhoofd/backend-reservations');
const batchSize = 500;

/**
 * Makes everything free that was let go or that expired. This is the only place where units become
 * free. Every process runs it a few times per second; per sale they wait for each other.
 */
export async function releaseExpired(): Promise<void> {
    await updateHeartbeat();

    const rows = await SQL.select(SQL.distinct(SQL.column('saleId')))
        .from(Reservation.table)
        .where(isOver())
        .fetch();
    for (const { saleId } of rows.map((row) => row[Reservation.table] as { saleId: string })) {
        try {
            while (await releaseBatch(saleId)) {
                // A big sale can have more to release than fits in one transaction
            }
        } catch (error) {
            // The other sales don't have to wait for this one
            void reportException({
                error,
                boundary: 'backend.reservations.release',
                logger,
                body: 'Failed to release the reservations of a sale',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }
    }
}

function isOver() {
    return new SQLWhereOr([
        SQL.where('status', 'releasing'),
        SQL.where('status', 'cart').and('expiresAt', '<=', now),
    ]);
}

/** @returns whether there can be more to release */
async function releaseBatch(saleId: string): Promise<boolean> {
    return await transaction(async () => {
        await lockSale(saleId);

        // Skips what a visitor is changing right now: that is picked up in the next round
        const rows = await Reservation.select()
            .where('saleId', saleId)
            .where(isOver())
            .limit(batchSize)
            .forUpdate({ skipLocked: true })
            .fetch();
        if (rows.length === 0) {
            return false;
        }

        const ids = rows.map((row) => row.id);
        const stocks = await SQL.select(SQL.distinct(SQL.column('stockId')))
            .from(Unit.table)
            .where('reservationId', ids)
            .fetch();
        await Unit.update().set('reservationId', null).where('reservationId', ids).update();
        // Only an order can still need it: a payment that arrives late takes its stock back
        await Reservation.delete().where('id', ids).where('orderId', null).delete();
        await Reservation.update()
            .set('status', 'released')
            .set('expiresAt', null)
            .set('statusSince', now)
            .where('id', ids)
            .update();
        await adjustUnits(stocks.map((row) => row[Unit.table].stockId as number));
        return rows.length === batchSize;
    });
}

/**
 * Visitors could not order while the service was down, so that time does not count for their carts.
 */
async function updateHeartbeat(): Promise<void> {
    await transaction(async () => {
        const state = await ServiceState.select(
            SQL.wildcard(),
            new SQLSelectAs(now, new SQLAlias('clock__now')),
        )
            .forUpdate()
            .first(true);
        const { heartbeatAt } = state;
        const gap =
            ((state.rawSelectedRow!.clock.now as Date).getTime() - heartbeatAt.getTime()) / 1000;
        if (gap > durations.outage) {
            // A cart from after the last round only gets back the time since it was made
            await Database.instance.update(
                "UPDATE `reservations` SET `expiresAt` = `expiresAt` + INTERVAL LEAST(?, TIMESTAMPDIFF(MICROSECOND, `heldSince`, UTC_TIMESTAMP(3)) / 1000000) SECOND, `heldSince` = `heldSince` + INTERVAL LEAST(?, TIMESTAMPDIFF(MICROSECOND, `heldSince`, UTC_TIMESTAMP(3)) / 1000000) SECOND WHERE `status` = 'cart' AND `expiresAt` > ?",
                [gap, gap, heartbeatAt],
            );
        }
        await ServiceState.update().set('heartbeatAt', now).where('id', state.id).update();
    });
}

/** Forgets visitors whose session ended. */
export async function deleteOldCarts(): Promise<void> {
    await transaction(async () => {
        await Cart.delete()
            .where('changedAt', '<', new SQLDateAddSeconds(now, -durations.session))
            .limit(10_000)
            .delete();
    });
}
