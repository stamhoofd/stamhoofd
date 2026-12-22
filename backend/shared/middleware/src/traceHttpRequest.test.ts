import { context, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import type { SpanContext } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
    InMemorySpanExporter,
    SimpleSpanProcessor,
    TracerProvider,
} from '@opentelemetry/sdk-trace';
import { Endpoint, Response, Router, RouterServer } from '@stamhoofd/node-endpoints';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { EventEmitter, once } from 'node:events';
import { createServer, get } from 'node:http';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { continueHttpRequest, traceHttpRequests } from './traceHttpRequest.js';

type NoParams = Record<string, never>;
const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
});

beforeAll(() => {
    trace.setGlobalTracerProvider(provider);
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
});
beforeEach(() => exporter.reset());
afterAll(async () => {
    await provider.shutdown();
    trace.disable();
    context.disable();
});

it('traces the whole response with the matched endpoint name and scoped asynchronous work', async () => {
    const tracer = trace.getTracer('test');
    const events = new EventEmitter();
    const release = once(events, 'release');
    const closed = once(events, 'disconnect');
    const foreign = 'a'.repeat(32);
    let streamContext: SpanContext | undefined;

    type StreamParams = { id: string | number };

    /** Keeps a response open so the test can finish or abort it after the handler returns. */
    class StreamEndpoint extends Endpoint<StreamParams, undefined, undefined, Readable> {
        /** Matches a stream ID without exposing its value in the span. */
        protected doesMatch(request: Request): [true, StreamParams] | [false] {
            const params = Endpoint.parseParameters(request.url, '/stream/@id', {
                id: String,
            });
            return params ? [true, params] : [false];
        }

        /** Returns a gated stream and captures the active context when streaming resumes. */
        async handle(request: DecodedRequest<StreamParams, undefined, undefined>) {
            await tracer.startActiveSpan('test.prepare.stream', async (span) => {
                try {
                    await Promise.resolve();
                    span.setAttribute('activeAfterAwait', trace.getActiveSpan() === span);
                } finally {
                    span.end();
                }
            });
            return new Response(
                Readable.from(
                    (async function* () {
                        yield 'partial';
                        if (request.params.id === 'abort') {
                            await closed;
                            return;
                        }
                        await release;
                        streamContext = trace.getActiveSpan()?.spanContext();
                        yield ' done';
                    })(),
                ),
                200,
                { 'Content-Type': 'text/plain' },
            );
        }
    }

    /** Matches successfully but fails during decoding, before its handler can run. */
    class InvalidEndpoint extends Endpoint<object, never, undefined, undefined> {
        protected override queryDecoder = {
            /** Forces the decoder failure after the router has identified the endpoint. */
            decode(): never {
                throw new Error('private decoder error');
            },
        };

        /** Recognizes the test path independently of its failing query decoder. */
        protected doesMatch(request: Request): [true, object] | [false] {
            const params = Endpoint.parseParameters(request.url, '/invalid/@id', { id: String });
            return params ? [true, params] : [false];
        }

        /** Fails the test path if dispatch proceeds past the decoder. */
        async handle(): Promise<never> {
            throw new Error('unreachable');
        }
    }

    const router = new Router();
    router.endpoints.push(new StreamEndpoint(), new InvalidEndpoint());
    const routerServer = new RouterServer(router);
    routerServer.addRequestMiddleware(traceHttpRequests());
    routerServer.addRequestMiddleware({
        /** Unblocks the stream fixture when the client disconnects. */
        onHttpRequestStart(req, res) {
            if (req.url === '/v1/stream/abort') res.once('close', () => events.emit('disconnect'));
        },
    });
    const server = createServer(routerServer.requestListener.bind(routerServer)).listen(
        0,
        '127.0.0.1',
    );
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
        const url = `http://127.0.0.1:${address.port}/v1`;
        const streamed = await fetch(`${url}/stream/private?token=secret`, {
            headers: { traceparent: `00-${foreign}-${'b'.repeat(16)}-01` },
        });
        expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual([
            'test.prepare.stream',
        ]);
        events.emit('release');
        expect(await streamed.text()).toBe('partial done');
        expect((await fetch(`${url}/unmatched/private`)).status).toBe(404);
        expect((await fetch(`${url}/invalid/private?token=secret`)).status).toBe(500);
        await new Promise<void>((resolve, reject) => {
            get(`${url}/stream/abort`, (res) => {
                res.destroy();
                resolve();
            }).on('error', reject);
        });
        await closed;

        const spans = exporter.getFinishedSpans();
        expect(spans).toHaveLength(6);
        const serverSpans = spans.filter((span) => span.kind === SpanKind.SERVER);
        expect(serverSpans[1].name).toBe('http.server.request');
        expect(
            serverSpans.every(
                (span) => !span.parentSpanContext && span.spanContext().traceId !== foreign,
            ),
        ).toBe(true);
        expect(serverSpans.map((span) => span.attributes)).toEqual(
            [
                { status: 200, endpointName: 'StreamEndpoint' },
                { status: 404 },
                { status: 500, endpointName: 'InvalidEndpoint' },
                { status: 200, endpointName: 'StreamEndpoint' },
            ].map(({ status, endpointName }) => ({
                'http.request.method': 'GET',
                'http.response.status_code': status,
                ...(endpointName && { 'stamhoofd.endpoint.name': endpointName }),
            })),
        );
        expect(serverSpans.map((span) => span.status.code)).toEqual([
            SpanStatusCode.UNSET,
            SpanStatusCode.UNSET,
            SpanStatusCode.ERROR,
            SpanStatusCode.ERROR,
        ]);
        const children = spans.filter((span) => span.name === 'test.prepare.stream');
        expect(children.map((child) => child.attributes)).toEqual([
            { activeAfterAwait: true },
            { activeAfterAwait: true },
        ]);
        expect(children.map((child) => child.parentSpanContext)).toEqual(
            [serverSpans[0], serverSpans[3]].map((span) => span.spanContext()),
        );
        expect(streamContext).toEqual(serverSpans[0].spanContext());
    } finally {
        events.emit('release');
        events.emit('disconnect');
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});

it('starts a single deferred span with the verified parent or falls back on completion', async () => {
    const parent: SpanContext = {
        traceId: 'a'.repeat(32),
        spanId: 'b'.repeat(16),
        traceFlags: 1,
        isRemote: true,
    };
    const events = new EventEmitter();
    const arrived = once(events, 'arrived');
    const disconnected = once(events, 'disconnected');
    const resumed = once(events, 'resumed');
    const activeOnArrival: (SpanContext | undefined)[] = [];
    let activeAfterVerification: SpanContext | undefined;
    let beforeVerification = 0;
    class RenderEndpoint extends Endpoint<NoParams, undefined, undefined, undefined> {
        protected doesMatch(request: Request): [true, NoParams] | [false] {
            return request.url === '/render' ? [true, {}] : [false];
        }

        async handle(request: DecodedRequest<NoParams, undefined, undefined>) {
            activeOnArrival.push(trace.getActiveSpan()?.spanContext());
            const url = request.request.request?.url ?? '';
            if (url.endsWith('?abort')) {
                events.emit('arrived');
                await disconnected;
                continueHttpRequest(parent, () => events.emit('resumed'));
                return new Response(undefined);
            }
            if (url.endsWith('?verified')) {
                beforeVerification = Date.now();
                return continueHttpRequest(parent, async () => {
                    await Promise.resolve();
                    activeAfterVerification = trace.getActiveSpan()?.spanContext();
                    return new Response(undefined);
                });
            }
            return new Response(undefined, 403);
        }
    }
    const router = new Router();
    router.endpoints.push(new RenderEndpoint());
    const routerServer = new RouterServer(router);
    routerServer.addRequestMiddleware(
        traceHttpRequests({
            defer: (request) => request.method === 'POST' && request.url === '/render',
        }),
    );
    routerServer.addRequestMiddleware({
        onHttpRequestStart(req, res) {
            if (req.url?.endsWith('?abort')) {
                res.once('close', () => events.emit('disconnected'));
            }
        },
    });
    const server = createServer(routerServer.requestListener.bind(routerServer)).listen(
        0,
        '127.0.0.1',
    );
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
        const url = `http://127.0.0.1:${address.port}/v1/render`;
        const before = Date.now();
        expect((await fetch(`${url}?verified`, { method: 'POST' })).status).toBe(200);
        expect((await fetch(url, { method: 'POST' })).status).toBe(403);
        const abort = new AbortController();
        const request = fetch(`${url}?abort`, { method: 'POST', signal: abort.signal });
        await arrived;
        const onRejected = expect(request).rejects.toThrow();
        abort.abort();
        await onRejected;
        await resumed;

        const spans = exporter.getFinishedSpans();
        expect(activeOnArrival).toEqual([undefined, undefined, undefined]);
        expect(activeAfterVerification).toEqual(spans[0].spanContext());
        expect(spans.map((span) => span.parentSpanContext)).toEqual([parent, undefined, undefined]);
        expect(spans.map((span) => span.attributes['stamhoofd.endpoint.name'])).toEqual([
            'RenderEndpoint',
            'RenderEndpoint',
            'RenderEndpoint',
        ]);
        expect(spans.map((span) => span.attributes['http.response.status_code'])).toEqual([
            200,
            403,
            undefined,
        ]);
        expect(spans.map((span) => span.status.code)).toEqual([
            SpanStatusCode.UNSET,
            SpanStatusCode.UNSET,
            SpanStatusCode.ERROR,
        ]);
        const [seconds, nanoseconds] = spans[0].startTime;
        expect(seconds * 1000 + nanoseconds / 1e6).toBeGreaterThanOrEqual(before);
        expect(seconds * 1000 + nanoseconds / 1e6).toBeLessThanOrEqual(beforeVerification);
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});
