import type { Application } from '@stamhoofd/node-application';
import { BackendApp } from '@stamhoofd/types/BackendApp';

export default {
    name: 'renderer',
    async start(lifecycle) {
        process.title = 'stamhoofd-renderer';
        const { default: backendEnv } = await import('@stamhoofd/backend-env');
        await backendEnv.load({ service: BackendApp.Renderer });
        const { boot } = await import('./boot.js');
        await boot(lifecycle);
    },
} satisfies Application;
