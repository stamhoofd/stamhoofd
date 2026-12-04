import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';

export function collectorTraces() {
    if (!process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT && !process.env.OTEL_EXPORTER_OTLP_ENDPOINT)
        return;
    return new BatchSpanProcessor({
        exporter: new OTLPTraceExporter({ timeoutMillis: 1500 }),
    });
}
