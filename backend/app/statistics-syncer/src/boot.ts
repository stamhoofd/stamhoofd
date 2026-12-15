import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { Column, Database } from '@stamhoofd/node-database';
import { ApplicationLifecycle } from '@stamhoofd/node-application';
import { startCrons, stopCrons, waitForCrons } from '@stamhoofd/crons';
import { Version } from '@stamhoofd/structures';
import { endStatisticsConnection } from './database.js';
import { statisticsLanguage } from './rows.js';

const logger = logs.getLogger('@stamhoofd/backend-statistics-syncer');

// Set version of saved structures
Column.setJSONVersion(Version);

// Set timezone to UTC
process.env.TZ = 'UTC';

// Quick check
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

/**
 * The sync reads models, whose structures reach for the global $t while they decode. Nothing it
 * writes is translated — rows.ts resolves every name it writes itself, never through a structure
 * getter that runs $t — so returning the key is enough to keep decoding from throwing, and this
 * service needs no locales of its own.
 */
function loadGlobalTranslateFunction() {
    (global as any).$t = (key: string) => key;
    (global as any).$getLanguage = () => statisticsLanguage;
    (global as any).$getCountry = () => 'BE';
}

export const boot = async (options: { killProcess: boolean; lifecycle?: ApplicationLifecycle }) => {
    const lifecycle = options.lifecycle ?? new ApplicationLifecycle('stats');
    if (!process.env.STAM_DEV_SESSION || process.env.STAM_DEV_VERBOSE === '1') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Started Statistics' });
    }

    loadGlobalTranslateFunction();
    const { refreshStatisticsCompletionMetrics, waitForStatisticsCompletionMetrics } =
        await import('./sync-completion-metrics.js');

    const shutdown = async () => {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Shutting down' });
        stopCrons();
        await waitForCrons();

        try {
            await waitForStatisticsCompletionMetrics();
            await endStatisticsConnection();
            await Database.end();
        } catch (error) {
            await reportException({
                error,
                boundary: 'backend.shutdown',
                logger,
                body: 'Failed to close the database connections',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }

        // Should not be needed, but added for security as sometimes a promise hangs somewhere
        await lifecycle.close();
        if (options.killProcess) {
            process.exit(0);
        }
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

    const { statisticsCronOptions } = await import('./crons.js');

    void refreshStatisticsCompletionMetrics();
    // This service runs no seeds of its own.
    startCrons(statisticsCronOptions);

    await lifecycle.ready();
    return { shutdown };
};
