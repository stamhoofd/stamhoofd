import backendEnv from '@stamhoofd/backend-env';
import { runMigrationCommand } from '@stamhoofd/node-application-production';
import { BackendApp } from '@stamhoofd/types/BackendApp';

process.title = 'stamhoofd-statistics-syncer-migrations';
await runMigrationCommand('statistics-syncer-migrations', async () => {
    await backendEnv.load({ service: BackendApp.StatisticsSyncer });
    const { run } = await import('./src/migrate.js');
    await run();
});
