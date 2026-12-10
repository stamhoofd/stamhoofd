import { SeverityNumber } from '@opentelemetry/api';
import {
    runApplication,
    runApplicationCommand,
    initializeTelemetry,
    type Application,
} from '@stamhoofd/node-application';
import { collectorTraces, productionSampler } from './traces.js';
import { prometheusReader } from '@stamhoofd/node-application/prometheus';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto';
import { BatchLogRecordProcessor, type LogRecordProcessor } from '@opentelemetry/sdk-logs';

function collectorLogs(): LogRecordProcessor | undefined {
    if (!process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) return;
    const batch = new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({ timeoutMillis: 1500 }),
    });
    return {
        onEmit(record) {
            if ((record.severityNumber ?? 0) < SeverityNumber.WARN) return;
            batch.onEmit(record);
        },
        forceFlush: () => batch.forceFlush(),
        shutdown: () => batch.shutdown(),
    };
}

async function initializeExceptions(service: string) {
    if (process.env.STAM_ERRORS_ENABLED !== '1') return;
    if (
        !process.env.STAM_ERRORS_DSN?.trim() ||
        !process.env.STAM_ERRORS_BRAND?.trim() ||
        !process.env.STAM_ERRORS_RELEASE?.trim() ||
        !process.env.STAM_ERRORS_ENVIRONMENT?.trim()
    ) {
        process.stderr.write(
            'Application exception delivery requires non-empty STAM_ERRORS_DSN, STAM_ERRORS_BRAND, STAM_ERRORS_RELEASE and STAM_ERRORS_ENVIRONMENT.\n',
        );
        return;
    }
    try {
        const { configureBackendExceptions } = await import('./exception-delivery.js');
        return configureBackendExceptions(service);
    } catch {
        process.stderr.write('Application exception delivery could not be initialized.\n');
    }
}

function startProduction<T>(application: Application<T>) {
    return runApplication(application, (name) =>
        initializeTelemetry(name, {
            logs: collectorLogs,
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
    await runApplicationCommand((application) => {
        setService?.(application.name);
        return startProduction(application);
    });
}
