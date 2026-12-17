import { buildConfig } from '@stamhoofd/vite-config';
import { FrontendApp } from '@stamhoofd/types/FrontendApp';

const config = await buildConfig({
    name: FrontendApp.WebApp,
    port: 0,
    frontendDir: new URL('../..', import.meta.url).pathname,
});

// The shared frontend setup loads @stamhoofd/components and the app services, which this package does not depend on
config.test = {
    ...config.test,
    setupFiles: [],
};

export default config;
