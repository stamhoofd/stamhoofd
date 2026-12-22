import { SeverityNumber } from '@opentelemetry/api';
import {
    runApplication,
    runApplicationCommand,
    initializeTelemetry,
    traceMigrationRun,
} from '@stamhoofd/node-application';
import type { Application } from '@stamhoofd/node-application';
import { collectorTraces, productionSampler } from './traces.js';
import { localLogs } from './local-logs.js';
import { prometheusReader } from '@stamhoofd/node-application/prometheus';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import type { LogRecordProcessor, ReadableLogRecord } from '@opentelemetry/sdk-logs';

/**
 * Better Stack only shows the body in its log table. Describe what failed and why, and fall
 * back to the event name so that no row is empty.
 */
function logMessage({ body, eventName, attributes }: ReadableLogRecord) {
    const message = attributes['exception.message'];
    if (typeof message !== 'string') return body ?? eventName;
    const description = body ?? (eventName === 'exception.reported' ? undefined : eventName);
    if (description === undefined || description === message) return message;
    return typeof description === 'string' ? `${description}: ${message}` : description;
}

/**
 * Export records at INFO or higher. This is temporary: the threshold for records other
 * than migration lifecycle events goes back to WARN once request logging is settled.
 * Better Stack indexes the event name as `event.name` and uses severity text for the level.
 */
function collectorLogs(): LogRecordProcessor | undefined {
    if (!process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) return;
    const batch = new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({ timeoutMillis: 1500 }),
        // INFO adds several records per request. A full queue drops records silently,
        // warnings and errors included, so leave room for a traffic peak.
        maxQueueSize: 16384,
        maxExportBatchSize: 2048,
    });
    return {
        onEmit(record) {
            const severity = record.severityNumber;
            if (severity === undefined || severity < SeverityNumber.INFO) return;
            record.setBody(logMessage(record));
            // Better Stack doesn't expose the native OTLP event name in stored logs.
            if (record.eventName) {
                record.setAttribute('event.name', record.eventName);
                record.eventName = undefined;
            }
            // OTLP keeps text and number separate. Better Stack needs text for its level field.
            record.severityText ??=
                // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Maps an existing record's severity to OTLP severity text.
                severity >= SeverityNumber.FATAL
                    ? 'FATAL'
                    : // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Maps an existing record's severity to OTLP severity text.
                      severity >= SeverityNumber.ERROR
                      ? 'ERROR'
                      : severity >= SeverityNumber.WARN
                        ? 'WARN'
                        : 'INFO';
            batch.onEmit(record);
        },
        forceFlush: () => batch.forceFlush(),
        shutdown: () => batch.shutdown(),
    };
}

/**
 * Run a standalone migration command with its own telemetry and exception clients.
 * The local and remote processors consume the same records, including progress updates.
 * Initializes reporting before environment loading and keeps generated stack positions
 * for the release's private source maps. Startup seeds use the API's existing clients.
 *
 * @param service - Deployment service name used for traces, logs and exception grouping.
 * @param run - Load configuration and run migrations. Reject on failure instead of exiting.
 * @returns Never resolves. Exits with status 0 on success or 1 on failure after bounded delivery.
 */
export async function runMigrationCommand(
    service: string,
    run: () => Promise<void>,
): Promise<never> {
    if (await initializeExceptions(service)) process.setSourceMapsEnabled(false);
    const runtime = initializeTelemetry(service, {
        logs: [localLogs, collectorLogs],
        traces: collectorTraces,
    });
    let exitCode = 0;
    try {
        await traceMigrationRun('migration', run);
    } catch {
        exitCode = 1;
    } finally {
        await runtime.shutdown();
    }
    process.exit(exitCode);
}

async function initializeExceptions(service: string) {
    if (process.env.STAM_ERRORS_ENABLED !== '1') return;
    try {
        const { configureBackendExceptions } = await import('./exception-delivery.js');
        return configureBackendExceptions(service);
    } catch {
        process.stderr.write('Application exception delivery could not be initialized.\n');
    }
}

function startProduction<T>(application: Application<T>, commandWritesFatalDiagnostics = false) {
    return runApplication(application, (name) =>
        initializeTelemetry(name, {
            logs: [() => localLogs(commandWritesFatalDiagnostics), collectorLogs],
            metrics: prometheusReader,
            traces: collectorTraces,
            sampler: productionSampler(),
        }),
    );
}

export async function runProduction<T>(application: Application<T>): Promise<T> {
    await initializeExceptions(application.name);
    return startProduction(application);
}

/** Enable fatal reporting before importing the application; switch identity once it loads. */
export async function runProductionCommand(): Promise<void> {
    const setService = await initializeExceptions('backend-runner');
    // Uploaded release maps refer to generated JavaScript positions.
    if (setService) process.setSourceMapsEnabled(false);
    await runApplicationCommand((application) => {
        setService?.(application.name);
        return startProduction(application, true);
    });
}
