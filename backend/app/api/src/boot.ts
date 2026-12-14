import { observeHttpServer } from '@stamhoofd/node-application/http-metrics';
import { Column, Database, Migration } from '@stamhoofd/node-database';
import { ApplicationLifecycle } from '@stamhoofd/node-application';
import {
    CORSPreflightEndpoint,
    matchedEndpointName,
    Router,
    RouterServer,
} from '@stamhoofd/node-endpoints';
import {
    CORSMiddleware,
    registerHttpRequestLogs,
    traceHttpRequest,
    VersionMiddleware,
} from '@stamhoofd/backend-middleware';
import { checkReadOnly } from '@stamhoofd/crons';
import { Email } from '@stamhoofd/email';
import { CpuService } from '@stamhoofd/logging/CpuService';
import { MemoryService } from '@stamhoofd/logging/MemoryService';
import { Version } from '@stamhoofd/structures';
import { sleep } from '@stamhoofd/utility';

import { AutoEncoder } from '@stamhoofd/common-encoding';
import { errorDiagnostics, SimpleError } from '@stamhoofd/common-errors';
import { markAllSeedsFinished, startCrons, stopCrons, waitForCrons } from '@stamhoofd/crons';
import { AuditLog, Platform } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { resumeEmails } from './helpers/EmailResumer.js';
import { GlobalHelper } from './helpers/GlobalHelper.js';
import { waitUntilDeadline } from './helpers/waitUntilDeadline.js';
import { SetupStepUpdater } from './helpers/SetupStepUpdater.js';
import { ContextMiddleware } from './middleware/ContextMiddleware.js';
import { HumanErrorMessageMiddleware } from './middleware/HumanErrorMessageMiddleware.js';
import { TenantScopeMiddleware } from './middleware/TenantScopeMiddleware.js';
import { AuditLogService } from './services/AuditLogService.js';
import { BalanceItemService } from './services/BalanceItemService.js';
import { BelcotaxConfig } from './services/belcotax/connection/BelcotaxConfig.js';
import { BootChecksService } from './services/BootChecksService.js';
import { DocumentService } from './services/DocumentService.js';
import { FileSignService } from './services/FileSignService.js';
import { UploadedFileService } from './services/UploadedFileService.js';
import { PlatformMembershipService } from './services/PlatformMembershipService.js';
import { UitpasService } from './services/uitpas/UitpasService.js';
import { UniqueMemberNumberService } from './services/UniqueMemberNumberService.js';
import { UniqueUserService } from './services/UniqueUserService.js';
import { QueryableModel, SQLLogger } from '@stamhoofd/node-sql';
import { WebshopCrowdfundingService } from './services/WebshopCrowdfundingService.js';

const logger = logs.getLogger('@stamhoofd/backend');

// Set version of saved structures
Column.setJSONVersion(Version);

// Set timezone to UTC
process.env.TZ = 'UTC';
Error.stackTraceLimit = 50;

if (STAMHOOFD.environment === 'development') {
    Error.stackTraceLimit = 100;
}

// Quick check
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

/**
 * How long a shutdown waits for the running crons, queue jobs and emails together. Aborting them is
 * a request: a job that never checks it, or that hangs on a network call, may not keep the restart
 * waiting. Everything left behind runs again after the restart.
 */
const MAXIMUM_SHUTDOWN_WAIT = 29 * 1000;

const seeds = async (options: { shutdown: () => Promise<void> }) => {
    if (await checkReadOnly()) {
        logger.emit({
            body: 'Skipped seeds while database is read-only',
            severityNumber: SeverityNumber.WARN,
            attributes: { reason: 'database-read-only' },
        });
        return;
    }

    try {
        // Internal
        await AuditLogService.disable(async () => {
            if (
                !(await Migration.runAll(import.meta.dirname + '/seeds', {
                    output: {
                        log() {},
                        error(_message, cause) {
                            logger.emit({
                                body: 'Seed migration failed',
                                severityNumber: SeverityNumber.ERROR,
                                attributes:
                                    cause === undefined
                                        ? undefined
                                        : { errorType: errorDiagnostics(cause).errorType },
                            });
                        },
                    },
                }))
            ) {
                if (STAMHOOFD.environment === 'test' || STAMHOOFD.environment === 'development') {
                    await options.shutdown();
                }
            } else {
                markAllSeedsFinished();
            }
        });
    } catch (e) {
        logger.emit({
            body: 'Failed to run seeds',
            severityNumber: SeverityNumber.ERROR,
            attributes: { errorType: errorDiagnostics(e).errorType },
        });
    }
};
const bootTime = process.hrtime();

export const boot = async (options: { killProcess: boolean; lifecycle?: ApplicationLifecycle }) => {
    const lifecycle = options.lifecycle ?? new ApplicationLifecycle('api');
    // Make sure we use the current environment for connecting to the database
    await Database.reload({});

    logger.emit({
        body: 'Loaded API configuration',
        severityNumber: SeverityNumber.INFO,
        attributes: { version: Version, port: STAMHOOFD.PORT ?? 9090 },
    });
    if (!process.env.STAM_DEV_SESSION || process.env.STAM_DEV_VERBOSE === '1') {
        logger.emit({
            body: 'Loaded Node runtime',
            severityNumber: SeverityNumber.DEBUG,
            attributes: { nodeVersion: process.version },
        });
    }

    AutoEncoder.skipDefaultValuesVersion = 10000; // todo

    await GlobalHelper.load();
    await UniqueUserService.check();
    await UniqueMemberNumberService.check();
    await BootChecksService.checkDatabaseCollation();

    // Init platform shared struct: otherwise permissions won't work with missing responsibilities
    logger.emit({ body: 'Loading platform', severityNumber: SeverityNumber.DEBUG });
    await Platform.loadCaches();

    const router = new Router();

    logger.emit({ body: 'Loading endpoints', severityNumber: SeverityNumber.DEBUG });

    // Note: we should load endpoints one by once to have a reliable order of url matching
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/global/*');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/admin/*');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/frontend');

    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/auth');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/organization/dashboard/*');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/organization/registration');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/organization/webshops');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/organization/shared');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/organization/shared/*');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/system');

    if (BelcotaxConfig.servesMockApi) {
        // Stand-in for the Belcotax API next to the local Keycloak realm, never in production
        await router.loadAllEndpoints(import.meta.dirname + '/endpoints/development/belcotax');
    }

    router.endpoints.push(new CORSPreflightEndpoint());

    const routerServer = new RouterServer(router);
    routerServer.verbose = false;

    registerHttpRequestLogs(routerServer, traceHttpRequest);

    routerServer.addResponseMiddleware(FileSignService);
    routerServer.addRequestMiddleware(FileSignService);

    // Before ContextMiddleware on purpose: it has to run inside the request context so $t uses the request language.
    routerServer.addRequestMiddleware(HumanErrorMessageMiddleware);

    // Contexts
    routerServer.addRequestMiddleware(ContextMiddleware);

    // After ContextMiddleware on purpose: the last registered wrapRun is the outermost, and the
    // tenant has to be in scope before the context that reads it.
    routerServer.addRequestMiddleware(TenantScopeMiddleware);

    // Add version headers and minimum version
    const versionMiddleware = new VersionMiddleware({
        latestVersions: {
            android: STAMHOOFD.LATEST_ANDROID_VERSION,
            ios: STAMHOOFD.LATEST_IOS_VERSION,
            web: Version,
        },
        minimumVersion: 331,
    });
    routerServer.addRequestMiddleware(versionMiddleware);
    routerServer.addResponseMiddleware(versionMiddleware);

    // Add CORS headers
    routerServer.addResponseMiddleware(CORSMiddleware);

    logger.emit({ body: 'Loading data loaders', severityNumber: SeverityNumber.DEBUG });

    // Register Excel loaders
    await import('./excel-loaders/index.js');

    // Register Email Recipient loaders
    await import('./email-recipient-loaders/members.js');
    await import('./email-recipient-loaders/registrations.js');
    await import('./email-recipient-loaders/orders.js');
    await import('./email-recipient-loaders/receivable-balances.js');
    await import('./excel-loaders/registrations.js');
    await import('./email-recipient-loaders/documents.js');
    await import('./email-recipient-loaders/discount-codes.js');
    await import('./email-recipient-loaders/payments.js');
    await import('./email-recipient-loaders/organizations.js');

    // Before the first request: every audit log stores the IP address of its request
    AuditLog.requestIpResolver = () => AuditLogService.getRequestIp();

    routerServer.listen(STAMHOOFD.PORT ?? 9090);
    observeHttpServer(routerServer.server, matchedEndpointName);

    const hrend = process.hrtime(bootTime);
    logger.emit({
        body: 'Opening API listener',
        severityNumber: SeverityNumber.INFO,
        attributes: { elapsedMs: Math.ceil(hrend[0] * 1000 + hrend[1] / 1000000) },
    });

    resumeEmails().catch((error) => {
        logger.emit({
            body: 'Failed to resume pending emails',
            severityNumber: SeverityNumber.ERROR,
            attributes: { errorType: errorDiagnostics(error).errorType },
        });
    });

    if (STAMHOOFD.environment !== 'development' && STAMHOOFD.environment !== 'test') {
        // Tune SQL slow-query logging based on CPU load: under heavy load timings are unreliable,
        // and when idle we can afford to log all slow queries.
        CpuService.addSampleListener((average5s) => {
            if (average5s > 80) {
                // Danger zone: don't log slow queries any longer because the timings won't be trustworthy.
                SQLLogger.slowQueryThresholdMs = null;
            } else if (average5s < 20) {
                // No load, safe to log all slow queries
                SQLLogger.slowQueryThresholdMs = 300;
            } else {
                SQLLogger.slowQueryThresholdMs = 500;
            }
        });
        CpuService.startMonitoring();
        MemoryService.startMonitoring();
    } else if (STAMHOOFD.environment === 'development' && process.env.LOG_SLOW_QUERIES) {
        SQLLogger.slowQueryThresholdMs = 75;
        SQLLogger.explainAllAndLogInefficient = true;
    }

    if (routerServer.server) {
        // Default timeout is a bit too short
        // RegisterMembersEndpoint refuses queued checkouts in time to answer before this timeout
        routerServer.server.timeout = 61000;
    }

    let shuttingDown = false;
    const shutdown = async () => {
        if (shuttingDown) {
            return;
        }
        const deadline = new Date(Date.now() + MAXIMUM_SHUTDOWN_WAIT);

        shuttingDown = true;
        QueryableModel.shutdownMigrations = true;
        logger.emit({ body: 'Shutting down API', severityNumber: SeverityNumber.INFO });
        // Disable keep alive
        routerServer.defaultHeaders = Object.assign(routerServer.defaultHeaders, {
            Connection: 'close',
        });
        if (routerServer.server) {
            routerServer.server.headersTimeout = 1000;
            routerServer.server.keepAliveTimeout = 1;
        }

        stopCrons();

        if (STAMHOOFD.environment === 'development') {
            setTimeout(() => {
                logger.emit({
                    eventName: 'application.shutdown.forced',
                    severityNumber: SeverityNumber.FATAL,
                    attributes: { timeoutMs: 5000 },
                });
                void lifecycle.close().finally(() => process.exit(1));
            }, 5000);
        }

        try {
            await routerServer.close();
            logger.emit({ body: 'HTTP server stopped', severityNumber: SeverityNumber.INFO });
        } catch (err) {
            logger.emit({
                body: 'Failed to stop HTTP server',
                severityNumber: SeverityNumber.ERROR,
                attributes: { errorType: errorDiagnostics(err).errorType },
            });
        }
        const shutdownError = new SimpleError({
            code: 'SHUTDOWN',
            message: 'Shutting down',
            statusCode: 503,
        });
        QueueHandler.abortAll(shutdownError);

        await Promise.allSettled([
            BalanceItemService.flushAll(),
            WebshopCrowdfundingService.flush(),
            waitUntilDeadline(waitForCrons(), { deadline, description: 'crons' }),
            waitUntilDeadline(QueueHandler.awaitAll(), { deadline, description: 'queues' }),
        ]);

        // Any last queues started in above jobs
        QueueHandler.abortAll(shutdownError);
        await waitUntilDeadline(QueueHandler.awaitAll(), { deadline, description: 'queues' });

        // Wait for emails
        await waitUntilDeadline(
            (async () => {
                while (Email.currentQueue.length > 0) {
                    logger.emit({
                        body: 'Waiting for queued email before shutdown',
                        severityNumber: SeverityNumber.DEBUG,
                        attributes: { queueLength: Email.currentQueue.length },
                    });
                    await sleep(500);
                }
            })(),
            { deadline, description: 'emails' },
        );

        try {
            await Database.end();
            logger.emit({
                body: 'Closed database connections',
                severityNumber: SeverityNumber.INFO,
            });
        } catch (err) {
            logger.emit({
                body: 'Failed to close database connections',
                severityNumber: SeverityNumber.ERROR,
                attributes: { errorType: errorDiagnostics(err).errorType },
            });
        }

        // Should not be needed, but added for security as sometimes a promise hangs somewhere
        await lifecycle.close();
        if (options.killProcess) {
            process.exit(0);
        }
    };

    if (options.killProcess) {
        const handleSignal = (signal: NodeJS.Signals) => {
            logger.emit({
                body: 'Received shutdown signal',
                severityNumber: SeverityNumber.INFO,
                attributes: { signal },
            });
            void shutdown().catch(async (error) => {
                logger.emit({
                    eventName: 'application.shutdown.failed',
                    severityNumber: SeverityNumber.FATAL,
                    attributes: { signal, errorType: errorDiagnostics(error).errorType },
                });
                await lifecycle.close().finally(() => process.exit(1));
            });
        };
        process.on('SIGTERM', handleSignal);
        process.on('SIGINT', handleSignal);
    }

    // Register crons
    await import('./crons.js');

    // Audit logs
    await import('./audit-logs/init.js');
    AuditLogService.listen();
    UploadedFileService.listen();

    PlatformMembershipService.listen();
    DocumentService.listen();
    SetupStepUpdater.listen();
    UitpasService.listen();

    startCrons();
    seeds({ shutdown }).catch((error) => {
        logger.emit({
            body: 'Failed to run seeds',
            severityNumber: SeverityNumber.ERROR,
            attributes: { errorType: errorDiagnostics(error).errorType },
        });
    });

    await lifecycle.ready(routerServer.server);
    return { shutdown };
};
import { logs, SeverityNumber } from '@opentelemetry/api';
