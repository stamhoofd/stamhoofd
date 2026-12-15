import { logs, SeverityNumber } from '@opentelemetry/api';
import { Column } from '@stamhoofd/node-database';
import { Version } from '@stamhoofd/structures';
import { endStatisticsConnection } from './database.js';
import { runStatisticsMigrations } from './schema.js';

const logger = logs.getLogger('@stamhoofd/backend-statistics-syncer');

Column.setJSONVersion(Version);
process.env.TZ = 'UTC';

if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

/**
 * Run statistics migrations and close their connection before returning to the launcher.
 * A shutdown signal lets the active work finish before signalling failure.
 *
 * @throws The migration error or interruption for command-level exception reporting.
 */
export async function run() {
    let killSignalReceived = false;
    const handler = () => {
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'Ignoring shutdown signal during migration',
        });
        killSignalReceived = true;
    };

    process.on('SIGTERM', handler);
    process.on('SIGINT', handler);

    try {
        await runStatisticsMigrations();

        if (killSignalReceived) {
            throw new Error('Migration interrupted by shutdown signal');
        }
    } finally {
        process.off('SIGTERM', handler);
        process.off('SIGINT', handler);

        // These migrations run on the statistics database only: the main one is never connected to.
        await endStatisticsConnection();
    }
}
