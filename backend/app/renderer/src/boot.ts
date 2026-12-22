import { observeHttpServer } from '@stamhoofd/node-application/http-metrics';
import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { CORSPreflightEndpoint, matchedEndpointName, Router, RouterServer } from '@stamhoofd/node-endpoints';
import type { ApplicationLifecycle } from '@stamhoofd/node-application';
import { I18n } from '@stamhoofd/backend-i18n';
import { CORSMiddleware, LogMiddleware, TraceMiddleware } from '@stamhoofd/backend-middleware';
import { CpuService } from '@stamhoofd/logging/CpuService';
import { MemoryService } from '@stamhoofd/logging/MemoryService';
import { TrustedIPWhitelist } from './classes/TrustedIPWhitelist.js';
import { PrerenderEndpoint } from './endpoints/PrerenderEndpoint.js';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

// Set timezone!
process.env.TZ = 'UTC';
Error.stackTraceLimit = 50;

// Quick check
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

export const boot = async (lifecycle: ApplicationLifecycle) => {
    if (!process.env.STAM_DEV_SESSION || process.env.STAM_DEV_VERBOSE === '1') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Started Renderer' });
    }
    await I18n.load();

    // Load the trusted IP whitelist that guards the /prerender endpoint (no-op when not configured).
    await TrustedIPWhitelist.shared.load();
    TrustedIPWhitelist.shared.startAutoRefresh();
    PrerenderEndpoint.fileCache.startAutoPurge();

    const router = new Router();
    await router.loadEndpoints(import.meta.dirname + '/endpoints');
    router.endpoints.push(new CORSPreflightEndpoint());

    const routerServer = new RouterServer(router);
    routerServer.verbose = false;

    routerServer.addRequestMiddleware(LogMiddleware);
    routerServer.addResponseMiddleware(LogMiddleware);
    // After LogMiddleware on purpose: the last registered wrapRun is the outermost, and the span
    // has to be active before the request attributes are set so they are copied to it.
    routerServer.addRequestMiddleware(TraceMiddleware);

    // Add CORS headers
    routerServer.addResponseMiddleware(CORSMiddleware);

    routerServer.listen(STAMHOOFD.PORT ?? 9090);
    observeHttpServer(routerServer.server, matchedEndpointName);

    // Monitor CPU load and memory so the /health endpoint can report an overloaded renderer as unhealthy.
    if (STAMHOOFD.environment !== 'development' && STAMHOOFD.environment !== 'test') {
        CpuService.startMonitoring();
        MemoryService.startMonitoring();
    }

    if (routerServer.server) {
        // Default timeout is a bit too short
        routerServer.server.timeout = 15000;
    }

    const shutdown = async () => {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Shutting down' });
        // Disable keep alive
        routerServer.defaultHeaders = Object.assign(routerServer.defaultHeaders, { Connection: 'close' });
        if (routerServer.server) {
            routerServer.server.headersTimeout = 5000;
            routerServer.server.keepAliveTimeout = 1;
        }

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

        // Should not be needed, but added for security as sometimes a promise hangs somewhere
        await lifecycle.close();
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
    await lifecycle.ready(routerServer.server);
};
