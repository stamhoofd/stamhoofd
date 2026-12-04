import type { Application } from '@stamhoofd/node-application';
import { BackendApp } from '@stamhoofd/types/BackendApp';

export default {
    name: 'backup',
    async start(lifecycle) {
        process.title = 'stamhoofd-backup';
        const { default: backendEnv } = await import('@stamhoofd/backend-env');
        await backendEnv.load({ service: BackendApp.Backup });
        const { boot } = await import('./boot.js');
        await boot(lifecycle);
    },
} satisfies Application;
