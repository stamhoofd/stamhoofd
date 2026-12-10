import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { DataPointType, MeterProvider } from '@opentelemetry/sdk-metrics';
import { afterEach, expect, it, vi } from 'vitest';
import { runApplication } from './application.js';
import { setApplicationMeter } from './metrics.js';
import { initializeTelemetry } from './telemetry.js';

const stallMetric = 'stamhoofd.nodejs.event_loop.stall.duration.milliseconds';

afterEach(() => {
    setApplicationMeter(undefined);
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllEnvs();
});

it('records only late ticks at or above the stall threshold and recovers after a stall', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const reader = new PrometheusExporter({ preventServerStart: true });
    const provider = new MeterProvider({ readers: [reader] });
    const collectStalls = async () => {
        const { resourceMetrics, errors } = await reader.collect();
        expect(errors).toEqual([]);
        return resourceMetrics.scopeMetrics
            .flatMap((scope) => scope.metrics)
            .find((metric) => metric.descriptor.name === stallMetric);
    };
    const tickAt = (elapsedMs: number) => {
        now.mockReturnValue(elapsedMs);
        vi.advanceTimersByTime(100);
    };

    setApplicationMeter(provider.getMeter('@stamhoofd/node-application'));
    try {
        tickAt(100);
        tickAt(249); // 49 ms late, below the threshold.
        expect(await collectStalls()).toBeUndefined();

        tickAt(399); // 50 ms late.
        tickAt(799); // 300 ms late, even though several intervals elapsed.
        tickAt(899); // On time relative to the last tick.
        const stalls = await collectStalls();
        expect(stalls).toMatchObject({
            descriptor: { unit: 'ms' },
            dataPointType: DataPointType.HISTOGRAM,
            dataPoints: [{ value: { count: 2, sum: 350 } }],
        });
        expect(stalls?.dataPoints[0]?.attributes).toEqual({});
    } finally {
        setApplicationMeter(undefined);
        await provider.shutdown();
    }
});

it('starts one non-blocking sampler with metrics and clears it on application close', async () => {
    vi.stubEnv('OTEL_SDK_DISABLED', 'false');
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    setApplicationMeter(undefined);
    expect(setIntervalSpy).not.toHaveBeenCalled();

    const reader = new PrometheusExporter({ preventServerStart: true });
    await runApplication(
        {
            name: 'runtime-metrics-test',
            async start(lifecycle) {
                try {
                    expect(setIntervalSpy).toHaveBeenCalledExactlyOnceWith(
                        expect.any(Function),
                        100,
                    );
                    const interval = setIntervalSpy.mock.results[0];
                    if (interval?.type !== 'return') throw new Error('Expected a sampler timer');
                    expect(interval.value.hasRef()).toBe(false);
                } finally {
                    await lifecycle.close();
                }
            },
        },
        (service) => initializeTelemetry(service, { metrics: () => reader }),
    );
    expect(clearIntervalSpy).toHaveBeenCalledWith(setIntervalSpy.mock.results[0]?.value);
});
