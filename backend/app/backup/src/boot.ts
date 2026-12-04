import { errorDiagnostics } from '@stamhoofd/common-errors';
import { waitForListening, type ApplicationLifecycle } from '@stamhoofd/node-application';
import { CORSPreflightEndpoint, Router, RouterServer } from '@stamhoofd/node-endpoints';
import { CORSMiddleware, LogMiddleware } from '@stamhoofd/backend-middleware';
import { startCrons, stopCrons, waitForCrons } from '@stamhoofd/crons';
import { loadLogger } from '@stamhoofd/logging';
import { cleanBackups } from './helpers/backup.js';

// Set timezone!
process.env.TZ = 'UTC';
Error.stackTraceLimit = 50;

// Quick check
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

export const boot = async (lifecycle: ApplicationLifecycle) => {
    console.log('Started Backup.');
    loadLogger();
    const router = new Router();
    await router.loadEndpoints(import.meta.dirname + '/endpoints');
    router.endpoints.push(new CORSPreflightEndpoint());

    const routerServer = new RouterServer(router);
    routerServer.verbose = false;

    // Send the app version along
    routerServer.addRequestMiddleware(LogMiddleware);

    // Add CORS headers
    routerServer.addResponseMiddleware(CORSMiddleware);

    routerServer.listen(STAMHOOFD.PORT ?? 9090);

    if (routerServer.server) {
        // Default timeout is a bit too short
        routerServer.server.timeout = 15000;
    }

    if (STAMHOOFD.environment === 'development') {
        await lifecycle.ready(routerServer.server);
        return;
    }

    let shuttingDown = false;
    const shutdown = async () => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log('Shutting down...');
        // Disable keep alive
        routerServer.defaultHeaders = Object.assign(routerServer.defaultHeaders, {
            Connection: 'close',
        });
        if (routerServer.server) {
            routerServer.server.headersTimeout = 5000;
            routerServer.server.keepAliveTimeout = 1;
        }

        stopCrons();

        try {
            await routerServer.close();
            console.log('HTTP server stopped');
        } catch (error) {
            console.error('Failed to stop HTTP server:', errorDiagnostics(error));
        }

        await waitForCrons();
        await lifecycle.close();

        // Should not be needed, but added for security as sometimes a promise hangs somewhere
        process.exit(0);
    };

    process.on('SIGTERM', () => {
        console.info('SIGTERM signal received.');
        shutdown().catch((error) => {
            console.error('Shutdown failed', errorDiagnostics(error));
            process.exit(1);
        });
    });

    process.on('SIGINT', () => {
        console.info('SIGINT signal received.');
        shutdown().catch((error) => {
            console.error('Shutdown failed', errorDiagnostics(error));
            process.exit(1);
        });
    });

    if (routerServer.server) await waitForListening(routerServer.server);

    // Register crons
    await import('./crons.js');
    startCrons({ allowReadOnly: true, allowBeforeSeeds: true });

    // Clean backups on boot (bit faster to retrieve the timestamp of the last backup for the health endpoint)
    await cleanBackups();
    await lifecycle.ready();
};
