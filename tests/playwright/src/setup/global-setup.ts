// Defines STAMHOOFD before any hoisted import evaluates @stamhoofd/structures
import '@stamhoofd/test-utils/environment';

import { shouldClearPlaywrightDatabases } from '@stamhoofd/cli';
import { initializeTelemetry } from '@stamhoofd/node-application';
import { bufferedTerminalLogs, terminalLogs } from '@stamhoofd/node-opentelemetry-terminal/application-logs';
import { TestUtils } from '@stamhoofd/test-utils';
import { CaddyHelper } from './helpers/CaddyHelper.js';
import { DatabaseHelper } from './helpers/DatabaseHelper.js';
import { FrontendBuilder } from './helpers/FrontendBuilder.js';
import { PlaywrightHooks } from './helpers/PlaywrightHooks.js';
import { SsoHelper } from './helpers/SsoHelper.js';
import { getWorkerCount } from './helpers/WorkerCount.js';

// Make sure initial env is loaded

TestUtils.globalSetup(new PlaywrightHooks());

export default async function globalSetup() {
    if (process.env.NODE_ENV !== 'test') {
        throw new Error(
            'Global setup should not run if not in test environment',
        );
    }

    const frontendBuilder = new FrontendBuilder();
    const caddyHelper = new CaddyHelper();
    const workerCount = getWorkerCount();

    if (!await caddyHelper.isRunning()) {
        console.log('Starting CI Caddy...');
        await caddyHelper.start();
        console.log('CI Caddy started.');
    }

    // Reserves the block of slots of this run: every port, domain and worker database is derived
    // from it, so nothing may run before this completed.
    await caddyHelper.configure(workerCount);

    // The SSO server is only reachable once its Caddy route is in place. Runs next to the frontend
    // build and the migrations, which take far longer.
    const startSso = async () => {
        if (!SsoHelper.isNeeded) {
            console.log('Skipped SSO server.');
            return;
        }
        console.log('Starting SSO server...');
        await SsoHelper.start(workerCount);
        console.log('SSO server started.');
    };

    const buildFrontend = async () => {
        if (process.env.STAMHOOFD_SKIP_FRONTEND_BUILD === 'true') {
            console.log('Skipped frontend build.');
            return;
        }
        await frontendBuilder.build();
    };

    /** Keep quiet diagnostics scoped to the failing worker's database. */
    const migrateDatabases = async () => {
        const { run: runMigrations } = await import('@stamhoofd/backend/migrate');
        const clear = shouldClearPlaywrightDatabases();
        const verbose = process.env.PLAYWRIGHT_VERBOSE === '1';
        const buffer = bufferedTerminalLogs();
        const telemetry = initializeTelemetry('playwright-setup', {
            logs: [() => verbose ? terminalLogs : buffer],
        });

        try {
            for (let workerId = 0; workerId < workerCount; workerId += 1) {
                const database = DatabaseHelper.getDatabaseName(workerId.toString());
                if (clear) {
                    if (verbose) {
                        console.log(`Dropping ${database}...`);
                    }
                    await DatabaseHelper.dropDatabase(database);
                }
                if (verbose) {
                    console.log(`Migrating ${database}...`);
                }
                TestUtils.setEnvironment('DB_DATABASE', database);
                await runMigrations();
                buffer.clear();
            }
        } catch (error) {
            buffer.replay();
            throw error;
        } finally {
            await telemetry.shutdown();
        }
    };

    for (const promise of [startSso(), buildFrontend(), migrateDatabases()]) {
        await promise;
    }
}
