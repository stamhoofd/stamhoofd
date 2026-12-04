import { SeverityNumber, type LogRecord } from '@opentelemetry/api';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { Router, RouterServer } from '@stamhoofd/node-endpoints';
import { LogMiddleware } from './LogMiddleware.js';

const emit = vi.hoisted(() => vi.fn<(record: LogRecord) => void>());
vi.mock('@opentelemetry/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@opentelemetry/api')>()),
    logs: { getLogger: () => ({ emit }) },
}));

it('records the final wire status once without request or error details', async () => {
    const router = new RouterServer(new Router());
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
        const url = `http://127.0.0.1:${address.port}/v1/private-path?token=private-query`;
        expect((await fetch(url)).status).toBe(500);
        expect(emit).not.toHaveBeenCalled();
        router.addRequestMiddleware(LogMiddleware);
        // Empty router: a normal 404 is transformed into a 500 during header serialization.
        expect((await fetch(url)).status).toBe(500);
        router.responseMiddlewares.length = 0;
        expect((await fetch(url)).status).toBe(404);
        expect((await fetch(url, { method: 'OPTIONS' })).status).toBe(404);
        expect(emit.mock.calls.map(([record]) => record)).toEqual(
            [500, 404].map((status) => ({
                eventName: 'http.response',
                severityNumber: status === 500 ? SeverityNumber.ERROR : SeverityNumber.INFO,
                attributes: {
                    'http.request.method': 'GET',
                    'http.response.status_code': status,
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
        await expect.poll(() => emit.mock.calls.length).toBe(3);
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
