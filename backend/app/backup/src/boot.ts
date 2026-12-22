import { observeHttpServer } from '@stamhoofd/node-application/http-metrics';
import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { waitForListening } from '@stamhoofd/node-application';
import type { ApplicationLifecycle } from '@stamhoofd/node-application';
import {
    CORSPreflightEndpoint,
    matchedEndpointName,
    Router,
    RouterServer,
} from '@stamhoofd/node-endpoints';
import { CORSMiddleware, LogMiddleware } from '@stamhoofd/backend-middleware';
import { startCrons, stopCrons, waitForCrons } from '@stamhoofd/crons';
import { cleanBackups, refreshLastBinaryBackup } from './helpers/backup.js';

const logger = logs.getLogger('@stamhoofd/backend-backup');

// Set timezone!
process.env.TZ = 'UTC';
Error.stackTraceLimit = 50;

// Quick check
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

export const boot = async (lifecycle: ApplicationLifecycle) => {
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Started Backup' });
    const router = new Router();
    await router.loadEndpoints(import.meta.dirname + '/endpoints');
    router.endpoints.push(new CORSPreflightEndpoint());

    const routerServer = new RouterServer(router);
    routerServer.verbose = false;

    // Send the app version along
    routerServer.addRequestMiddleware(LogMiddleware);
    routerServer.addResponseMiddleware(LogMiddleware);

    // Add CORS headers
    routerServer.addResponseMiddleware(CORSMiddleware);

    routerServer.listen(STAMHOOFD.PORT ?? 9090);
    observeHttpServer(routerServer.server, matchedEndpointName);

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
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Shutting down' });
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
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'HTTP server stopped' });
        } catch (error) {
            await reportException({
                error,
                boundary: 'backend.shutdown',
                logger,
                body: 'Failed to stop HTTP server',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }

        await waitForCrons();
        await lifecycle.close();

        // Should not be needed, but added for security as sometimes a promise hangs somewhere
        process.exit(0);
    };

    const handleSignal = (signal: NodeJS.Signals) => {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Received shutdown signal',
            attributes: { signal },
        });
        void shutdown().catch(async (error) => {
            await reportException({
                error,
                boundary: 'backend.shutdown',
                logger,
                eventName: 'application.shutdown.failed',
                severityNumber: SeverityNumber.FATAL,
                body: 'Shutdown failed',
                attributes: { signal, errorType: errorDiagnostics(error).errorType },
            });
            await lifecycle.close().finally(() => process.exit(1));
        });
    };
    process.on('SIGTERM', handleSignal);
    process.on('SIGINT', handleSignal);

    if (routerServer.server) await waitForListening(routerServer.server);

    // Register crons
    await import('./crons.js');
    startCrons({ allowReadOnly: true, allowBeforeSeeds: true });

    // Restore the backup timestamps for the health endpoint, which are kept in memory only
    await refreshLastBinaryBackup();
    await cleanBackups();
    await lifecycle.ready();
};
