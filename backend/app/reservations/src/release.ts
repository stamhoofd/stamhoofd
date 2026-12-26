import { logs } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { execute, selectRows, transaction } from './database.js';
import { durations } from './durations.js';
import { adjustUnits, lockSale } from './stocks.js';

const logger = logs.getLogger('@stamhoofd/backend-reservations');
const batchSize = 500;

/**
 * Makes everything free that was let go or that expired. This is the only place where units become
 * free. Every process runs it a few times per second; per sale they wait for each other.
 */
export async function releaseExpired(): Promise<void> {
    await updateHeartbeat();

    const sales = await selectRows<{ saleId: string }>(
        "SELECT `saleId` FROM `reservations` WHERE `status` = 'releasing' UNION SELECT `saleId` FROM `reservations` WHERE `status` = 'cart' AND `expiresAt` <= NOW(3)",
        [],
    );
    for (const { saleId } of sales) {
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

/** @returns whether there can be more to release */
async function releaseBatch(saleId: string): Promise<boolean> {
    return await transaction(async () => {
        await lockSale(saleId);

        // Skips what a visitor is changing right now: that is picked up in the next round
        const rows = await selectRows<{ id: string }>(
            "SELECT `id` FROM `reservations` WHERE `saleId` = ? AND (`status` = 'releasing' OR (`status` = 'cart' AND `expiresAt` <= NOW(3))) LIMIT ? FOR UPDATE SKIP LOCKED",
            [saleId, batchSize],
        );
        if (rows.length === 0) {
            return false;
        }

        const ids = rows.map((row) => row.id);
        const stocks = await selectRows<{ stockId: number }>(
            'SELECT DISTINCT `stockId` FROM `units` WHERE `reservationId` IN (?)',
            [ids],
        );
        await execute('UPDATE `units` SET `reservationId` = NULL WHERE `reservationId` IN (?)', [
            ids,
        ]);
        await execute(
            "UPDATE `reservations` SET `status` = 'released', `expiresAt` = NULL, `statusSince` = NOW(3) WHERE `id` IN (?)",
            [ids],
        );
        await adjustUnits(stocks.map((stock) => stock.stockId));
        return rows.length === batchSize;
    });
}

/**
 * Visitors could not order while the service was down, so that time does not count for their carts.
 */
async function updateHeartbeat(): Promise<void> {
    await transaction(async () => {
        const [{ heartbeatAt, gap }] = await selectRows<{ heartbeatAt: Date; gap: number }>(
            'SELECT `heartbeatAt`, TIMESTAMPDIFF(MICROSECOND, `heartbeatAt`, NOW(3)) / 1000000 AS `gap` FROM `service_state` WHERE `id` = 1 FOR UPDATE',
            [],
        );
        if (gap > durations.outage) {
            // A cart from after the last round only gets back the time since it was made
            await execute(
                "UPDATE `reservations` SET `expiresAt` = `expiresAt` + INTERVAL LEAST(?, TIMESTAMPDIFF(MICROSECOND, `heldSince`, NOW(3)) / 1000000) SECOND, `heldSince` = `heldSince` + INTERVAL LEAST(?, TIMESTAMPDIFF(MICROSECOND, `heldSince`, NOW(3)) / 1000000) SECOND WHERE `status` = 'cart' AND `expiresAt` > ?",
                [gap, gap, heartbeatAt],
            );
        }
        await execute('UPDATE `service_state` SET `heartbeatAt` = NOW(3) WHERE `id` = 1', []);
    });
}
