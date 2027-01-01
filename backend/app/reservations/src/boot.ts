import { logs, SeverityNumber } from '@opentelemetry/api';
import { CORSMiddleware, LogMiddleware, TraceMiddleware } from '@stamhoofd/backend-middleware';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { Column, Database } from '@stamhoofd/node-database';
import { Version } from '@stamhoofd/structures/Version.js';
import type { ApplicationLifecycle } from '@stamhoofd/node-application';
import { observeHttpServer } from '@stamhoofd/node-application/http-metrics';
import {
    CORSPreflightEndpoint,
    matchedEndpointName,
    Router,
    RouterServer,
} from '@stamhoofd/node-endpoints';
import { BodyLimitMiddleware } from './body-limit.js';
import { startReleaseJob } from './release-job.js';
import { releaseExpired } from './release.js';
import { checkKeys } from './tokens.js';

const logger = logs.getLogger('@stamhoofd/backend-reservations');

process.env.TZ = 'UTC';
Error.stackTraceLimit = 50;

if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

export async function createServer(): Promise<RouterServer> {
    const router = new Router();
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/*');
    router.endpoints.push(new CORSPreflightEndpoint());

    const server = new RouterServer(router);
    server.addRequestMiddleware(LogMiddleware);
    server.addResponseMiddleware(LogMiddleware);
    // After LogMiddleware on purpose, see the renderer
    server.addRequestMiddleware(TraceMiddleware);
    server.addResponseMiddleware(CORSMiddleware);
    server.addRequestMiddleware(BodyLimitMiddleware);
    return server;
}

export const boot = async (lifecycle: ApplicationLifecycle) => {
    Column.setJSONVersion(Version);
    await checkKeys();
    // Before the first visitor arrives: gives the carts back the time that the service was down
    await releaseExpired();

    const server = await createServer();
    server.listen(STAMHOOFD.PORT);
    observeHttpServer(server.server, matchedEndpointName);
    const releaseJob = startReleaseJob();

    let shuttingDown = false;
    const shutdown = async () => {
        if (shuttingDown) return;
        shuttingDown = true;
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Shutting down' });
        server.defaultHeaders = { ...server.defaultHeaders, Connection: 'close' };
        if (server.server) {
            server.server.headersTimeout = 5000;
            server.server.keepAliveTimeout = 1;
        }

        try {
            await server.close();
            await releaseJob.stop();
            await Database.end();
        } catch (error) {
            await reportException({
                error,
                boundary: 'backend.shutdown',
                logger,
                body: 'Failed to stop the reservations service',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }

        await lifecycle.close();
        process.exit(0);
    };

    const handleSignal = (signal: NodeJS.Signals) => {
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
    await lifecycle.ready(server.server);
};
