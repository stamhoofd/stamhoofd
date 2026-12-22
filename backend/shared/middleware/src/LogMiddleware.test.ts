import { SeverityNumber } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { SimpleError, subscribeToExceptions } from '@stamhoofd/common-errors';
import { expect, it, vi } from 'vitest';
import {
    EncodedResponse,
    Endpoint,
    Request,
    Router,
    RouterServer,
    Response,
} from '@stamhoofd/node-endpoints';
import { registerHttpRequestLogs } from './LogMiddleware.js';
import { traceHttpRequest } from './traceHttpRequest.js';

const emit = vi.hoisted(() => vi.fn<(record: LogRecord) => void>());
type NoParams = Record<string, never>;
vi.mock('@opentelemetry/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@opentelemetry/api')>()),
    logs: { getLogger: () => ({ emit }) },
}));

it('reports an incompatible body without serializing it into a text response', ({
    onTestFinished,
}) => {
    const report = vi.fn();
    onTestFinished(subscribeToExceptions(report));
    const response = new Response([], 200, { 'content-type': 'text/plain' });
    const request = new Request({ method: 'GET', url: '/', host: 'example.com' });
    expect(EncodedResponse.encode(response, request).body).toBe('');
    expect(report).toHaveBeenCalledExactlyOnceWith('backend.response.encode', expect.any(Error));
});

it('records the final wire status once without request or error details', async () => {
    emit.mockClear();
    class MatchedEndpoint extends Endpoint<object, undefined, undefined, undefined> {
        protected doesMatch(request: Request): [true, object] | [false] {
            const params = Endpoint.parseParameters(request.url, '/matched/@id', { id: String });
            return params ? [true, params] : [false];
        }

        async handle(): Promise<Response<undefined>> {
            return new Response(undefined, 204);
        }
    }

    const routes = new Router();
    routes.endpoints.push(new MatchedEndpoint());
    const router = new RouterServer(routes);
    router.addResponseMiddleware({
        handleResponse(_request, response, error) {
            if (!error) {
                // Writing this response fails after response middleware has completed.
                response.headers['invalid header'] = 'private-value';
            }
        },
    });
    const server = createServer(router.requestListener.bind(router)).listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
        const base = `http://127.0.0.1:${address.port}/v1`;
        const url = `${base}/private-path?token=private-query`;
        const matched = `${base}/matched/private-id?token=private-query`;
        expect((await fetch(url)).status).toBe(500);
        expect(emit).not.toHaveBeenCalled();
        registerHttpRequestLogs(router);
        expect((await fetch(url)).status).toBe(500);
        expect((await fetch(matched)).status).toBe(500);
        router.responseMiddlewares.length = 0;
        expect((await fetch(url)).status).toBe(404);
        expect((await fetch(matched)).status).toBe(204);
        expect((await fetch(url, { method: 'OPTIONS' })).status).toBe(404);
        const responses = (): LogRecord[] =>
            emit.mock.calls
                .map(([record]) => record)
                .filter((record) => record.eventName === 'http.response');
        expect(responses()).toEqual(
            [
                { status: 500 },
                { status: 500, endpoint: 'MatchedEndpoint' },
                { status: 404 },
                { status: 204, endpoint: 'MatchedEndpoint' },
            ].map(({ status, endpoint }) => ({
                eventName: 'http.response',
                severityNumber: status === 500 ? SeverityNumber.ERROR : SeverityNumber.INFO,
                attributes: {
                    'http.request.method': 'GET',
                    'http.request.id': expect.any(Number),
                    'client.address': '127.0.0.1',
                    'http.response.status_code': status,
                    ...(endpoint && { 'stamhoofd.endpoint.name': endpoint }),
                    elapsedMs: expect.any(Number),
                },
            })),
        );
        router.addRequestMiddleware({
            async handleRequest(request) {
                const socket = request.request!.socket;
                const closed = once(socket, 'close');
                socket.destroy();
                await closed;
            },
        });
        await expect(fetch(url, { method: 'PROPFIND' })).rejects.toThrow();
        await expect.poll(() => responses().length).toBe(5);
        expect(emit.mock.lastCall?.[0]).toEqual({
            eventName: 'http.response',
            severityNumber: SeverityNumber.INFO,
            attributes: {
                'http.request.method': '_OTHER',
                'http.request.id': expect.any(Number),
                'client.address': '127.0.0.1',
                aborted: true,
                elapsedMs: expect.any(Number),
            },
        });
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});

it.each([false, true])(
    'pairs request start and failure and keeps private data on stderr (tracing wrapper: %s)',
    async (traced) => {
        emit.mockClear();
        const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        const written = () => stderr.mock.calls.map(([text]) => String(text)).join('');
        class FailingEndpoint extends Endpoint<NoParams, undefined, undefined, undefined> {
            protected doesMatch(): [true, NoParams] {
                return [true, {}];
            }
            async handle(): Promise<never> {
                expect(emit.mock.calls[0]?.[0].eventName).toBe('http.request.started');
                throw new TypeError('private-error-marker');
            }
        }
        const router = new RouterServer(new Router());
        router.router.endpoints.push(new FailingEndpoint());
        registerHttpRequestLogs(router, traced ? traceHttpRequest : undefined);
        const server = createServer(router.requestListener.bind(router)).listen(0, '127.0.0.1');
        try {
            await once(server, 'listening');
            const address = server.address();
            if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
            const response = await fetch(
                `http://127.0.0.1:${address.port}/v1/private-path?token=private-query`,
                { method: 'POST', body: 'private-body' },
            );
            expect(response.status).toBe(500);
            const records = emit.mock.calls.map(([record]) => record);
            const id = records[0]?.attributes?.['http.request.id'];
            expect(id).toEqual(expect.any(Number));
            expect(records.map((record) => record.attributes?.['http.request.id'])).toEqual([
                id,
                id,
                id,
            ]);
            expect(records[1]).toMatchObject({
                eventName: 'http.request.failed',
                attributes: {
                    errorType: 'TypeError',
                    'stamhoofd.endpoint.name': 'FailingEndpoint',
                },
            });
            expect(records[2]).toMatchObject({
                eventName: 'http.response',
                attributes: { 'http.response.status_code': 500 },
            });
            expect(JSON.stringify(records)).not.toContain('private-');
            const prefix = `http.request.id=${String(id)} `;
            await expect
                .poll(written)
                .toContain(`${prefix}Request body was invalid JSON private-body\n`);
            expect(written()).toContain(`${prefix}Request failed: POST /private-path`);
            expect(written()).toContain(`${prefix}TypeError: private-error-marker`);
            expect(written()).toContain(`${prefix}Request query was {"token":"private-query"}\n`);
        } finally {
            stderr.mockRestore();
            server.closeAllConnections();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    },
);

it('logs a pending request before it finishes and gives expected refusals only a response summary', async () => {
    emit.mockClear();
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
        release = resolve;
    });
    class WaitingEndpoint extends Endpoint<NoParams, undefined, undefined, undefined> {
        protected doesMatch(): [true, NoParams] {
            return [true, {}];
        }
        async handle() {
            await waiting;
            return new Response(undefined);
        }
    }
    const router = new RouterServer(new Router());
    router.router.endpoints.push(new WaitingEndpoint());
    registerHttpRequestLogs(router);
    router.addRequestMiddleware({
        handleRequest(request) {
            if (request.url === '/refused')
                throw new SimpleError({
                    code: 'invalid',
                    message: 'private-validation',
                    statusCode: 400,
                });
        },
    });
    const server = createServer(router.requestListener.bind(router)).listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
        const url = `http://127.0.0.1:${address.port}/v1`;
        const pending = fetch(`${url}/pending`);
        await expect.poll(() => emit.mock.calls.length).toBe(1);
        const first = emit.mock.calls[0][0];
        expect(first.eventName).toBe('http.request.started');
        const controller = new AbortController();
        const aborted = fetch(`${url}/cancel`, { signal: controller.signal });
        await expect.poll(() => emit.mock.calls.length).toBe(2);
        controller.abort();
        await expect(aborted).rejects.toThrow();
        await expect.poll(() => emit.mock.calls.length).toBe(3);
        const abortStart = emit.mock.calls[1][0];
        expect(emit.mock.calls[2][0]).toMatchObject({
            eventName: 'http.response',
            attributes: {
                aborted: true,
                'http.request.id': abortStart.attributes?.['http.request.id'],
            },
        });
        expect((await fetch(`${url}/refused`)).status).toBe(400);
        release();
        expect((await pending).status).toBe(200);
        const records = emit.mock.calls
            .map(([record]) => record)
            .filter(
                (record) =>
                    record.attributes?.['http.request.id'] !==
                    abortStart.attributes?.['http.request.id'],
            );
        expect(records.map((record) => record.eventName)).toEqual([
            'http.request.started',
            'http.request.started',
            'http.response',
            'http.response',
        ]);
        expect(records[1].attributes?.['http.request.id']).not.toBe(
            first.attributes?.['http.request.id'],
        );
        expect(records[2].attributes?.['http.request.id']).toBe(
            records[1].attributes?.['http.request.id'],
        );
        expect(records[3].attributes).toMatchObject({
            'http.request.id': first.attributes?.['http.request.id'],
            'stamhoofd.endpoint.name': 'WaitingEndpoint',
        });
        expect(JSON.stringify(records)).not.toContain('private-validation');
    } finally {
        release();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});
