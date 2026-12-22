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
import { LogMiddleware } from './LogMiddleware.js';
import { TraceMiddleware } from './TraceMiddleware.js';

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

it('logs a failed request once with its wire status and nothing for a successful one', async () => {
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
        router.addRequestMiddleware(LogMiddleware);
        router.addResponseMiddleware(LogMiddleware);
        expect((await fetch(url)).status).toBe(500);
        expect((await fetch(matched)).status).toBe(500);
        router.responseMiddlewares.length = 0;
        expect((await fetch(url)).status).toBe(404);
        expect((await fetch(matched)).status).toBe(204);
        expect((await fetch(url, { method: 'OPTIONS' })).status).toBe(404);
        router.addRequestMiddleware({
            async handleRequest(request) {
                const socket = request.request!.socket;
                const closed = once(socket, 'close');
                socket.destroy();
                await closed;
            },
        });
        await expect(fetch(url, { method: 'PROPFIND' })).rejects.toThrow();
        // The success, the OPTIONS request and the disconnect are only on the span.
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(emit.mock.calls.map(([record]) => record)).toEqual(
            [
                { status: 500, path: '/v1/private-path' },
                { status: 500, endpoint: 'MatchedEndpoint' },
                { status: 404, path: '/v1/private-path' },
            ].map(({ status, endpoint, path }) => ({
                eventName: 'http.request.failed',
                severityNumber: status === 500 ? SeverityNumber.ERROR : SeverityNumber.WARN,
                attributes: expect.objectContaining({
                    'http.request.method': 'GET',
                    'http.request.id': expect.any(Number),
                    'client.address': '127.0.0.1',
                    'http.response.status_code': status,
                    ...(endpoint && { 'stamhoofd.endpoint.name': endpoint }),
                    ...(path && { 'url.path': path }),
                    elapsedMs: expect.any(Number),
                }),
            })),
        );
        expect(JSON.stringify(emit.mock.calls)).not.toContain('private-value');
        expect(JSON.stringify(emit.mock.calls)).not.toContain('private-query');
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});

it.each([false, true])(
    'logs an unexpected failure as an error and keeps private data on stderr (tracing: %s)',
    async (traced) => {
        emit.mockClear();
        const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        const written = () => stderr.mock.calls.map(([text]) => String(text)).join('');
        class FailingEndpoint extends Endpoint<NoParams, undefined, undefined, undefined> {
            protected doesMatch(): [true, NoParams] {
                return [true, {}];
            }
            async handle(): Promise<never> {
                throw new TypeError('private-error-marker');
            }
        }
        const router = new RouterServer(new Router());
        router.router.endpoints.push(new FailingEndpoint());
        router.addRequestMiddleware(LogMiddleware);
        router.addResponseMiddleware(LogMiddleware);
        if (traced) router.addRequestMiddleware(TraceMiddleware);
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
            await expect.poll(() => emit.mock.calls.length).toBe(1);
            const record = emit.mock.calls[0][0];
            const id = record.attributes?.['http.request.id'];
            expect(record).toMatchObject({
                eventName: 'http.request.failed',
                severityNumber: SeverityNumber.ERROR,
                attributes: {
                    'http.request.id': expect.any(Number),
                    'http.request.method': 'POST',
                    'http.response.status_code': 500,
                    'stamhoofd.endpoint.name': 'FailingEndpoint',
                    errorType: 'TypeError',
                },
            });
            expect(record.body).toBeUndefined();
            // The message of an unexpected error is only in its exception report and that report's log.
            expect(JSON.stringify(record)).not.toContain('private-');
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

it('logs a refusal as a warning, a routine refusal as info and nothing for a success', async () => {
    emit.mockClear();
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    class OkEndpoint extends Endpoint<NoParams, undefined, undefined, undefined> {
        protected doesMatch(): [true, NoParams] {
            return [true, {}];
        }
        async handle() {
            return new Response(undefined);
        }
    }
    const router = new RouterServer(new Router());
    router.router.endpoints.push(new OkEndpoint());
    router.addRequestMiddleware(LogMiddleware);
    router.addResponseMiddleware(LogMiddleware);
    router.addRequestMiddleware({
        handleRequest(request) {
            if (request.url === '/refused') {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'private-message with a value from the request',
                    human: 'private-translated-text',
                    field: 'name',
                    statusCode: 400,
                });
            }
            if (request.url === '/long-field') {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Invalid',
                    field: 'f'.repeat(500),
                    statusCode: 400,
                });
            }
            if (request.url === '/expired') {
                throw new SimpleError({
                    code: 'expired_access_token',
                    message: 'The access token is expired',
                    statusCode: 401,
                });
            }
        },
    });
    const server = createServer(router.requestListener.bind(router)).listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
        const url = `http://127.0.0.1:${address.port}/v1`;
        expect((await fetch(`${url}/ok`)).status).toBe(200);
        expect((await fetch(`${url}/refused`)).status).toBe(400);
        expect((await fetch(`${url}/expired`)).status).toBe(401);
        expect((await fetch(`${url}/long-field`)).status).toBe(400);
        await expect.poll(() => emit.mock.calls.length).toBe(3);
        expect(emit.mock.calls.map(([record]) => record)).toMatchObject([
            {
                eventName: 'http.request.failed',
                body: 'invalid_field',
                severityNumber: SeverityNumber.WARN,
                attributes: {
                    'http.response.status_code': 400,
                    code: 'invalid_field',
                    field: 'name',
                },
            },
            {
                eventName: 'http.request.failed',
                severityNumber: SeverityNumber.INFO,
                attributes: {
                    'http.response.status_code': 401,
                    code: 'expired_access_token',
                },
            },
            { attributes: { field: 'f'.repeat(200) } },
        ]);
        // Messages can hold user data, so they are only logged when there is no code.
        expect(JSON.stringify(emit.mock.calls)).not.toContain('private-');
        expect(JSON.stringify(emit.mock.calls)).not.toContain('message');
    } finally {
        stderr.mockRestore();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});

it('shows the error code on one line, or the message of an expected error without a code', async () => {
    emit.mockClear();
    const router = new RouterServer(new Router());
    router.addRequestMiddleware(LogMiddleware);
    router.addResponseMiddleware(LogMiddleware);
    router.addRequestMiddleware({
        handleRequest(request) {
            if (request.url === '/refused') {
                throw new SimpleError({ code: 'external\ncode', message: 'Invalid' });
            }
            if (request.url === '/without-code') {
                throw new SimpleError({ code: '', message: 'Payment method unavailable' });
            }
            if (request.url === '/deadlock') {
                throw Object.assign(new Error('private'), { code: 'ER_LOCK_DEADLOCK' });
            }
        },
    });
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const server = createServer(router.requestListener.bind(router)).listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
        const url = `http://127.0.0.1:${address.port}/v1`;
        expect((await fetch(`${url}/refused`)).status).toBe(400);
        expect((await fetch(`${url}/without-code`)).status).toBe(400);
        expect((await fetch(`${url}/deadlock`)).status).toBe(500);
        await expect.poll(() => emit.mock.calls.length).toBe(3);
        expect(emit.mock.calls.map(([record]) => record.body)).toEqual([
            'external%0Acode',
            'Payment method unavailable',
            'ER_LOCK_DEADLOCK',
        ]);
    } finally {
        stderr.mockRestore();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});

it('writes failed request bodies to stderr with secrets masked and skips expected refusals', async () => {
    emit.mockClear();
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const written = () => stderr.mock.calls.map(([text]) => String(text)).join('');
    const router = new RouterServer(new Router());
    router.addRequestMiddleware(LogMiddleware);
    router.addResponseMiddleware(LogMiddleware);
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

        // A long body without any keyword is masked quickly.
        const long = 'a'.repeat(90_000);
        expect((await post('/long', long, 'text/plain')).status).toBe(400);
        await expect.poll(written).toContain(`Request body was not JSON "${long}"\n`);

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

        // A larger body is not read at all.
        const beforeHuge = written();
        expect((await post('/huge', 'x'.repeat(100_001), 'application/json')).status).toBe(400);
        await expect.poll(written).toContain('Request body was <body too long>\n');
        expect(written().slice(beforeHuge.length)).not.toContain('xxx');

        // A request without a body gets no body line.
        const beforeGet = written();
        expect((await fetch(`${url}/get`)).status).toBe(400);
        await expect.poll(written).toContain('Request failed: GET "/get"');
        expect(written().slice(beforeGet.length)).not.toContain('Request body');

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
        await expect.poll(() => emit.mock.calls.length).toBe(13);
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
    router.addRequestMiddleware(LogMiddleware);
    router.addResponseMiddleware(LogMiddleware);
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
        await expect.poll(() => emit.mock.calls.length).toBe(2);
        expect(emit.mock.calls.map(([record]) => record.attributes?.['client.address'])).toEqual([
            '127.0.0.1',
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

it('tells every middleware once how the response ended, with the status that was sent', async () => {
    const ended: unknown[] = [];
    const router = new RouterServer(new Router());
    router.addRequestMiddleware({
        onHttpRequestStart(incoming) {
            if (incoming.url === '/v1/start-fails') throw new Error('start failed');
        },
        onHttpResponseEnd() {
            throw new Error('end hook failed');
        },
    });
    router.addRequestMiddleware({
        onHttpResponseEnd(incoming, _responseWriter, outcome) {
            ended.push({ url: incoming.url, ...outcome });
        },
    });
    const server = createServer(router.requestListener.bind(router)).listen(0, '127.0.0.1');
    const parse = vi.spyOn(Request, 'fromHttp');
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
        const url = `http://127.0.0.1:${address.port}/v1`;
        expect((await fetch(`${url}/missing`)).status).toBe(404);
        expect((await fetch(`${url}/start-fails`)).status).toBe(500);
        parse.mockImplementationOnce(() => {
            throw new Error('unreadable');
        });
        expect((await fetch(`${url}/unreadable`)).status).toBe(400);
        await expect.poll(() => ended.length).toBe(3);
        // A failing hook does not stop the next middleware, and each request is reported once.
        expect(ended).toEqual([
            { url: '/v1/missing', status: 404, aborted: false },
            { url: '/v1/start-fails', status: 500, aborted: false },
            { url: '/v1/unreadable', status: 400, aborted: false },
        ]);
    } finally {
        parse.mockRestore();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});
