import type { Application } from '@stamhoofd/node-application';
import { BackendApp } from '@stamhoofd/types/BackendApp';

export default {
    name: 'redirecter',
    async start(lifecycle) {
        process.title = 'stamhoofd-redirecter';
        const { default: backendEnv } = await import('@stamhoofd/backend-env');
        await backendEnv.load({ service: BackendApp.Redirecter });
        const { boot } = await import('./boot.js');
        await boot(lifecycle);
    },
} satisfies Application;
