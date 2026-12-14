import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { AggregationTemporality, InstrumentType } from '@opentelemetry/sdk-metrics';
import type { CollectionResult, MetricCollectOptions } from '@opentelemetry/sdk-metrics';

/**
 * Serves application metrics when Prometheus requests `/metrics` (a scrape).
 * On each scrape, OpenTelemetry asks observable gauge callbacks for current values.
 *
 * For example, a queue callback can report `0` when it knows the queue is empty.
 * If its last database snapshot is too old to trust, it should skip the observation.
 * The gauge will then be absent from the scrape, so monitoring can distinguish an
 * unknown queue size from an empty queue.
 */
export class ApplicationPrometheusExporter extends PrometheusExporter {
    private pending?: Promise<CollectionResult>;

    /**
     * Overlapping scrapes share one collection because separate SDK collections can
     * consume each other's gauge observations. The next scrape after it finishes
     * starts a fresh collection.
     */
    override collect(options?: MetricCollectOptions) {
        this.pending ??= super.collect(options).finally(() => {
            this.pending = undefined;
        });
        return this.pending;
    }

    /**
     * The SDK's cumulative mode repeats the last value when a callback skips an
     * observation. `DELTA` limits observable gauges to the current collection.
     * Gauge values are still absolute: a queue growing from 12 to 50 reports 50,
     * not 38. Counters and histograms keep their cumulative totals across scrapes.
     */
    override selectAggregationTemporality(type: InstrumentType) {
        return type === InstrumentType.OBSERVABLE_GAUGE
            ? AggregationTemporality.DELTA
            : super.selectAggregationTemporality(type);
    }
}

/** Each service instance listens on its deployment-assigned loopback port. */
export function prometheusReader() {
    const configured = process.env.STAM_METRICS_PORT;
    if (!configured) return;
    const port = Number(configured);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        process.stderr.write('Invalid STAM_METRICS_PORT; application metrics are disabled.\n');
        return;
    }
    return new ApplicationPrometheusExporter(
        {
            host: '127.0.0.1',
            port,
            withoutTargetInfo: true,
            withoutScopeInfo: true,
            withResourceConstantLabels: /^service\.name$/,
        },
        (error) => {
            if (error) process.stderr.write('Application metrics listener could not be started.\n');
        },
    );
}
