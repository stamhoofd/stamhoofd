import { buildConfig } from '@stamhoofd/vite-config';
import { FrontendApp } from '@stamhoofd/types/FrontendApp';

process.env.TZ = 'UTC';

const config = await buildConfig({
    name: FrontendApp.WebApp,
    port: 0,
    frontendDir: new URL('../..', import.meta.url).pathname,
});

config.test = {
    ...config.test,
    setupFiles: [...(config.test?.setupFiles ?? []), new URL('./tests/setup.ts', import.meta.url).pathname],
};

export default config;
