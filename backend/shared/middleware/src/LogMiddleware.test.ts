import { SeverityNumber } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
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
import { traceHttpRequests } from './traceHttpRequest.js';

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
                { status: 500, path: '/v1/private-path' },
                { status: 500, endpoint: 'MatchedEndpoint' },
                { status: 404, path: '/v1/private-path' },
                { status: 204, endpoint: 'MatchedEndpoint' },
            ].map(({ status, endpoint, path }) => ({
                eventName: 'http.response',
                severityNumber: status === 500 ? SeverityNumber.ERROR : SeverityNumber.INFO,
                attributes: {
                    'http.request.method': 'GET',
                    'http.request.id': expect.any(Number),
                    'client.address': '127.0.0.1',
                    'http.response.status_code': status,
                    ...(endpoint && { 'stamhoofd.endpoint.name': endpoint }),
                    ...(path && { 'url.path': path }),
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
                'url.path': '/v1/private-path',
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
        registerHttpRequestLogs(router, traced ? traceHttpRequests() : undefined);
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
            // The start line waits for the route, so it names the endpoint too.
            expect(records[0]).toMatchObject({
                eventName: 'http.request.started',
                attributes: { 'stamhoofd.endpoint.name': 'FailingEndpoint' },
            });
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
                .toContain(`${prefix}Request body was not JSON "private-body"\n`);
            expect(written()).toContain(`${prefix}Request failed: POST "/private-path"`);
            expect(written()).toContain(`${prefix}TypeError: private-error-marker`);
            expect(written()).toContain(`${prefix}Request query was {"token":"*******"}\n`);
            // Every written line belongs to the request.
            for (const line of written().trimEnd().split('\n')) {
                expect(line.startsWith(prefix)).toBe(true);
            }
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

it('writes failed request bodies to stderr with secrets masked and skips expected refusals', async () => {
    emit.mockClear();
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const written = () => stderr.mock.calls.map(([text]) => String(text)).join('');
    const router = new RouterServer(new Router());
    registerHttpRequestLogs(router);
    router.addRequestMiddleware({
        handleRequest(request) {
            throw new SimpleError({
                code: request.url.startsWith('/refused/')
                    ? request.url.slice('/refused/'.length)
                    : 'invalid_field',
                message: 'Refused',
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
        const post = (path: string, body: string, contentType: string) =>
            fetch(`${url}${path}`, {
                method: 'POST',
                body,
                headers: { 'content-type': contentType },
            });

        const json = JSON.stringify({
            email: 'kept',
            password: 'hidden-1',
            nested: [{ clientSecret: 'hidden-2', refresh_token: 'hidden-3' }],
            apiKey: 'hidden-5',
            code: 'hidden-6',
            postalCode: 'kept',
        });
        expect((await post('/json', json, 'application/json')).status).toBe(400);
        await expect
            .poll(written)
            .toContain(
                'Request body was {"email":"kept","password":"*******","nested":[{"clientSecret":"*******","refresh_token":"*******"}],"apiKey":"*******","code":"*******","postalCode":"kept"}\n',
            );
        expect(written()).toContain('Request failed: POST "/json"');
        expect(written()).toContain('invalid_field');

        const form = 'username=kept&password=hidden-4';
        expect((await post('/form', form, 'Application/X-WWW-Form-Urlencoded')).status).toBe(400);
        await expect
            .poll(written)
            .toContain('Request body was {"username":"kept","password":"*******"}\n');

        expect((await post('/text', 'first\nhttp.request.id=1 forged', 'text/plain')).status).toBe(
            400,
        );
        await expect
            .poll(written)
            .toContain('Request body was not JSON "first\\nhttp.request.id=1 forged"\n');

        expect(
            (await post('/long', JSON.stringify('x'.repeat(200_000)), 'application/json')).status,
        ).toBe(400);
        await expect.poll(written).toContain('… (truncated, 200002 characters)\n');

        // A body that cannot be parsed still has its secrets masked.
        const broken = '{"email":"kept","password":"hidden-7"';
        expect((await post('/broken', broken, 'application/json')).status).toBe(400);
        await expect
            .poll(written)
            .toContain(
                `Request body was not JSON ${JSON.stringify('{"email":"kept","password":*******')}\n`,
            );
        const untyped = 'user=kept&password=hidden-8&x=1';
        expect((await post('/untyped', untyped, 'text/plain')).status).toBe(400);
        await expect
            .poll(written)
            .toContain('Request body was not JSON "user=kept&password=*******&x=1"\n');

        expect((await post('/huge', 'x'.repeat(1_000_001), 'application/json')).status).toBe(400);
        await expect.poll(written).toContain('Request body not logged (1000001 bytes)\n');

        const before = written();
        expect((await post('/upload', 'binary', 'Multipart/Form-Data; boundary=x')).status).toBe(
            400,
        );
        for (const code of [
            'expired_access_token',
            'unknown_domain',
            'unknown_webshop',
            'too_big_attachments',
        ]) {
            expect((await post(`/refused/${code}`, json, 'application/json')).status).toBe(400);
        }
        await expect.poll(() => emit.mock.calls.length).toBe(24);
        expect(written().slice(before.length)).toContain('Request failed: POST "/upload"');
        expect(written().slice(before.length)).not.toContain('Request body');
        expect(written().slice(before.length)).not.toContain('/refused/');
        expect(written()).not.toContain('hidden-');
        expect(JSON.stringify(emit.mock.calls)).not.toContain('kept');
    } finally {
        stderr.mockRestore();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});

it('logs the forwarded client addresses only behind a trusted proxy', async () => {
    emit.mockClear();
    const router = new RouterServer(new Router());
    registerHttpRequestLogs(router);
    const server = createServer(router.requestListener.bind(router)).listen(0, '127.0.0.1');
    const trusted = Request.trustedProxyAddresses;
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
        const request = () =>
            fetch(`http://127.0.0.1:${address.port}/v1/any`, {
                headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.2' },
            });
        Request.trustedProxyAddresses = new Set();
        await request();
        Request.trustedProxyAddresses = new Set(['127.0.0.1']);
        await request();
        await expect.poll(() => emit.mock.calls.length).toBe(4);
        expect(emit.mock.calls.map(([record]) => record.attributes?.['client.address'])).toEqual([
            '127.0.0.1',
            '127.0.0.1',
            '203.0.113.7, 10.0.0.2',
            '203.0.113.7, 10.0.0.2',
        ]);
    } finally {
        Request.trustedProxyAddresses = trusted;
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});

it('keeps the wrapRun context while the router handles an error and writes the reply', async () => {
    const storage = new AsyncLocalStorage<string>();
    const seen: Record<string, string | undefined> = {};
    class StreamEndpoint extends Endpoint<NoParams, undefined, undefined, undefined> {
        protected doesMatch(request: Request): [true, NoParams] | [false] {
            return request.url === '/stream' ? [true, {}] : [false];
        }
        async handle() {
            const stream = Readable.from(
                (function* () {
                    seen.write = storage.getStore();
                    yield 'done';
                })(),
            );
            return new Response(stream, 200, { 'content-type': 'text/plain' });
        }
    }
    const router = new RouterServer(new Router());
    router.router.endpoints.push(new StreamEndpoint());
    router.addRequestMiddleware({
        async wrapRun(run) {
            try {
                return await storage.run('request', run);
            } catch (error) {
                // The error still passes through the wrappers before it is handled.
                seen.thrown = (error as Error).message;
                throw error;
            }
        },
        handleRequest(request) {
            if (request.url === '/fail') throw new Error('failed');
        },
    });
    router.addResponseMiddleware({
        handleResponse(_request, _response, error) {
            if (error) seen.error = storage.getStore();
        },
    });
    const server = createServer(router.requestListener.bind(router)).listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
        const url = `http://127.0.0.1:${address.port}/v1`;
        expect((await fetch(`${url}/fail`)).status).toBe(500);
        expect(await (await fetch(`${url}/stream`)).text()).toBe('done');
        expect(seen).toEqual({ thrown: 'failed', error: 'request', write: 'request' });
        expect(storage.getStore()).toBeUndefined();
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});
