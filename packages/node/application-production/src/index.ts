import { SeverityNumber } from '@opentelemetry/api';
import {
    runApplication,
    runApplicationCommand,
    initializeTelemetry,
} from '@stamhoofd/node-application';
import type { Application } from '@stamhoofd/node-application';
import { collectorTraces, productionSampler } from './traces.js';
import { localLogs } from './local-logs.js';
import { prometheusReader } from '@stamhoofd/node-application/prometheus';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';

function collectorLogs(): LogRecordProcessor | undefined {
    if (!process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) return;
    const batch = new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({ timeoutMillis: 1500 }),
    });
    return {
        onEmit(record) {
            const severity = record.severityNumber;
            if (severity === undefined || severity < SeverityNumber.WARN) return;
            // Better Stack doesn't expose the native OTLP event name in stored logs.
            if (record.eventName) {
                record.setAttribute('event.name', record.eventName);
                record.eventName = undefined;
            }
            // OTLP keeps text and number separate. Better Stack needs text for its level field.
            record.severityText ??=
                severity >= SeverityNumber.FATAL
                    ? 'FATAL'
                    : severity >= SeverityNumber.ERROR
                      ? 'ERROR'
                      : 'WARN';
            batch.onEmit(record);
        },
        forceFlush: () => batch.forceFlush(),
        shutdown: () => batch.shutdown(),
    };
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
