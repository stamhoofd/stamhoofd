import { trace } from '@opentelemetry/api';
import { DataPointType, MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { setApplicationMeter } from '@stamhoofd/node-application/metrics';

class TestMetricReader extends MetricReader {
    protected async onShutdown() {}
    protected async onForceFlush() {}
}

/** Collects real application counters without a network exporter or recording spans. */
export async function withCheckoutMetrics(
    test: (collect: () => Promise<string[]>) => Promise<void>,
) {
    const reader = new TestMetricReader();
    const provider = new MeterProvider({ readers: [reader] });
    setApplicationMeter(provider.getMeter('@stamhoofd/node-application'));
    try {
        const span = trace.getTracer('test').startSpan('checkout');
        expect(span.isRecording()).toBe(false);
        span.end();

        await test(async () => {
            const { errors, resourceMetrics } = await reader.collect();
            expect(errors).toEqual([]);
            return resourceMetrics.scopeMetrics
                .flatMap(({ metrics }) => metrics)
                .filter((metric) => metric.descriptor.name.startsWith('stamhoofd.checkout.'))
                .flatMap((metric) => {
                    if (metric.dataPointType !== DataPointType.SUM) {
                        throw new Error(`Expected a counter for ${metric.descriptor.name}`);
                    }
                    return metric.dataPoints.map(({ attributes, value }) => {
                        const labels = Object.entries(attributes)
                            .sort()
                            .map(([key, label]) => `${key}=${String(label)}`)
                            .join(',');
                        return `${metric.descriptor.name}{${labels}} ${value}`;
                    });
                })
                .sort();
        });
    } finally {
        setApplicationMeter(undefined);
        await provider.shutdown();
    }
}
