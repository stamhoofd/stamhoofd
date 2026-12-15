import backendEnv from '@stamhoofd/backend-env';
import { runMigrationCommand } from '@stamhoofd/node-application-production';
import { BackendApp } from '@stamhoofd/types/BackendApp';

await runMigrationCommand('api-migrations', async () => {
    await backendEnv.load({ service: BackendApp.Api });
    const { run } = await import('./src/migrate.js');
    await run();
});
