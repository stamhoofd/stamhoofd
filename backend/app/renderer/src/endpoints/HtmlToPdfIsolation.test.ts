import net, { type Socket } from 'node:net';
import type { HTTPRequest } from 'puppeteer';
import { BrowserPool } from '../classes/BrowserPool.js';
import { DestinationPolicy } from '../classes/DestinationPolicy.js';
import { RenderGuard } from '../classes/RenderGuard.js';
import { RenderProxy } from '../classes/RenderProxy.js';
import { pixel, startLocalServer, type LocalServer } from '../../tests/helpers/localServer.js';
import { HtmlToPdfEndpoint } from './HtmlToPdfEndpoint.js';

/** Treat the loopback test server as a public host, as if it were the files domain. */
function allowLoopbackAddress() {
    const policy = DestinationPolicy.shared;
    const isBlockedAddress = policy.isBlockedAddress.bind(policy);
    vi.spyOn(policy, 'isBlockedAddress').mockImplementation((ip, target) => ip !== '127.0.0.1' && isBlockedAddress(ip, target));
}

/**
 * Simulate a request filter with a bug: it lets every request through and approves its host
 * and port at the proxy, whatever the destination is. Only the proxy's own checks remain.
 */
function requestFilterLetsEverythingThrough() {
    vi.spyOn(RenderGuard.prototype as unknown as { blockReason: (request: HTTPRequest) => Promise<string | null> }, 'blockReason').mockImplementation(async function (this: { proxy: RenderProxy }, request) {
        const url = new URL(request.url());
        if (url.protocol === 'http:' || url.protocol === 'https:') {
            const port = url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port);
            (this.proxy as unknown as { approved: Set<string> }).approved.add(`${url.hostname.replace(/^\[(.*)\]$/, '$1')}:${port}`);
        }
        return null;
    });
}

/** Document HTML is written by organization administrators and must not reach internal services. */
describe('HTML to PDF network isolation', () => {
    const endpoint = new HtmlToPdfEndpoint();
    const options = () => ({ retryCount: 0, startDate: new Date() });
    let server: LocalServer;

    beforeEach(async () => {
        server = await startLocalServer((req, res) => {
            if (req.url === '/redirect.png') {
                res.statusCode = 302;
                res.setHeader('location', `http://localhost:${server.port}/internal.png`);
                res.end();
                return;
            }
            if (req.url === '/login.png') {
                res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="files"' });
                res.end('login required');
                return;
            }
            if (req.url?.endsWith('.png')) {
                res.setHeader('content-type', 'image/png');
                res.end(pixel);
                return;
            }
            if (req.url?.endsWith('.woff2')) {
                res.setHeader('access-control-allow-origin', '*');
                res.setHeader('content-type', 'font/woff2');
                res.end(Buffer.from('not a real font'));
                return;
            }
            if (req.url?.endsWith('.css')) {
                res.setHeader('content-type', 'text/css');
                res.end('body { color: red; }');
                return;
            }
            res.setHeader('content-type', 'text/html');
            res.end('<html><body><h1>INTERNALSECRET</h1></body></html>');
        });
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await server.close();
    });

    afterAll(async () => {
        await BrowserPool.closeAll();
    });

    test('does not request loopback frames, images, stylesheets or objects', async () => {
        const base = `http://127.0.0.1:${server.port}`;
        const html = `<html><head><link rel="stylesheet" href="${base}/style.css"></head><body>
            <iframe src="${base}/latest/meta-data" width="600" height="300"></iframe>
            <img src="${base}/image.png">
            <object data="${base}/object"></object>
            <embed src="${base}/embed">
            <p>Document</p>
        </body></html>`;

        const pdf = await endpoint.htmlToPdf(html, options());

        expect(pdf).not.toBeNull();
        expect(server.requests).toEqual([]);
    }, 60000);

    test.each([
        ['localhost name', (port: number) => `http://localhost:${port}/image.png`],
        ['decimal IPv4', (port: number) => `http://2130706433:${port}/image.png`],
        ['hexadecimal IPv4', (port: number) => `http://0x7f.1:${port}/image.png`],
        ['short IPv4', (port: number) => `http://127.1:${port}/image.png`],
        ['trailing dot', (port: number) => `http://localhost.:${port}/image.png`],
        ['IPv4-mapped IPv6', (port: number) => `http://[::ffff:127.0.0.1]:${port}/image.png`],
        ['unspecified address', (port: number) => `http://0.0.0.0:${port}/image.png`],
    ])('does not request an image from a %s host', async (_name, url) => {
        const pdf = await endpoint.htmlToPdf(`<html><body><img src="${url(server.port)}"><p>Document</p></body></html>`, options());

        expect(pdf).not.toBeNull();
        expect(server.requests).toEqual([]);
    }, 60000);

    test('loads images and stylesheets from an allowed host', async () => {
        allowLoopbackAddress();
        const base = `http://127.0.0.1:${server.port}`;
        const html = `<html><head><link rel="stylesheet" href="${base}/style.css">
            <style>@font-face { font-family: Remote; src: url(${base}/font.woff2); } p { font-family: Remote; }</style>
        </head><body><img src="${base}/image.png"><p>Text in a remote font</p></body></html>`;

        const pdf = await endpoint.htmlToPdf(html, options());

        expect(pdf).not.toBeNull();
        expect(server.requests.sort()).toEqual(['GET /font.woff2', 'GET /image.png', 'GET /style.css']);
    }, 60000);

    test('checks every redirect hop', async () => {
        allowLoopbackAddress();
        const html = `<html><body><img src="http://127.0.0.1:${server.port}/redirect.png"></body></html>`;

        const pdf = await endpoint.htmlToPdf(html, options());

        expect(pdf).not.toBeNull();
        // The first hop is allowed, the redirect target (a localhost name) is not.
        expect(server.requests).toEqual(['GET /redirect.png']);
    }, 60000);

    test('refuses remote frames, plugins and navigation even on an allowed host', async () => {
        allowLoopbackAddress();
        const base = `http://127.0.0.1:${server.port}`;
        const html = `<html><head><meta http-equiv="refresh" content="0;url=${base}/refresh"></head><body>
            <iframe src="${base}/frame"></iframe>
            <object data="${base}/object"></object>
            <embed src="${base}/embed">
            <img src="${base}/image.png">
        </body></html>`;

        await endpoint.htmlToPdf(html, options());

        expect(server.requests).toEqual(['GET /image.png']);
    }, 60000);

    test('the document policy blocks remote frames without the request filter', async () => {
        allowLoopbackAddress();
        requestFilterLetsEverythingThrough();
        const base = `http://127.0.0.1:${server.port}`;
        const html = `<html><body>
            <iframe src="${base}/frame"></iframe>
            <object data="${base}/object"></object>
            <img src="${base}/image.png">
        </body></html>`;

        const pdf = await endpoint.htmlToPdf(html, options());

        expect(pdf).not.toBeNull();
        expect(server.requests).toEqual(['GET /image.png']);
    }, 60000);

    test('the proxy refuses an internal address when the request filter lets everything through', async () => {
        requestFilterLetsEverythingThrough();
        const openSocket = vi.spyOn(RenderProxy.prototype as unknown as { openSocket: (address: string, port: number) => Socket }, 'openSocket');
        const approved: string[] = [];
        const connect = (RenderProxy.prototype as unknown as { connect: (hostname: string, target: { port: number }, abandoned: () => boolean) => Promise<unknown> }).connect;
        vi.spyOn(RenderProxy.prototype as unknown as { connect: typeof connect }, 'connect').mockImplementation(async function (this: RenderProxy, hostname, target, abandoned) {
            const result = await connect.call(this, hostname, target, abandoned);
            approved.push(`${hostname}:${target.port} ${typeof result === 'string' ? result : 'connected'}`);
            return result;
        });
        const html = `<html><head><link rel="stylesheet" href="http://127.0.0.1:${server.port}/style.css"></head><body>
            <img src="http://127.0.0.1:${server.port}/image.png"><img src="http://localhost:${server.port}/image.png"><img src="http://[::1]:${server.port}/image.png"><p>Document</p>
        </body></html>`;

        const pdf = await endpoint.htmlToPdf(html, options());

        expect(pdf).not.toBeNull();
        // The requests reached the proxy as approved, and its own address check refused them.
        expect(approved).toContain(`127.0.0.1:${server.port} internal_address`);
        expect(approved).toContain(`localhost:${server.port} internal_name`);
        expect(approved).toContain(`[::1]:${server.port} internal_address`);
        expect(approved.filter(entry => entry.includes(`:${server.port} `) && entry.endsWith('unapproved'))).toEqual([]);
        expect(openSocket).not.toHaveBeenCalled();
        expect(server.requests).toEqual([]);
    }, 60000);

    test('an origin that never answers only fails its own image', async () => {
        allowLoopbackAddress();
        vi.spyOn(RenderProxy, 'RESPONSE_TIMEOUT_MS', 'get').mockReturnValue(500);
        vi.spyOn(RenderProxy.prototype as unknown as { isTunnelPort: () => boolean }, 'isTunnelPort').mockReturnValue(true);
        const accepted: Socket[] = [];
        const silent = net.createServer((socket) => {
            accepted.push(socket);
            socket.on('error', () => {});
        });
        await new Promise<void>(resolve => silent.listen(0, '127.0.0.1', resolve));
        const port = (silent.address() as net.AddressInfo).port;
        const started = Date.now();

        try {
            const html = `<html><body><img src="http://127.0.0.1:${port}/plain.png"><img src="https://127.0.0.1:${port}/tunnel.png"><img src="http://127.0.0.1:${server.port}/image.png"><p>Document</p></body></html>`;
            const pdf = await endpoint.htmlToPdf(html, options());

            expect(pdf).not.toBeNull();
            expect(server.requests).toEqual(['GET /image.png']);
            // Well before the render's own 30 second timeout.
            expect(Date.now() - started).toBeLessThan(15_000);
        } finally {
            accepted.forEach(socket => socket.destroy());
            silent.close();
        }
    }, 60000);

    test('a name that resolves to an internal address later is never contacted there', async () => {
        // Rebinding: public on the first lookup, loopback afterwards. The proxy keeps the first answer.
        const resolve = vi.spyOn(DestinationPolicy.shared, 'resolve').mockResolvedValueOnce(['93.184.216.34']).mockResolvedValue(['127.0.0.1']);
        const opened: string[] = [];
        vi.spyOn(RenderProxy.prototype as unknown as { openSocket: (address: string, port: number) => Socket }, 'openSocket').mockImplementation((address, port) => {
            opened.push(address);
            return net.connect({ host: '127.0.0.1', port });
        });
        const base = `http://rebind.example.com:${server.port}`;
        const html = `<html><body><img src="${base}/image.png"><img src="${base}/second.png"><p>Document</p></body></html>`;

        const pdf = await endpoint.htmlToPdf(html, options());

        expect(pdf).not.toBeNull();
        expect(resolve).toHaveBeenCalledOnce();
        expect(opened.length).toBeGreaterThan(0);
        expect(new Set(opened)).toEqual(new Set(['93.184.216.34']));
    }, 60000);

    test('does not look up more hosts than the limit for one document', async () => {
        const resolve = vi.spyOn(DestinationPolicy.shared, 'resolve').mockRejectedValue(new Error('ENOTFOUND'));
        const images = Array.from({ length: RenderProxy.MAX_HOSTS + 30 }, (_, i) => `<img src="http://host${i}.example.com/image.png">`).join('');

        const pdf = await endpoint.htmlToPdf(`<html><body>${images}<p>Document</p></body></html>`, options());

        expect(pdf).not.toBeNull();
        expect(resolve).toHaveBeenCalledTimes(RenderProxy.MAX_HOSTS);
    }, 60000);

    test('an image behind a login prompt only fails that image, and gets no credentials', async () => {
        allowLoopbackAddress();
        const html = `<html><body><img src="http://127.0.0.1:${server.port}/login.png"><img src="http://127.0.0.1:${server.port}/image.png"><p>Document</p></body></html>`;

        const pdf = await endpoint.htmlToPdf(html, options());

        expect(pdf).not.toBeNull();
        expect(server.requests.sort()).toEqual(['GET /image.png', 'GET /login.png']);
        expect(server.headers.get('/login.png')?.authorization ?? 'Basic Og==').toBe('Basic Og==');
        expect(server.headers.get('/login.png')?.['proxy-authorization']).toBeUndefined();
    }, 60000);

    test('keeps data: images and srcdoc frames working', async () => {
        const html = `<html><body>
            <img src="data:image/png;base64,${pixel.toString('base64')}">
            <iframe srcdoc="<p>Inline frame</p>"></iframe>
        </body></html>`;

        const pdf = await endpoint.htmlToPdf(html, options());

        expect(pdf).not.toBeNull();
        expect(Buffer.from(pdf!).subarray(0, 5).toString()).toBe('%PDF-');
    }, 60000);
});
