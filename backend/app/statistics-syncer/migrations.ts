import backendEnv from '@stamhoofd/backend-env';
import { errorDiagnostics } from '@stamhoofd/common-errors';
import { BackendApp } from '@stamhoofd/types/BackendApp';
import { writeSync } from 'node:fs';

process.title = 'stamhoofd-statistics-syncer-migrations';
backendEnv
    .load({ service: BackendApp.StatisticsSyncer })
    .catch((error) => {
        writeSync(
            process.stderr.fd,
            `Failed to load environment: ${JSON.stringify(errorDiagnostics(error))}\n`,
        );
        process.exit(1);
    })
    .then(async () => {
        const { run } = await import('./src/migrate.js');
        await run();
        process.exit(0);
    })
    .catch((error) => {
        writeSync(
            process.stderr.fd,
            `Failed to run migrations: ${JSON.stringify(errorDiagnostics(error))}\n`,
        );
        process.exit(1);
    });
