import type { Application } from '@stamhoofd/node-application';
import { BackendApp } from '@stamhoofd/types/BackendApp';

export default {
    name: 'reservations',
    async start(lifecycle) {
        process.title = 'stamhoofd-reservations';
        const { default: backendEnv } = await import('@stamhoofd/backend-env');
        await backendEnv.load({ service: BackendApp.Reservations });
        if (STAMHOOFD.environment === 'development') {
            const { run } = await import('./migrate.js');
            await run();
        }
        const { boot } = await import('./boot.js');
        await boot(lifecycle);
    },
} satisfies Application;
