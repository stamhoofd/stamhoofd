import { DatabaseInstance, Migration } from '@stamhoofd/node-database';
import path from 'node:path';
import {
    getStatisticsConnection,
    getStatisticsDatabaseConfig,
    getStatisticsPoolOptions,
} from './database.js';

export function getStatisticsMigrationsPath(): string {
    return path.join(import.meta.dirname, 'migrations');
}

/**
 * Run the migrations of the platform statistics database.
 *
 * That database keeps its own migration history, in its own `migrations` table, so it can be moved
 * to another server without dragging the main database along.
 *
 * @throws The original schema or migration error so the launcher can report its stack.
 */
export async function runStatisticsMigrations(): Promise<void> {
    const database = getStatisticsDatabaseConfig().DB_DATABASE;
    const globalDatabase = new DatabaseInstance({
        ...getStatisticsPoolOptions(),
        database: null,
        poolRole: 'migration',
    });

    try {
        await globalDatabase.statement(
            `CREATE DATABASE IF NOT EXISTS ${globalDatabase.escapeId(database)} DEFAULT CHARACTER SET = \`utf8mb4\` DEFAULT COLLATE = \`utf8mb4_0900_ai_ci\``,
        );
    } finally {
        await globalDatabase.end();
    }

    await Migration.runAll(getStatisticsMigrationsPath(), {
        database: getStatisticsConnection(),
        throwOnError: true,
    });
}
