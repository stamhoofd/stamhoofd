import {
    context,
    isSpanContextValid,
    logs,
    SeverityNumber,
    trace,
    TraceFlags,
} from '@opentelemetry/api';
import type { SpanContext } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
    InMemoryLogRecordExporter,
    LoggerProvider,
    SimpleLogRecordProcessor,
} from '@opentelemetry/sdk-logs';
import { AlwaysOffSampler, TracerProvider } from '@opentelemetry/sdk-trace';
import { requestLogProcessor } from '@stamhoofd/node-application/request-log';
import { Endpoint, Router, RouterServer } from '@stamhoofd/node-endpoints';
import type { Request } from '@stamhoofd/node-endpoints';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { expect, it } from 'vitest';
import { registerHttpRequestLogs } from './LogMiddleware.js';
import { continueHttpRequest, traceHttpRequest } from './traceHttpRequest.js';

it('correlates overlapping deferred responses and keeps warnings from unsampled spans', async () => {
    const traces = new TracerProvider({ sampler: new AlwaysOffSampler() });
    const exporter = new InMemoryLogRecordExporter();
    const provider = new LoggerProvider({
        processors: [requestLogProcessor, new SimpleLogRecordProcessor({ exporter })],
    });
    trace.setGlobalTracerProvider(traces);
    logs.setGlobalLoggerProvider(provider);
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    const tracer = trace.getTracer('test');
    const logger = logs.getLogger('test');
    const parent: SpanContext = {
        traceId: 'a'.repeat(32),
        spanId: 'b'.repeat(16),
        traceFlags: TraceFlags.NONE,
        isRemote: true,
    };
    const events = new EventEmitter();
    const verified = once(events, 'verified');
    const pending = once(events, 'pending');
    const release = once(events, 'release');
    let failureSpan: SpanContext | undefined;

    class FailureEndpoint extends Endpoint<object, never, undefined, undefined> {
        protected override queryDecoder = {
            decode(): never {
                throw new Error('private decoder error');
            },
        };

        protected doesMatch(request: Request): [true, object] | [false] {
            const params = Endpoint.parseParameters(request.url, '/failure/@id', { id: String });
            return params ? [true, params] : [false];
        }

        async handle(): Promise<never> {
            throw new Error('unreachable');
        }
    }

    const router = new Router();
    router.endpoints.push(new FailureEndpoint());
    const routerServer = new RouterServer(router);
    registerHttpRequestLogs(routerServer, (req, res, handle) =>
        traceHttpRequest(req, res, handle, { defer: (request) => request.method === 'POST' }),
    );
    routerServer.addRequestMiddleware({
        /** Releases the waiting abort handler on disconnect. */
        onHttpRequestStart(req, res) {
            if (req.url === '/v1/abort') res.once('close', () => events.emit('release'));
        },
        /** Coordinates overlapping requests to test response logging outside the immediate span scope. */
        async handleRequest(request) {
            if (request.url === '/abort') {
                events.emit('pending');
                await release;
                return;
            }
            await continueHttpRequest(parent, async () => {
                failureSpan = trace.getActiveSpan()?.spanContext();
                await tracer.startActiveSpan('test.operation', async (span) => {
                    try {
                        await Promise.resolve();
                        logger.emit({
                            eventName: 'test.warning',
                            severityNumber: SeverityNumber.WARN,
                        });
                    } finally {
                        span.end();
                    }
                });
                events.emit('verified');
                await release;
            });
        },
    });
    routerServer.addResponseMiddleware({
        /** Forces a server error on the failure path to exercise warning-level logging. */
        handleResponse(request, response) {
            if (request.url.startsWith('/failure/')) response.status = 503;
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
        const failed = fetch(`${url}/failure/private-id?token=private-query`, { method: 'POST' });
        await verified;
        const abort = new AbortController();
        const aborted = fetch(`${url}/abort`, { method: 'POST', signal: abort.signal });
        await pending;
        const onRejected = expect(aborted).rejects.toThrow();
        abort.abort();
        await onRejected;
        expect((await failed).status).toBe(503);
        await provider.forceFlush();

        const records = exporter
            .getFinishedLogRecords()
            .filter(
                (record) =>
                    record.eventName === 'test.warning' || record.eventName === 'http.response',
            );
        expect(records).toHaveLength(3);
        const [warning, abortedResponse, failedResponse] = records;
        expect(warning.eventName).toBe('test.warning');
        expect(warning.severityNumber).toBe(SeverityNumber.WARN);
        expect(warning.spanContext).toMatchObject({
            traceId: parent.traceId,
            traceFlags: TraceFlags.NONE,
        });
        expect(warning.spanContext?.spanId).not.toBe(failureSpan?.spanId);
        // A log inside the request is linked to its access log without reading the trace.
        expect(warning.attributes['http.request.id']).toBe(
            failedResponse.attributes['http.request.id'],
        );
        expect(warning.attributes['client.address']).toBe('127.0.0.1');
        // The error log of the failed decode can be filtered by request, client and endpoint.
        const reported = exporter
            .getFinishedLogRecords()
            .find((record) => record.attributes['exception.boundary'] === 'backend.request');
        expect(reported?.attributes).toMatchObject({
            'http.request.id': failedResponse.attributes['http.request.id'],
            'client.address': '127.0.0.1',
            'stamhoofd.endpoint.name': 'FailureEndpoint',
        });
        expect(warning.attributes['http.request.id']).not.toBe(
            abortedResponse.attributes['http.request.id'],
        );
        expect(abortedResponse.eventName).toBe('http.response');
        expect(abortedResponse.attributes).toEqual({
            'http.request.id': expect.any(Number),
            'http.request.method': 'POST',
            'client.address': '127.0.0.1',
            'url.path': '/v1/abort',
            aborted: true,
            elapsedMs: expect.any(Number),
        });
        expect(abortedResponse.spanContext && isSpanContextValid(abortedResponse.spanContext)).toBe(
            true,
        );
        expect(abortedResponse.spanContext?.traceId).not.toBe(parent.traceId);
        expect(failedResponse.eventName).toBe('http.response');
        expect(failedResponse.attributes).toEqual({
            'http.request.id': expect.any(Number),
            'http.request.method': 'POST',
            'client.address': '127.0.0.1',
            'http.response.status_code': 503,
            'stamhoofd.endpoint.name': 'FailureEndpoint',
            elapsedMs: expect.any(Number),
        });
        expect(failedResponse.severityNumber).toBe(SeverityNumber.ERROR);
        expect(failedResponse.spanContext).toEqual(failureSpan);
    } finally {
        events.emit('release');
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await provider.shutdown();
        await traces.shutdown();
        logs.disable();
        trace.disable();
        context.disable();
    }
});
