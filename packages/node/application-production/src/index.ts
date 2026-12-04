import { SeverityNumber } from '@opentelemetry/api';
import { runApplication, initializeTelemetry, type Application } from '@stamhoofd/node-application';
import { collectorTraces } from './traces.js';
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

export function runProduction<T>(application: Application<T>) {
    return runApplication(application, (name) =>
        initializeTelemetry(name, { logs: collectorLogs, traces: collectorTraces }),
    );
}
