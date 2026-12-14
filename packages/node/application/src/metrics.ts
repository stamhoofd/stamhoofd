import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { IntervalHistogram } from 'node:perf_hooks';
import { getHeapStatistics } from 'node:v8';
import type { Meter } from '@opentelemetry/api';

let current: Meter | undefined;
const producers = new Set<(meter: Meter | undefined) => void>();

/** Register a process-lifetime producer, whether imported before or after SDK startup. */
export function onApplicationMeter(producer: (meter: Meter | undefined) => void): void {
    producers.add(producer);
    producer(current);
}

/** Notify all producers when metrics start, switch meters or stop (`undefined`). */
export function setApplicationMeter(meter: Meter | undefined): void {
    current = meter;
    for (const producer of producers) producer(meter);
}

export const durationOptions = {
    unit: 'ms',
    advice: { explicitBucketBoundaries: [1, 5, 10, 25, 50, 100, 250, 500, 1000, 5000, 30000] },
};

onApplicationMeter((meter) => {
    if (!meter) return;
    const cpu = meter.createObservableCounter('stamhoofd.process.cpu.seconds');
    cpu.addCallback((result) => {
        const { user, system } = process.cpuUsage();
        result.observe((user + system) / 1_000_000);
    });
    const rss = meter.createObservableGauge('stamhoofd.process.resident.memory.bytes');
    const heapUsed = meter.createObservableGauge('stamhoofd.nodejs.heap.used.bytes');
    const heapTotal = meter.createObservableGauge('stamhoofd.nodejs.heap.total.bytes');
    const heapLimit = meter.createObservableGauge('stamhoofd.nodejs.heap.limit.bytes');
    const external = meter.createObservableGauge('stamhoofd.nodejs.external.memory.bytes');
    meter.addBatchObservableCallback(
        (result) => {
            const usage = process.memoryUsage();
            result.observe(rss, usage.rss);
            result.observe(heapUsed, usage.heapUsed);
            result.observe(heapTotal, usage.heapTotal);
            result.observe(heapLimit, getHeapStatistics().heap_size_limit);
            result.observe(external, usage.external);
        },
        [rss, heapUsed, heapTotal, heapLimit, external],
    );
});

const resolutionMs = 10;
let eventLoopMonitor: IntervalHistogram | undefined;

/** Node reports elapsed nanoseconds between ticks, including the requested interval. */
function excessDelayMs(nanoseconds: number): number {
    return Math.max(0, nanoseconds / 1_000_000 - resolutionMs);
}

/**
 * Called when the application meter changes, not on each Prometheus scrape.
 * Stop the previous monitor on shutdown or before starting one for a replacement
 * meter, so only one native sampler runs in this process.
 *
 * Each scrape reads all three statistics from the same sampling window.
 * Resetting the histogram clears the samples but keeps the monitor running.
 * An empty window has no measurements, not zero delay.
 */
function configureEventLoopMonitoring(meter: Meter | undefined): void {
    eventLoopMonitor?.disable();
    if (!meter) {
        eventLoopMonitor = undefined;
        return;
    }

    const histogram = monitorEventLoopDelay({ resolution: resolutionMs });
    eventLoopMonitor = histogram;
    histogram.enable();

    const prefix = 'stamhoofd.nodejs.event_loop.delay';
    const mean = meter.createObservableGauge(`${prefix}.mean`, { unit: 'ms' });
    const max = meter.createObservableGauge(`${prefix}.max`, { unit: 'ms' });
    const p99 = meter.createObservableGauge(`${prefix}.p99`, { unit: 'ms' });
    meter.addBatchObservableCallback(
        (result) => {
            if (histogram !== eventLoopMonitor || !histogram.count) return;
            result.observe(mean, excessDelayMs(histogram.mean));
            result.observe(max, excessDelayMs(histogram.max));
            result.observe(p99, excessDelayMs(histogram.percentile(99)));
            histogram.reset();
        },
        [mean, max, p99],
    );
}

onApplicationMeter(configureEventLoopMonitoring);
