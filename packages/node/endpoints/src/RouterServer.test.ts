import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import type { DecodedRequest } from './DecodedRequest.js';
import { Endpoint } from './Endpoint.js';
import type { Request } from './Request.js';
import { Response } from './Response.js';
import { Router } from './Router.js';
import { RouterServer } from './RouterServer.js';

class PrerenderLikeEndpoint extends Endpoint<Record<string, never>, undefined, undefined, string> {
    calls = 0;

    protected doesMatch(request: Request): [true, Record<string, never>] | [false] {
        const params = Endpoint.parseParameters(request.url, '/prerender', {});
        return params ? [true, params as Record<string, never>] : [false];
    }

    async handle(
        _request: DecodedRequest<Record<string, never>, undefined, undefined>,
    ): Promise<Response<string>> {
        this.calls++;
        return new Response('rendered');
    }
}

/** Send a raw request line, which an HTTP client library would not let through. */
async function send(port: number, requestLine: string): Promise<string> {
    return await new Promise((resolve, reject) => {
        const socket = net.connect({ host: '127.0.0.1', port });
        let text = '';
        socket.on('data', (chunk) => (text += String(chunk)));
        socket.on('close', () => resolve(text.split('\r\n')[0] ?? ''));
        socket.on('error', reject);
        socket.write(
            `${requestLine} HTTP/1.1\r\nHost: renderer.example\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`,
        );
    });
}

describe('RouterServer request targets', () => {
    const endpoint = new PrerenderLikeEndpoint();
    const router = new Router();
    router.endpoints.push(endpoint);
    const routerServer = new RouterServer(router);
    const server = http.createServer((req, res) => void routerServer.requestListener(req, res));
    let port = 0;

    beforeAll(async () => {
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        port = (server.address() as AddressInfo).port;
    });

    beforeEach(() => {
        endpoint.calls = 0;
    });

    afterAll(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    test('routes an origin-form target', async () => {
        expect(await send(port, 'POST /v1/prerender?url=https://shop.example/')).toBe(
            'HTTP/1.1 200 OK',
        );
        expect(endpoint.calls).toBe(1);
    });

    test.each([
        [
            'an opaque target that a proxy does not read as a path',
            'POST a:/v1/prerender?url=https://shop.example/',
        ],
        ['an opaque target with an authority', 'POST a://x/v1/prerender?url=https://shop.example/'],
        [
            'an opaque target with a nested URL',
            'POST a:http://x/v1/prerender?url=https://shop.example/',
        ],
        [
            'an absolute-form target',
            'POST http://renderer.example/v1/prerender?url=https://shop.example/',
        ],
        ['an absolute-form target on another host', 'POST https://other.example/v1/prerender'],
        ['an authority-form target', 'POST renderer.example:443'],
        ['an asterisk target', 'OPTIONS *'],
        ['a target without a leading slash', 'POST v1/prerender'],
    ])('rejects %s with 400 before routing', async (_name, requestLine) => {
        expect(await send(port, requestLine)).toBe('HTTP/1.1 400 Bad Request');
        expect(endpoint.calls).toBe(0);
    });

    test('still answers unknown paths with 404', async () => {
        expect(await send(port, 'GET /v1/unknown')).toBe('HTTP/1.1 404 Not Found');
    });
});
