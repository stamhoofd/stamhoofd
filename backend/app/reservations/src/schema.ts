import { DatabaseInstance, Migration } from '@stamhoofd/node-database';
import path from 'node:path';
import {
    getReservationsDatabase,
    getReservationsDatabaseConfig,
    getReservationsPoolOptions,
} from './database.js';

/**
 * Creates the database of the service when it does not exist yet, and runs its migrations. They have
 * their own history, in the `migrations` table of that database.
 *
 * @throws The original schema or migration error so the launcher can report its stack.
 */
export async function runReservationsMigrations(): Promise<void> {
    const database = getReservationsDatabaseConfig().DB_DATABASE;
    const server = new DatabaseInstance({
        ...getReservationsPoolOptions(),
        database: null,
        poolRole: 'migration',
    });

    try {
        await server.statement(
            `CREATE DATABASE IF NOT EXISTS ${server.escapeId(database)} DEFAULT CHARACTER SET = \`utf8mb4\` DEFAULT COLLATE = \`utf8mb4_0900_ai_ci\``,
        );
    } finally {
        await server.end();
    }

    await Migration.runAll(path.join(import.meta.dirname, 'migrations'), {
        database: getReservationsDatabase(),
        throwOnError: true,
    });
}
