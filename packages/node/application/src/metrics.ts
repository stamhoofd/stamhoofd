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
