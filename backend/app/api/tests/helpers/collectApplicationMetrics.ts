import { MeterProvider, MetricReader, type MetricData } from '@opentelemetry/sdk-metrics';
import { setApplicationMeter } from '@stamhoofd/node-application/metrics';

class TestMetricReader extends MetricReader {
    protected async onShutdown() {}
    protected async onForceFlush() {}
}

/** Collects real application metrics without a network exporter or recording spans. */
export async function withApplicationMetrics<T>(
    test: (collect: () => Promise<MetricData[]>) => Promise<T>,
) {
    const reader = new TestMetricReader();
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
