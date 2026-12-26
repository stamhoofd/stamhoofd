import { logs, SeverityNumber } from '@opentelemetry/api';
import { Database } from '@stamhoofd/node-database';
import { runReservationsMigrations } from './schema.js';

const logger = logs.getLogger('@stamhoofd/backend-reservations');

process.env.TZ = 'UTC';

if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

/**
 * Run reservations migrations. In development, the service continues in the same process.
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
        // Reads the DB_ settings again, in case something connected before the environment was loaded
        await Database.reload({});
        await runReservationsMigrations();

        if (killSignalReceived) {
            throw new Error('Migration interrupted by shutdown signal');
        }
    } finally {
        process.off('SIGTERM', handler);
        process.off('SIGINT', handler);
    }
}
