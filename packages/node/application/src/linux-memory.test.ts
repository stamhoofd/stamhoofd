import { readFile } from 'node:fs/promises';
import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { DataPointType, MeterProvider } from '@opentelemetry/sdk-metrics';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setApplicationMeter } from './metrics.js';
import { prometheusReader } from './prometheus.js';

vi.mock('node:fs/promises', () => ({ readFile: vi.fn() }));

const platform = process.platform;
const pss = 'stamhoofd.process.proportional.resident.memory.bytes';
const privateResident = 'stamhoofd.process.private.resident.memory.bytes';
const rollup = [
    '1000-2000 ---p 00000000 00:00 0    [rollup]',
    'Rss:              50 kB',
    'Pss:              30 kB',
    'Pss_Anon:         15 kB',
    'Private_Clean:     4 kB',
    'Private_Dirty:    16 kB',
    'Private_Hugetlb:  64 kB',
    'SwapPss:           8 kB',
].join('\n');
let provider: MeterProvider | undefined;

beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    vi.stubEnv('STAM_METRICS_PORT', '9464');
    vi.stubEnv('STAM_METRICS_LINUX_MEMORY', '1');
    vi.spyOn(PrometheusExporter.prototype, 'startServer').mockResolvedValue();
    vi.mocked(readFile).mockReset().mockResolvedValue(rollup);
});

afterEach(async () => {
    setApplicationMeter(undefined);
    await provider?.shutdown();
    provider = undefined;
    Object.defineProperty(process, 'platform', { value: platform });
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

function startCollecting() {
    const reader = prometheusReader();
    if (!reader) throw new Error('Expected a Prometheus reader');
    provider = new MeterProvider({ readers: [reader] });
    setApplicationMeter(provider.getMeter('@stamhoofd/node-application'));

    return async () => {
        const { resourceMetrics, errors } = await reader.collect();
        expect(errors).toEqual([]);
        const gauges = resourceMetrics.scopeMetrics
            .flatMap((scope) => scope.metrics)
            .filter((metric) => metric.dataPointType === DataPointType.GAUGE);
        return Object.fromEntries(gauges.map((gauge) => [gauge.descriptor.name, gauge]));
    };
}

it('exposes both byte gauges alongside process RSS, sharing one read across scrapes', async () => {
    let finishRead!: (data: string) => void;
    const read = new Promise<string>((resolve) => {
        finishRead = resolve;
    });
    vi.mocked(readFile).mockReturnValueOnce(read);
    const collect = startCollecting();
    const concurrent = Promise.all([collect(), collect()]);
    finishRead(rollup);

    for (const gauges of [...(await concurrent), await collect()]) {
        expect(gauges[pss]?.descriptor.unit).toBe('By');
        expect(gauges[pss]?.dataPoints[0]?.value).toBe(30 * 1024);
        expect(gauges[pss]?.dataPoints[0]?.attributes).toEqual({});
        expect(gauges[privateResident]?.descriptor.unit).toBe('By');
        expect(gauges[privateResident]?.dataPoints[0]?.value).toBe(20 * 1024);
        expect(gauges['stamhoofd.process.resident.memory.bytes']).toBeDefined();
    }
    expect(readFile).toHaveBeenCalledExactlyOnceWith('/proc/self/smaps_rollup', 'utf8');
});

it.each([
    ['Pss_Anon: 45 kB\nPrivate_Clean: 0 kB\nPrivate_Dirty:\t0 kB', undefined, 0],
    ['Pss: 0 kB\nPrivate_Clean: 17 kB', 0, undefined],
    ['Pss: -1 kB\nPrivate_Clean: 20 bytes\nPrivate_Dirty: 16 kB', undefined, undefined],
    [
        'Pss: 8796093022208 kB\nPrivate_Clean: 8796093022207 kB\nPrivate_Dirty: 1 kB',
        undefined,
        undefined,
    ],
] as const)(
    'uses only valid, complete fields from %j',
    async (contents, expectedPss, expectedPrivate) => {
        vi.mocked(readFile).mockResolvedValueOnce(contents);
        const gauges = await startCollecting()();
        expect(gauges[pss]?.dataPoints[0]?.value).toBe(expectedPss);
        expect(gauges[privateResident]?.dataPoints[0]?.value).toBe(expectedPrivate);
    },
);

it.each(['ENOENT', 'EACCES'])('omits stale data after %s and rate-limits retries', async (code) => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const collect = startCollecting();
    expect((await collect())[pss]).toBeDefined();
    vi.mocked(readFile).mockRejectedValueOnce(Object.assign(new Error(code), { code }));

    now.mockReturnValue(59_999);
    expect((await collect())[pss]).toBeDefined();
    expect(readFile).toHaveBeenCalledTimes(1);

    now.mockReturnValue(60_000);
    const gauges = await collect();
    expect(gauges[pss]).toBeUndefined();
    expect(gauges[privateResident]).toBeUndefined();
    expect((await collect())[pss]).toBeUndefined();
    expect(readFile).toHaveBeenCalledTimes(2);

    now.mockReturnValue(120_000);
    expect((await collect())[pss]).toBeDefined();
    expect(readFile).toHaveBeenCalledTimes(3);
});

it.each([
    ['linux', undefined],
    ['darwin', '1'],
] as const)('does not read procfs on %s with opt-in set to %s', async (target, optIn) => {
    Object.defineProperty(process, 'platform', { value: target });
    vi.stubEnv('STAM_METRICS_LINUX_MEMORY', optIn);
    const gauges = await startCollecting()();
    expect(gauges[pss]).toBeUndefined();
    expect(gauges[privateResident]).toBeUndefined();
    expect(readFile).not.toHaveBeenCalled();
});
