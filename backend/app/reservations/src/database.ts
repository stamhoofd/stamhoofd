import { setTimeout as sleep } from 'node:timers/promises';
import { Database, DatabaseInstance } from '@stamhoofd/node-database';
import { SQLNow } from '@stamhoofd/node-sql';
import type { ReservationsEnvironment } from '@stamhoofd/types/Environment';

const maxAttempts = 5;

export function getReservationsDatabaseConfig(): ReservationsEnvironment['reservationsDatabase'] {
    const config = STAMHOOFD.reservationsDatabase;

    if (!config?.DB_DATABASE) {
        throw new Error('STAMHOOFD.reservationsDatabase is not set');
    }

    return config;
}

export function getReservationsPoolOptions() {
    const config = getReservationsDatabaseConfig();
    return {
        host: config.DB_HOST,
        user: config.DB_USER,
        password: config.DB_PASS,
        port: config.DB_PORT,
        connectionLimit: config.DB_CONNECTION_LIMIT,
    };
}

let instance: DatabaseInstance | undefined;

export function getReservationsDatabase(): DatabaseInstance {
    if (!instance) {
        instance = new DatabaseInstance({
            ...getReservationsPoolOptions(),
            database: getReservationsDatabaseConfig().DB_DATABASE,
            poolRole: 'main',
        });

        // Runs before the first query of every connection. With the default isolation level of MySQL,
        // two visitors that reserve the same product wait for each other. All times come from the
        // clock of MySQL, so that clock can't move an hour when summer time starts or ends.
        instance.pool.on('connection', (connection) => {
            void connection.query(
                "SET SESSION transaction_isolation = 'READ-COMMITTED', time_zone = '+00:00'",
            );
        });
    }
    return instance;
}

export async function endReservationsDatabase(): Promise<void> {
    const ending = instance;
    instance = undefined;
    await ending?.end();
}

/** The clock of MySQL, as precise as the columns that store times. */
export const now = new SQLNow(3);

/** Runs all queries in the handler on the database of this service, also those of models. */
export async function withReservationsDatabase<T>(handler: () => Promise<T>): Promise<T> {
    return await DatabaseInstance.use(getReservationsDatabase(), handler);
}

/**
 * Runs the handler in one transaction, and again from the start when MySQL rolled it back because of
 * a deadlock, or when another request inserted the same row first.
 */
export async function transaction<T>(handler: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await Database.instance.beginTransaction(handler);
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
