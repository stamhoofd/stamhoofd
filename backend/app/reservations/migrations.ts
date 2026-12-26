import backendEnv from '@stamhoofd/backend-env';
import { runMigrationCommand } from '@stamhoofd/node-application-production';
import { BackendApp } from '@stamhoofd/types/BackendApp';

process.title = 'stamhoofd-reservations-migrations';
await runMigrationCommand('reservations-migrations', async () => {
    await backendEnv.load({ service: BackendApp.Reservations });
    const { run } = await import('./src/migrate.js');
    await run();
});
