/**
 * Samples Linux proportional and private resident bytes from `/proc/self/smaps_rollup`.
 * Both exclude swap and explicit hugetlb pages. Page-table walks can be expensive, so
 * `STAM_METRICS_LINUX_MEMORY=1` opts in. Concurrent scrapes share the read, and its result
 * is reused for 60 seconds. Missing or unreadable fields produce no sample.
 *
 * @packageDocumentation
 */
import { readFile } from 'node:fs/promises';
import { ValueType, type HrTime } from '@opentelemetry/api';
import { millisToHrTime } from '@opentelemetry/core';
import { emptyResource } from '@opentelemetry/resources';
import {
    AggregationTemporality,
    DataPointType,
    type GaugeMetricData,
    type MetricProducer,
} from '@opentelemetry/sdk-metrics';

const sampleIntervalMs = 60_000;

async function sampleMemory(): Promise<GaugeMetricData[]> {
    let rollup: string;
    try {
        rollup = await readFile('/proc/self/smaps_rollup', 'utf8');
    } catch {
        return [];
    }

    const fields = new Map<string, number>();
    for (const [, field, kib] of rollup.matchAll(
        /^(Pss|Private_Clean|Private_Dirty):[ \t]+(\d+)[ \t]+kB[ \t]*$/gm,
    )) {
        const bytes = Number(kib) * 1024;
        if (Number.isSafeInteger(bytes)) fields.set(field, bytes);
    }

    const sampledAt = millisToHrTime(Date.now());
    const metrics: GaugeMetricData[] = [];
    const pss = fields.get('Pss');
    const privateClean = fields.get('Private_Clean');
    const privateDirty = fields.get('Private_Dirty');
    if (pss !== undefined) {
        metrics.push(
            gauge(
                'stamhoofd.process.proportional.resident.memory.bytes',
                'Linux PSS: private resident memory plus a proportional share of shared resident memory, excluding hugetlb pages.',
                pss,
                sampledAt,
            ),
        );
    }
    if (privateClean !== undefined && privateDirty !== undefined) {
        const privateResident = privateClean + privateDirty;
        if (Number.isSafeInteger(privateResident)) {
            metrics.push(
                gauge(
                    'stamhoofd.process.private.resident.memory.bytes',
                    'Linux private resident memory (Private_Clean + Private_Dirty), excluding hugetlb pages.',
                    privateResident,
                    sampledAt,
                ),
            );
        }
    }
    return metrics;
}

function gauge(
    name: string,
    description: string,
    value: number,
    sampledAt: HrTime,
): GaugeMetricData {
    return {
        descriptor: { name, description, unit: 'By', valueType: ValueType.INT },
        aggregationTemporality: AggregationTemporality.CUMULATIVE,
        dataPointType: DataPointType.GAUGE,
        dataPoints: [{ attributes: {}, startTime: sampledAt, endTime: sampledAt, value }],
    };
}

export function linuxMemoryProducer(): MetricProducer | undefined {
    if (process.platform !== 'linux' || process.env.STAM_METRICS_LINUX_MEMORY !== '1') return;

    let cached: GaugeMetricData[] = [];
    let nextSampleAt = 0;
    let pending: Promise<void> | undefined;
    return {
        async collect() {
            if (performance.now() >= nextSampleAt) {
                pending ??= sampleMemory().then((metrics) => {
                    cached = metrics;
                    nextSampleAt = performance.now() + sampleIntervalMs;
                    pending = undefined;
                });
                await pending;
            }
            return {
                resourceMetrics: {
                    // MetricReader uses the application's resource for all producers.
                    resource: emptyResource(),
                    scopeMetrics: cached.length
                        ? [{ scope: { name: '@stamhoofd/node-application' }, metrics: cached }]
                        : [],
                },
                errors: [],
            };
        },
    };
}
