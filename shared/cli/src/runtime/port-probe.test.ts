import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { answersHttp } from './port-probe.js';

const servers: net.Server[] = [];

async function listen(server: net.Server): Promise<number> {
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as AddressInfo).port;
}

afterEach(async () => {
    await Promise.all(
        servers
            .splice(0)
            .map(async (server) => await new Promise((resolve) => server.close(resolve))),
    );
});

describe('answersHttp', () => {
    it('is true when an HTTP server responds', async () => {
        const port = await listen(
            http.createServer((_request, response) => {
                response.statusCode = 400;
                response.end('Client sent an HTTP request to an HTTPS server.');
            }),
        );

        expect(await answersHttp(port)).toBe(true);
    });

    it('is false when the port accepts the connection but resets it', async () => {
        const port = await listen(net.createServer((socket) => socket.resetAndDestroy()));

        expect(await answersHttp(port)).toBe(false);
    });

    it('is false when the port accepts the connection but never responds', async () => {
        const accepted: net.Socket[] = [];
        const port = await listen(net.createServer((socket) => accepted.push(socket)));

        expect(await answersHttp(port, '127.0.0.1', 200)).toBe(false);
        accepted.forEach((socket) => socket.destroy());
    });

    it('is false when nothing listens on the port', async () => {
        const port = await listen(net.createServer());
        await new Promise((resolve) => servers.pop()!.close(resolve));

        expect(await answersHttp(port)).toBe(false);
    });
});
