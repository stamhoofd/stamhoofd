import { SeverityNumber, type LogRecord } from '@opentelemetry/api';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { Endpoint, type Request, Response, Router, RouterServer } from '@stamhoofd/node-endpoints';
import { LogMiddleware } from './LogMiddleware.js';

const emit = vi.hoisted(() => vi.fn<(record: LogRecord) => void>());
vi.mock('@opentelemetry/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@opentelemetry/api')>()),
    logs: { getLogger: () => ({ emit }) },
}));

it('records the final wire status once without request or error details', async () => {
    class MatchedEndpoint extends Endpoint<object, undefined, undefined, undefined> {
        protected doesMatch(request: Request): [true, object] | [false] {
            const params = Endpoint.parseParameters(request.url, '/matched/@id', { id: String });
            return params ? [true, params] : [false];
        }

        async handle() {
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
        expect((await fetch(url)).status).toBe(500);
        expect((await fetch(matched)).status).toBe(500);
        router.responseMiddlewares.length = 0;
        expect((await fetch(url)).status).toBe(404);
        expect((await fetch(matched)).status).toBe(204);
        expect((await fetch(url, { method: 'OPTIONS' })).status).toBe(404);
        expect(emit.mock.calls.map(([record]) => record)).toEqual(
            [
                { status: 500 },
                { status: 500, endpoint: 'MatchedEndpoint' },
                { status: 404 },
                { status: 204 },
            ].map(({ status, endpoint }) => ({
                eventName: 'http.response',
                severityNumber: status === 500 ? SeverityNumber.ERROR : SeverityNumber.INFO,
                attributes: {
                    'http.request.method': 'GET',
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
        await expect.poll(() => emit.mock.calls.length).toBe(5);
        expect(emit.mock.lastCall?.[0]).toEqual({
            eventName: 'http.response',
            severityNumber: SeverityNumber.INFO,
            attributes: {
                'http.request.method': '_OTHER',
                aborted: true,
                elapsedMs: expect.any(Number),
            },
        });
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});
