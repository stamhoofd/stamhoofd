import { Column, terminalMigrationOutput } from '@stamhoofd/node-database';
import { Version } from '@stamhoofd/structures';
import { endStatisticsConnection } from './database.js';
import { runStatisticsMigrations } from './schema.js';

Column.setJSONVersion(Version);
process.env.TZ = 'UTC';

if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

const start = async () => {
    let killSignalReceived = false;
    const handler = () => {
        terminalMigrationOutput.error('Ignoring kill signal during migration');
        killSignalReceived = true;
    };

    process.on('SIGTERM', handler);
    process.on('SIGINT', handler);

    try {
        await runStatisticsMigrations();

        if (killSignalReceived) {
            terminalMigrationOutput.error(
                'Killing process due to received signal during migration',
            );
            process.exit(1);
        }
    } finally {
        process.off('SIGTERM', handler);
        process.off('SIGINT', handler);

        // These migrations run on the statistics database only: the main one is never connected to.
        await endStatisticsConnection();
    }
};

export async function run() {
    await start().catch((error) => {
        terminalMigrationOutput.error('Failed to run migrations', error);
        process.exit(1);
    });
}
