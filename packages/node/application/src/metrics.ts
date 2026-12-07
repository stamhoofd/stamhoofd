import { getHeapStatistics } from 'node:v8';
import type { Meter } from '@opentelemetry/api';

let current: Meter | undefined;
const producers = new Set<(meter: Meter | undefined) => void>();

/** Register a process-lifetime producer, whether imported before or after SDK startup. */
export function onApplicationMeter(producer: (meter: Meter | undefined) => void) {
    producers.add(producer);
    producer(current);
}

export function setApplicationMeter(meter: Meter | undefined) {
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
