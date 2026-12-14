import { MeterProvider } from '@opentelemetry/sdk-metrics';
import type { MetricData } from '@opentelemetry/sdk-metrics';
import { setApplicationMeter } from '@stamhoofd/node-application/metrics';
import { ApplicationPrometheusExporter } from '@stamhoofd/node-application/prometheus';

/**
 * Runs a test with a fresh application meter and the production Prometheus exporter
 * without opening a network listener. Call `await collect()` to get the measurements
 * for one scrape, for example before and after a cached queue size expires.
 *
 * The meter is process-wide, so tests using this helper must run sequentially
 * within the same process.
 */
export async function withApplicationMetrics<T>(
    test: (collect: () => Promise<MetricData[]>) => Promise<T>,
) {
    const reader = new ApplicationPrometheusExporter({ preventServerStart: true });
    const provider = new MeterProvider({ readers: [reader] });
    setApplicationMeter(provider.getMeter('@stamhoofd/node-application'));
    try {
        return await test(async () => {
            const { errors, resourceMetrics } = await reader.collect();
            expect(errors).toEqual([]);
            return resourceMetrics.scopeMetrics.flatMap(({ metrics }) => metrics);
        });
    } finally {
        setApplicationMeter(undefined);
        await provider.shutdown();
    }
}
