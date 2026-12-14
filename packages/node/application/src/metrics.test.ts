import { createHistogram, monitorEventLoopDelay } from 'node:perf_hooks';
import { DataPointType, MeterProvider } from '@opentelemetry/sdk-metrics';
import type { MetricData } from '@opentelemetry/sdk-metrics';
import { afterEach, expect, it, vi } from 'vitest';
import { runApplication } from './application.js';
import { setApplicationMeter } from './metrics.js';
import { ApplicationPrometheusExporter } from './prometheus.js';
import { initializeTelemetry } from './telemetry.js';

vi.mock(import('node:perf_hooks'), async (original) => {
    const hooks = await original();
    return { ...hooks, monitorEventLoopDelay: vi.fn(hooks.monitorEventLoopDelay) };
});

afterEach(() => {
    setApplicationMeter(undefined);
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
});

it('reports excess delay for one scrape window and omits empty windows', async () => {
    // Feed a native histogram directly so the test doesn't depend on OS scheduling.
    const histogram = Object.assign(createHistogram(), {
        enable: () => true,
        disable: () => true,
    });
    vi.mocked(monitorEventLoopDelay).mockReturnValueOnce(histogram);
    const reader = new ApplicationPrometheusExporter({ preventServerStart: true });
    const provider = new MeterProvider({ readers: [reader] });
    const collect = async (): Promise<MetricData[]> => {
        const { resourceMetrics, errors } = await reader.collect();
        expect(errors).toEqual([]);
        return resourceMetrics.scopeMetrics
            .flatMap((scope) => scope.metrics)
            .filter((metric) =>
                metric.descriptor.name.startsWith('stamhoofd.nodejs.event_loop.delay.'),
            );
    };

    setApplicationMeter(provider.getMeter('@stamhoofd/node-application'));
    try {
        expect(await collect()).toEqual([]);
        for (let i = 0; i < 98; i++) histogram.record(10_000_000);
        histogram.record(35_000_000);
        histogram.record(110_000_000);
        const [metrics, concurrent] = await Promise.all([collect(), collect()]);
        expect(concurrent).toEqual(metrics);
        expect(metrics).toHaveLength(3);
        for (const [name, value] of Object.entries({ mean: 1.25, max: 100, p99: 25 })) {
            expect(metrics).toContainEqual(
                expect.objectContaining({
                    descriptor: expect.objectContaining({
                        name: `stamhoofd.nodejs.event_loop.delay.${name}`,
                        unit: 'ms',
                    }),
                    dataPointType: DataPointType.GAUGE,
                    dataPoints: [
                        expect.objectContaining({
                            attributes: {},
                            value: expect.closeTo(value, 1),
                        }),
                    ],
                }),
            );
        }
        expect(await collect()).toEqual([]);
        histogram.record(9_900_000);
        expect((await collect()).map((metric) => metric.dataPoints[0]?.value)).toEqual([0, 0, 0]);
    } finally {
        setApplicationMeter(undefined);
        await provider.shutdown();
    }
});

it('enables one native monitor with metrics and disables it on application close', async () => {
    vi.stubEnv('OTEL_SDK_DISABLED', 'false');
    const histogram = monitorEventLoopDelay({ resolution: 10 });
    vi.mocked(monitorEventLoopDelay).mockClear().mockReturnValueOnce(histogram);
    setApplicationMeter(undefined);
    expect(monitorEventLoopDelay).not.toHaveBeenCalled();
    const reader = new ApplicationPrometheusExporter({ preventServerStart: true });
    await runApplication(
        {
            name: 'runtime-metrics-test',
            async start(lifecycle) {
                try {
                    expect(monitorEventLoopDelay).toHaveBeenCalledExactlyOnceWith({
                        resolution: 10,
                    });
                    expect(histogram.enable()).toBe(false);
                } finally {
                    await lifecycle.close();
                }
            },
        },
        (service) => initializeTelemetry(service, { metrics: () => reader }),
    );
    expect(histogram.disable()).toBe(false);
});
