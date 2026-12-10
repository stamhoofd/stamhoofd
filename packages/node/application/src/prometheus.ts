import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { linuxMemoryProducer } from './linux-memory.js';

/** Each service instance listens on its deployment-assigned loopback port. */
export function prometheusReader() {
    const configured = process.env.STAM_METRICS_PORT;
    if (!configured) return;
    const port = Number(configured);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        process.stderr.write('Invalid STAM_METRICS_PORT; application metrics are disabled.\n');
        return;
    }
    // The SDK's cumulative observable gauges retain the last value when a
    // callback skips an observation. A producer can omit unavailable samples.
    const linuxMemory = linuxMemoryProducer();
    return new PrometheusExporter(
        {
            host: '127.0.0.1',
            port,
            withoutTargetInfo: true,
            withoutScopeInfo: true,
            withResourceConstantLabels: /^service\.name$/,
            metricProducers: linuxMemory ? [linuxMemory] : undefined,
        },
        (error) => {
            if (error) process.stderr.write('Application metrics listener could not be started.\n');
        },
    );
}
