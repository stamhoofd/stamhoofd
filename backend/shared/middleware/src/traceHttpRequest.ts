import {
    context,
    createContextKey,
    ROOT_CONTEXT,
    SpanKind,
    SpanStatusCode,
    trace,
} from '@opentelemetry/api';
import type { Context, Span, SpanContext } from '@opentelemetry/api';
import { Request } from '@stamhoofd/node-endpoints';
import type { RouterServer } from '@stamhoofd/node-endpoints';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { boundedHttpMethod } from './httpMethod.js';
import { onHttpResponseEnd } from './onHttpResponseEnd.js';

const tracer = trace.getTracer('@stamhoofd/backend-middleware');
const requestTraceKey = createContextKey('stamhoofd.http-request-trace');

/** Shares span state between request handling, parent verification, and response completion. */
type RequestTrace = {
    work?: { span: Span; active: Context };
    completed: boolean;
    /** Starts the span at the original arrival time, optionally under a verified parent. */
    start(parent?: SpanContext): NonNullable<RequestTrace['work']>;
};

/**
 * Scopes a Node HTTP request to a server span. Public propagation headers are ignored.
 * A trusted adapter can defer selected requests until it authenticates a parent.
 * The selector receives the same parsed, version-normalized path as the router.
 */
export function traceHttpRequest(
    req: IncomingMessage,
    res: ServerResponse,
    handle: Parameters<NonNullable<RouterServer['wrapHttpRequest']>>[2],
    options?: { defer?: (request: Request) => boolean },
): Promise<void> {
    const startTime = Date.now();
    const method = boundedHttpMethod(req.method);
    let defer = false;
    if (options?.defer) {
        let request: Request | undefined;
        try {
            request = Request.fromHttp(req);
        } catch {
            // The router handles the malformed request and writes its response.
        }
        defer = request !== undefined && options.defer(request);
    }

    let endpointName: string | undefined;
    const state: RequestTrace = {
        completed: false,
        /** Stores the active context so deferred work and response logs use the same span. */
        start(parent) {
            const parentContext = parent
                ? trace.setSpanContext(ROOT_CONTEXT, parent)
                : ROOT_CONTEXT;
            const span = tracer.startSpan(
                'http.server.request',
                {
                    kind: SpanKind.SERVER,
                    startTime,
                    attributes: {
                        'http.request.method': method,
                        'stamhoofd.endpoint.name': endpointName,
                    },
                },
                parentContext,
            );
            return (state.work = { span, active: trace.setSpan(scope, span) });
        },
    };
    const scope = ROOT_CONTEXT.setValue(requestTraceKey, state);
    onHttpResponseEnd(res, ({ status, aborted }) => {
        const { span } = state.work ?? state.start();
        state.completed = true;
        if (status !== undefined) span.setAttribute('http.response.status_code', status);
        if (aborted || (status !== undefined && status >= 500)) {
            span.setStatus({ code: SpanStatusCode.ERROR });
        }
        span.end();
    });
    return context.with(defer ? scope : state.start().active, () =>
        handle((name) => {
            endpointName = name;
            state.work?.span.setAttribute('stamhoofd.endpoint.name', name);
        }),
    );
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

/** Resolves the server span in a captured context, including spans started after authentication. */
export function responseLogContext(captured: Context): Context {
    const state = captured.getValue(requestTraceKey) as RequestTrace | undefined;
    return state?.work ? trace.setSpan(captured, state.work.span) : captured;
}
