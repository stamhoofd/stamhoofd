import {
    context,
    createContextKey,
    ROOT_CONTEXT,
    SpanKind,
    SpanStatusCode,
    trace,
} from '@opentelemetry/api';
import type { Context, Span, SpanContext } from '@opentelemetry/api';
import type { Request, RequestMiddleware } from '@stamhoofd/node-endpoints';
import type { IncomingMessage } from 'node:http';
import { boundedHttpMethod } from './httpMethod.js';
import { onHttpResponseEnd } from './onHttpResponseEnd.js';

const tracer = trace.getTracer('@stamhoofd/backend-middleware');
const requestTraceKey = createContextKey('stamhoofd.http-request-trace');

/** Shares span state between request handling, parent verification, and response completion. */
type RequestTrace = {
    work?: { span: Span; active: Context };
    completed: boolean;
    endpointName?: string;
    /** The request's context without a span. Set once the request is dispatched. */
    scope?: Context;
    /** Starts the span at the original arrival time, optionally under a verified parent. */
    start(parent?: SpanContext): NonNullable<RequestTrace['work']>;
};
const traces = new WeakMap<IncomingMessage, RequestTrace>();

/**
 * Middleware that scopes each Node HTTP request to a server span. Public propagation
 * headers are ignored. The span starts at arrival and ends when the response finishes,
 * and is active from dispatch until the reply is written.
 * A trusted adapter can defer selected requests until it authenticates a parent.
 */
export function traceHttpRequests(options?: {
    defer?: (request: Request) => boolean;
}): RequestMiddleware {
    return {
        onHttpRequestStart(incoming, responseWriter) {
            const startTime = Date.now();
            const method = boundedHttpMethod(incoming.method);
            const state: RequestTrace = {
                completed: false,
                /** Stores the active context so deferred work and response logs use the same span. */
                start(parent) {
                    const span = tracer.startSpan(
                        'http.server.request',
                        {
                            kind: SpanKind.SERVER,
                            startTime,
                            attributes: {
                                'http.request.method': method,
                                'stamhoofd.endpoint.name': state.endpointName,
                            },
                        },
                        parent ? trace.setSpanContext(ROOT_CONTEXT, parent) : ROOT_CONTEXT,
                    );
                    return (state.work = {
                        span,
                        active: trace.setSpan(state.scope ?? ROOT_CONTEXT, span),
                    });
                },
            };
            traces.set(incoming, state);
            onHttpResponseEnd(responseWriter, ({ status, aborted }) => {
                const { span } = state.work ?? state.start();
                state.completed = true;
                if (status !== undefined) span.setAttribute('http.response.status_code', status);
                if (aborted || (status !== undefined && status >= 500)) {
                    span.setStatus({ code: SpanStatusCode.ERROR });
                }
                span.end();
            });
        },
        wrapRun(run, request) {
            const state = request.request && traces.get(request.request);
            if (!state) return run();
            // Keep the values of the surrounding context, but never an ambient span.
            state.scope = trace.deleteSpan(context.active()).setValue(requestTraceKey, state);
            return context.with(
                options?.defer?.(request) ? state.scope : state.start().active,
                run,
            );
        },
        handleRouteMatch(request, endpointName) {
            const state = request.request && traces.get(request.request);
            if (!state) return;
            state.endpointName = endpointName;
            state.work?.span.setAttribute('stamhoofd.endpoint.name', endpointName);
        },
    };
}

/**
 * Starts a deferred request span around application work, using only a parent
 * already authenticated by the caller. An undefined parent starts a root span.
 * Works without a Node request scope, for example when invoking an endpoint in a test.
 */
export function continueHttpRequest<T>(parent: SpanContext | undefined, handle: () => T): T {
    const state = context.active().getValue(requestTraceKey) as RequestTrace | undefined;
    if (!state || state.completed || state.work) return handle();
    // Keep the other values of the request's context, such as its log attributes.
    return context.with(trace.setSpan(context.active(), state.start(parent).span), handle);
}

/**
 * Resolves the server span for a response log, in the context captured during the request.
 * Called when the response ended: a deferred span that was never continued starts here.
 */
export function responseLogContext(captured: Context): Context {
    const state = captured.getValue(requestTraceKey) as RequestTrace | undefined;
    return state ? trace.setSpan(captured, (state.work ?? state.start()).span) : captured;
}
