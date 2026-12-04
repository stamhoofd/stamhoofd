import type { Application } from '@stamhoofd/node-application';
import { BackendApp } from '@stamhoofd/types/BackendApp';

export default {
    name: 'api',
    async start(lifecycle) {
        process.title = 'stamhoofd-api';
        const { default: backendEnv } = await import('@stamhoofd/backend-env');
        await backendEnv.load({ service: BackendApp.Api });
        if (STAMHOOFD.environment === 'development') {
            const { run } = await import('./migrate.js');
            await run();
        }
        const { boot } = await import('./boot.js');

        await boot({ killProcess: true, lifecycle });
    },
} satisfies Application;
