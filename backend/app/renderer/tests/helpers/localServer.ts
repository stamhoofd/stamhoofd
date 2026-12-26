import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export type LocalServer = {
    port: number;
    /** Every request received, as "METHOD path". */
    requests: string[];
    /** Request headers per path, from the last request for that path. */
    headers: Map<string, IncomingMessage['headers']>;
    close: () => Promise<void>;
};

/** Starts an HTTP server on loopback that stands in for an internal or (when the test allows it) public host. */
export async function startLocalServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<LocalServer> {
    const requests: string[] = [];
    const headers = new Map<string, IncomingMessage['headers']>();
    const server = createServer((req, res) => {
        requests.push(`${req.method} ${req.url}`);
        headers.set(req.url ?? '', req.headers);
        handler(req, res);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    return {
        port: (server.address() as AddressInfo).port,
        requests,
        headers,
        close: async () => {
            server.closeAllConnections();
            await new Promise(resolve => server.close(resolve));
        },
    };
}

/** A 1x1 transparent PNG. */
export const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
