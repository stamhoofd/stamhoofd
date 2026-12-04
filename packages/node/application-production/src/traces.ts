import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import {
    AlwaysOffSampler,
    AlwaysOnSampler,
    BatchSpanProcessor,
    ParentBasedSampler,
    TraceIdRatioBasedSampler,
} from '@opentelemetry/sdk-trace';

/** Applies the production root rate while preserving local and remote parent decisions. */
export function productionSampler(): ParentBasedSampler {
    switch (process.env.OTEL_TRACES_SAMPLER) {
        case 'parentbased_always_on':
            return new ParentBasedSampler({ root: new AlwaysOnSampler() });
        case 'parentbased_always_off':
            return new ParentBasedSampler({ root: new AlwaysOffSampler() });
    }

    const defaultRatio = 0.1;
    const configuredRatio = process.env.OTEL_TRACES_SAMPLER_ARG?.trim();
    const ratio = configuredRatio ? Number(configuredRatio) : defaultRatio;
    return new ParentBasedSampler({
        root: new TraceIdRatioBasedSampler(ratio >= 0 && ratio <= 1 ? ratio : defaultRatio),
    });
}

export function collectorTraces() {
    if (!process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT && !process.env.OTEL_EXPORTER_OTLP_ENDPOINT)
        return;
    return new BatchSpanProcessor({
        exporter: new OTLPTraceExporter({ timeoutMillis: 1500 }),
    });
}
