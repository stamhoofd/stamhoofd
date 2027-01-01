import type { SpanProcessor } from '@opentelemetry/sdk-trace';
import { createDevEmitter } from '@stamhoofd/node-dev-tools/events';
import { parseDevSpan } from '@stamhoofd/node-dev-tools/spans';

/** Captures finished spans only when launched for a managed backend session. */
export function localTraces(service: string): SpanProcessor | undefined {
    if (
        process.env.STAM_DEV_TRACE_VIEW !== '1' ||
        !process.env.STAM_DEV_SOCKET ||
        !process.env.STAM_DEV_SESSION ||
        process.env.STAM_DEV_APP !== service ||
        (service !== 'api' &&
            service !== 'renderer' &&
            service !== 'stats' &&
            service !== 'reservations')
    )
        return;

    const emitter = createDevEmitter(service);
    return {
        onStart() {},
        onEnd(span) {
            const { traceId, spanId } = span.spanContext();
            const fields = span.attributes;
            const frame = parseDevSpan({
                service,
                name: span.name,
                kind: span.kind,
                traceId,
                spanId,
                parentId: span.parentSpanContext?.spanId,
                remoteParent: span.parentSpanContext?.isRemote,
                startMs: span.startTime[0] * 1000 + span.startTime[1] / 1e6,
                durationMs: span.duration[0] * 1000 + span.duration[1] / 1e6,
                code: span.status.code,
                method: fields['http.request.method'],
                status: fields['http.response.status_code'],
                route: fields['http.route'],
                endpoint: fields['stamhoofd.endpoint.name'],
                operation: fields['db.operation.name'],
                tables: fields['stamhoofd.db.tables'],
                reason: fields['error.type'],
                retry: fields['retry.count'],
                worker: fields.worker,
            });
            if (frame) emitter.span(frame);
        },
        async forceFlush() {},
        async shutdown() {
            await emitter.close();
        },
    };
}
