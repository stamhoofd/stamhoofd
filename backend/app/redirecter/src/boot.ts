import { observeHttpServer } from '@stamhoofd/node-application/http-metrics';
import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import type { ApplicationLifecycle } from '@stamhoofd/node-application';
import { matchedEndpointName, Router, RouterServer } from '@stamhoofd/node-endpoints';
import { LogMiddleware } from '@stamhoofd/backend-middleware';
import { Country } from '@stamhoofd/types/Country';
import { Geolocator } from './classes/Geolocator.js';

const logger = logs.getLogger('@stamhoofd/redirecter');

// Set timezone!
process.env.TZ = 'UTC';
Error.stackTraceLimit = 50;

// Quick check
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

export const boot = async (lifecycle: ApplicationLifecycle) => {
    await Geolocator.shared.load(import.meta.dirname + '/data/belgium.csv', Country.Belgium);

    // Netherlands not needed, because it is the current default
    // await Geolocator.shared.load(import.meta.dirname+"/data/netherlands.csv", Country.Netherlands)

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Initialising server' });
    const router = new Router();
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/*');

    const routerServer = new RouterServer(router);
    routerServer.verbose = false;
    routerServer.listen(STAMHOOFD.PORT ?? 9090);
    observeHttpServer(routerServer.server, matchedEndpointName);

    // Send the app version along
    routerServer.addRequestMiddleware(LogMiddleware);
    routerServer.addResponseMiddleware(LogMiddleware);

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
    await lifecycle.ready(routerServer.server);
};
