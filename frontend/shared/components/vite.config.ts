import { defaultInclude } from 'vitest/config';
import { resolve } from 'path';
import { buildConfig } from '@stamhoofd/vite-config';
import { FrontendApp } from '@stamhoofd/types/FrontendApp';

// Set timezone!
process.env.TZ = 'UTC';

const config = await buildConfig({
    name: FrontendApp.WebApp,
    port: 0,
    frontendDir: resolve(import.meta.dirname, '../..'),
});

// Run dashboard, webshop and registration browser tests with the existing components suite.
config.test = {
    ...config.test,
    include: [...defaultInclude, '../../app/dashboard/src/**/*.test.ts', '../../app/webshop/src/**/*.test.ts', '../../app/registration/src/**/*.test.ts'],
    browser: {
        ...config.test!.browser!,
        expect: {
            toMatchScreenshot: {
                // The same images for every operating system, next to the test. Other screenshots are ignored by git.
                resolveScreenshotPath: ({ arg, ext, root, testFileDirectory }) => resolve(root, testFileDirectory, 'snapshots', arg + ext),
                // Without the directory of the test, that can be in another package
                resolveDiffPath: ({ arg, ext, root, attachmentsDir, testFileName }) => resolve(root, attachmentsDir, testFileName, arg + ext),
            },
        },
    },
};

export default config;
