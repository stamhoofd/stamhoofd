import { setTimeout as sleep } from 'node:timers/promises';
import { Database, DatabaseInstance } from '@stamhoofd/node-database';
import { SQLUTCNow } from '@stamhoofd/node-sql';

const maxAttempts = 5;

/** The clock of MySQL, as precise as the columns that store times. */
export const now = new SQLUTCNow(3);

/**
 * Runs the handler in one transaction, and again from the start when MySQL rolled it back because of
 * a deadlock, or when another request inserted the same row first.
 *
 * Needs READ COMMITTED: with the default level of MySQL, visitors that reserve the same product wait for
 * each other, and a request that waited for a lock still reads what was there before.
 */
export async function transaction<T>(handler: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await Database.instance.beginTransaction(handler, {
                isolationLevel: 'READ COMMITTED',
            });
        } catch (error) {
            const isDuplicate = (error as { code?: string }).code === 'ER_DUP_ENTRY';
            if (
                attempt >= maxAttempts ||
                !(DatabaseInstance.isDeadlockError(error) || isDuplicate)
            ) {
                throw error;
            }
            // Not all of them at the same moment again
            await sleep(Math.random() * 20 * attempt);
        }
    }
}
