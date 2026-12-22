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
import { setRequestAttribute } from '@stamhoofd/node-application/request-attributes';
import { LogMiddleware } from './LogMiddleware.js';
import { TraceMiddleware } from './TraceMiddleware.js';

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
    routerServer.addRequestMiddleware(TraceMiddleware);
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
        expect((await fetch(`${url}/unmatched/private?token=secret`)).status).toBe(404);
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
        expect(serverSpans.map((span) => span.name)).toEqual([
            'GET StreamEndpoint',
            'GET',
            'GET InvalidEndpoint',
            'GET StreamEndpoint',
        ]);
        expect(
            serverSpans.every(
                (span) => !span.parentSpanContext && span.spanContext().traceId !== foreign,
            ),
        ).toBe(true);
        expect(serverSpans.map((span) => span.attributes)).toEqual(
            [
                { status: 200, endpointName: 'StreamEndpoint' },
                { status: 404, path: '/v1/unmatched/private' },
                { status: 500, endpointName: 'InvalidEndpoint' },
                { status: 200, endpointName: 'StreamEndpoint' },
            ].map(({ status, endpointName, path }) => ({
                'http.request.method': 'GET',
                'http.response.status_code': status,
                ...(endpointName && { 'stamhoofd.endpoint.name': endpointName }),
                ...(path && { 'url.path': path }),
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

it('records a bounded path when no endpoint was selected, but not for OPTIONS', async () => {
    const routerServer = new RouterServer(new Router());
    routerServer.addRequestMiddleware(TraceMiddleware);
    const server = createServer(routerServer.requestListener.bind(routerServer)).listen(
        0,
        '127.0.0.1',
    );
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
        const url = `http://127.0.0.1:${address.port}`;
        await fetch(`${url}/v1/caf%C3%A9?token=secret`);
        await fetch(`${url}/v1/%E0?token=secret`);
        await fetch(`${url}/v1/${'a'.repeat(500)}`);
        await fetch(`${url}/v1/preflight`, { method: 'OPTIONS' });
        await expect.poll(() => exporter.getFinishedSpans().length).toBe(4);
        expect(exporter.getFinishedSpans().map((span) => span.attributes['url.path'])).toEqual([
            '/v1/café',
            '/v1/%E0',
            `/v1/${'a'.repeat(196)}`,
            undefined,
        ]);
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});

it('puts the request id, client, endpoint and user of the request logs on the span', async () => {
    type NoParams = Record<string, never>;
    class AccountEndpoint extends Endpoint<NoParams, undefined, undefined, undefined> {
        protected doesMatch(): [true, NoParams] {
            return [true, {}];
        }

        async handle() {
            // The API does this when the request is authenticated.
            setRequestAttribute('user.id', 'user-1');
            return new Response(undefined);
        }
    }
    const router = new Router();
    router.endpoints.push(new AccountEndpoint());
    const routerServer = new RouterServer(router);
    routerServer.addRequestMiddleware(LogMiddleware);
    routerServer.addResponseMiddleware(LogMiddleware);
    routerServer.addRequestMiddleware(TraceMiddleware);
    const server = createServer(routerServer.requestListener.bind(routerServer)).listen(
        0,
        '127.0.0.1',
    );
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
        expect((await fetch(`http://127.0.0.1:${address.port}/v1/account`)).status).toBe(200);
        await expect.poll(() => exporter.getFinishedSpans().length).toBe(1);
        expect(exporter.getFinishedSpans()[0].attributes).toEqual({
            'http.request.method': 'GET',
            'http.request.id': expect.any(Number),
            'client.address': '127.0.0.1',
            'stamhoofd.endpoint.name': 'AccountEndpoint',
            'user.id': 'user-1',
            'http.response.status_code': 200,
        });
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});
