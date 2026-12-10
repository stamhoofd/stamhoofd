import { prometheusReader } from '@stamhoofd/node-application/prometheus';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import { initializeTelemetry as initialize } from '@stamhoofd/node-application';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto';
import { sanitizedLogExporter, sanitizedTraceExporter } from './exporters.js';

/** Existing lifecycle log output for services that have not adopted a launcher. */
export function initializeTelemetry(service: string, { ownsMetrics = true } = {}) {
    return initialize(service, {
        metrics: ownsMetrics ? prometheusReader : undefined,
        traces: () => {
            if (
                !process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT &&
                !process.env.OTEL_EXPORTER_OTLP_ENDPOINT
            )
                return;
            return new BatchSpanProcessor({
                exporter: sanitizedTraceExporter(new OTLPTraceExporter({ timeoutMillis: 1500 })),
            });
        },
        logs: [
            () => {
                if (
                    !process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT &&
                    !process.env.OTEL_EXPORTER_OTLP_ENDPOINT
                )
                    return;
                return new BatchLogRecordProcessor({
                    exporter: sanitizedLogExporter(new OTLPLogExporter({ timeoutMillis: 1500 })),
                });
            },
        ],
    });
}
