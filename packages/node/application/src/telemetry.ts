import { context, logs, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
    CompositePropagator,
    W3CBaggagePropagator,
    W3CTraceContextPropagator,
    getBooleanFromEnv,
} from '@opentelemetry/core';
import { TracerProvider } from '@opentelemetry/sdk-trace';
import type { Sampler, SpanProcessor } from '@opentelemetry/sdk-trace';
import { LoggerProvider } from '@opentelemetry/sdk-logs';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { randomUUID } from 'node:crypto';
import { MeterProvider } from '@opentelemetry/sdk-metrics';
import type { IMetricReader } from '@opentelemetry/sdk-metrics';
import { setApplicationMeter } from './metrics.js';
import { requestAttributesProcessor } from './request-attributes.js';

let runtime: { shutdown(): Promise<void> } | undefined;

/**
 * Initializes one process-owned SDK before application instrumentation runs.
 * Export is opt-in through OTLP endpoint variables. Uses HTTP/protobuf, with no
 * automatic request, console, host, or process instrumentation. Credentials are
 * read by the exporters at runtime. Shutdown is idempotent and bounded to 2s.
 */
export function initializeTelemetry(
    service: string,
    processors: {
        logs?: ReadonlyArray<() => LogRecordProcessor | undefined>;
        traces?: () => SpanProcessor | undefined;
        sampler?: Sampler;
        metrics?: () => IMetricReader | undefined;
    } = {},
): { shutdown(): Promise<void> } {
    if (runtime) return runtime;
    const providers: (TracerProvider | LoggerProvider | MeterProvider)[] = [];
    let shutdown: Promise<void> | undefined;
    const resource: Record<string, string> = {
        'service.name': process.env.OTEL_SERVICE_NAME || service,
        'service.instance.id': randomUUID(),
    };
    for (const field of (process.env.OTEL_RESOURCE_ATTRIBUTES ?? '').split(',')) {
        const separator = field.indexOf('=');
        const key = field.slice(0, separator).trim();
        if (['service.version', 'deployment.environment.name'].includes(key))
            resource[key] = field.slice(separator + 1).trim();
    }
    try {
        if (!getBooleanFromEnv('OTEL_SDK_DISABLED')) {
            const sdkResource = resourceFromAttributes(resource);
            const logProcessors: LogRecordProcessor[] = [];
            for (const createProcessor of processors.logs ?? []) {
                try {
                    const processor = createProcessor();
                    if (processor) logProcessors.push(processor);
                } catch {
                    process.stderr.write('Application log processor could not be initialized.\n');
                }
            }
            if (logProcessors.length) {
                const provider = new LoggerProvider({
                    resource: sdkResource,
                    processors: [requestAttributesProcessor, ...logProcessors],
                });
                providers.push(provider);
                logs.setGlobalLoggerProvider(provider);
            }
            const reader = processors.metrics?.();
            if (reader) {
                const provider = new MeterProvider({ resource: sdkResource, readers: [reader] });
                providers.push(provider);
                setApplicationMeter(provider.getMeter('@stamhoofd/node-application'));
            }
            context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
            propagation.setGlobalPropagator(
                new CompositePropagator({
                    propagators: [new W3CTraceContextPropagator(), new W3CBaggagePropagator()],
                }),
            );
            const spanProcessor = processors.traces?.();
            if (spanProcessor) {
                const provider = new TracerProvider({
                    resource: sdkResource,
                    sampler: processors.sampler,
                    spanProcessors: [spanProcessor],
                });
                providers.push(provider);
                trace.setGlobalTracerProvider(provider);
            }
        }
    } catch {
        process.stderr.write('Application telemetry could not be initialized.\n');
    }
    runtime = {
        shutdown() {
            return (shutdown ??= (async () => {
                let timer: NodeJS.Timeout | undefined;
                setApplicationMeter(undefined);
                try {
                    await Promise.race([
                        Promise.all(providers.map((provider) => provider.shutdown())),
                        new Promise<void>((resolve) => {
                            timer = setTimeout(resolve, 2000);
                        }),
                    ]);
                } catch {
                    process.stderr.write('Application telemetry could not be flushed.\n');
                } finally {
                    if (timer) clearTimeout(timer);
                }
            })());
        },
    };
    return runtime;
}

/** Flushes the current process runtime, if initialization has started. */
export async function shutdownTelemetry() {
    await runtime?.shutdown();
}
