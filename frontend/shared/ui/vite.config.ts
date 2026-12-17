import { buildConfig } from '@stamhoofd/vite-config';
import { FrontendApp } from '@stamhoofd/types/FrontendApp';

process.env.TZ = 'UTC';

const config = await buildConfig({
    name: FrontendApp.WebApp,
    port: 0,
    frontendDir: new URL('../..', import.meta.url).pathname,
});

// Only this package's own setup: the shared frontend setup loads @stamhoofd/components and the app services
config.test = {
    ...config.test,
    setupFiles: ['vitest-browser-vue', new URL('./tests/setup.ts', import.meta.url).pathname],
};

export default config;
