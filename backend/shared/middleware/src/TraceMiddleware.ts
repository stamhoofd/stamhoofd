import { context, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import { boundedMethod } from '@stamhoofd/node-application/http-method';
import { matchedEndpointName } from '@stamhoofd/node-endpoints';
import type { RequestMiddleware } from '@stamhoofd/node-endpoints';
import type { IncomingMessage } from 'node:http';
import { unmatchedPath } from './unmatchedPath.js';

const tracer = trace.getTracer('@stamhoofd/backend-middleware');
const spans = new WeakMap<IncomingMessage, Span>();

/** Names a request after its method and endpoint class, such as `POST CreateTokenEndpoint`. */
function spanName(method: string | undefined, endpointName?: string): string {
    const known = boundedMethod(method);
    return [known === '_OTHER' ? 'HTTP' : known, endpointName].filter(Boolean).join(' ');
}

/**
 * Gives each Node HTTP request its own server span. Incoming trace headers are ignored,
 * so every request starts a new trace. The span starts at arrival and ends when the
 * response finishes, and is active from dispatch until the reply is written.
 */
export const TraceMiddleware: RequestMiddleware = {
    onHttpRequestStart(incoming) {
        const span = tracer.startSpan(
            spanName(incoming.method),
            {
                kind: SpanKind.SERVER,
                attributes: { 'http.request.method': boundedMethod(incoming.method) },
            },
            ROOT_CONTEXT,
        );
        spans.set(incoming, span);
    },
    onHttpResponseEnd(incoming, responseWriter, { status, aborted }) {
        const span = spans.get(incoming);
        if (!span) return;
        const endpointName = matchedEndpointName(responseWriter);
        if (endpointName) {
            span.setAttribute('stamhoofd.endpoint.name', endpointName);
            span.updateName(spanName(incoming.method, endpointName));
        } else if (incoming.method !== 'OPTIONS') {
            // Not in the name: unknown paths, often from bots, would give endless span names.
            span.setAttribute('url.path', unmatchedPath(incoming));
        }
        if (status !== undefined) span.setAttribute('http.response.status_code', status);
        if (aborted || (status !== undefined && status >= 500)) {
            span.setStatus({ code: SpanStatusCode.ERROR });
        }
        span.end();
    },
    wrapRun(run, request) {
        const span = request.request && spans.get(request.request);
        return span ? context.with(trace.setSpan(context.active(), span), run) : run();
    },
};
