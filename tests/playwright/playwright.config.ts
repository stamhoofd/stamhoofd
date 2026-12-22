import { defineConfig, devices } from '@playwright/test';
import { getWorkerCount } from './src/setup/helpers/WorkerCount.js';

/** Tests for phones, run in WebKit and Chromium only. Playwright runs the compiled .js files from dist. */
const phoneTests = /\.phone\.spec\.[jt]s$/;

/**
 * Skips tests tagged @extra unless explicitly requested via PLAYWRIGHT_INCLUDE_EXTRA env var.
 * Tests tagged @extra-<browser> are only skipped in that browser, and still run in the other one.
 */
function skipExtra(browser?: 'chromium' | 'webkit') {
    if (process.env.PLAYWRIGHT_INCLUDE_EXTRA) {
        return undefined;
    }
    const extra = /@extra(?!-)/;
    return browser ? [extra, new RegExp(`@extra-${browser}`)] : extra;
}

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
    globalSetup: './src/setup/global-setup.js',
    globalTeardown: './src/setup/global-teardown.js',
    testDir: './src/tests',
    grepInvert: skipExtra(),
    /* Run tests in files in parallel */
    fullyParallel: true, // Keeping this false decreases the difference between CI and local running
    /* Fail the build on CI if you accidentally left test.only in the source code. */
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    /* Must match the number of slots the global setup reserves, see WorkerCount. */
    workers: getWorkerCount(),
    /* Reporter to use. See https://playwright.dev/docs/test-reporters */
    reporter: [
        [process.env.PLAYWRIGHT_VERBOSE ? 'line' : 'dot'],
        ...(process.env.CI ? [['blob'] as ['blob']] : []),
        ['./src/reporters/progress.js'],
    ],

    // Suppress logs in tests
    quiet: true,

    build: {
        // Disable buggy transpilation we don't need
        // this tries to transpile sources,
        external: [import.meta.resolve('../../../').replace('file://', '/') + '/backend/**', import.meta.resolve('../../../').replace('file://', '/') + '/shared/**'],
    },

    /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
    use: {
        /* Base URL to use in actions like `await page.goto('')`. */
        // baseURL: 'http://localhost:3000',

        // Capture screenshot after each test failure.
        screenshot: 'only-on-failure',

        /* Keep the trace of the first failing attempt: the retry of a flaky test usually passes. See https://playwright.dev/docs/trace-viewer */
        trace: process.env.CI ? 'retain-on-first-failure' : 'retain-on-failure',

        // todo
        headless: process.env.HEADED ? false : true,
        // ignoreHTTPSErrors: true,
        launchOptions: {
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--window-position=2721,66'],
        },
        navigationTimeout: process.env.CI ? 30_000 : 10_000,
        actionTimeout: process.env.CI ? 30_000 : 10_000,
    },

    /* Configure projects for major browsers */
    projects: [
        {
            name: 'chromium',
            testIgnore: phoneTests,
            use: {
                ...devices['Desktop Chrome'],
                channel: 'chromium',
                // Clicks wait until an element stops moving, so sliding views and popups make up a large part of the test time.
                // *.phone.spec.ts keep them, a test can turn them on again with page.emulateMedia, and the weekly run in CI
                // keeps them everywhere. Also applies to contexts created with browser.newContext().
                reducedMotion: process.env.PLAYWRIGHT_ANIMATIONS ? 'no-preference' : 'reduce',
            },
        },
        // Phone tests (*.phone.spec.ts) run in the engines of iOS Safari and Chrome on Android, with touch
        {
            name: 'phone-webkit',
            testMatch: phoneTests,
            grepInvert: skipExtra('webkit'),
            use: {
                ...devices['iPhone 15'],
                // The Chromium flags above are unknown to WebKit
                launchOptions: {},
                // WebKit does not read the NSS database that trusts the local Caddy certificate on CI
                ignoreHTTPSErrors: true,
            },
        },
        {
            name: 'phone-chromium',
            testMatch: phoneTests,
            grepInvert: skipExtra('chromium'),
            use: {
                ...devices['Pixel 7'],
                channel: 'chromium',
            },
        },
    ],
});
