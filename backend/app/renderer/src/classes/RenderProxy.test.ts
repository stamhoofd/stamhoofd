import { logs, type LogRecord } from '@opentelemetry/api';
import type { Resolver } from 'node:dns/promises';
import http from 'node:http';
import net, { type AddressInfo, type Server, type Socket } from 'node:net';
import { startLocalServer, type LocalServer } from '../../tests/helpers/localServer.js';
import { DestinationPolicy } from './DestinationPolicy.js';
import { RenderProxy } from './RenderProxy.js';

/**
 * The reasons of the 'Render resource failed' logs of the proxy. The provider is set once for the whole file:
 * the logger of the proxy stops following the global provider after logs.disable().
 */
const failed: string[] = [];

beforeAll(() => {
    logs.setGlobalLoggerProvider({
        getLogger: () => ({
            emit: (record: LogRecord) => {
                if (record.body === 'Render resource failed') {
                    failed.push(String(record.attributes?.reason));
                }
            },
            enabled: () => true,
        }),
    });
});

beforeEach(() => {
    failed.length = 0;
});

afterAll(() => logs.disable());

type ProxyResponse = { status: number; body: string };
type Internals = {
    openSocket: (address: string, port: number) => Socket;
    isTunnelPort: (port: number) => boolean;
    approved: Set<string>;
    sockets: Set<unknown>;
};
const internals = (proxy: RenderProxy) => proxy as unknown as Internals;

/** Send a plain http request through a proxy, the way Chromium does (absolute-form request line). */
async function proxyGet(proxy: RenderProxy, url: string, method = 'GET', body?: string): Promise<ProxyResponse> {
    const proxyUrl = new URL(proxy.url);
    return await new Promise((resolve, reject) => {
        const request = http.request({
            host: proxyUrl.hostname,
            port: proxyUrl.port,
            method,
            path: url,
            headers: { host: new URL(url).host },
            agent: false,
        }, (response) => {
            let text = '';
            response.on('data', chunk => text += String(chunk));
            response.on('end', () => resolve({ status: response.statusCode ?? 0, body: text }));
            response.on('error', reject);
        });
        request.on('error', reject);
        request.end(body);
    });
}

/** Write raw bytes to a proxy and collect what comes back until it closes or `waitMs` passes. */
async function proxyRaw(proxy: RenderProxy, data: string, waitMs = 3000): Promise<{ text: string; closed: boolean; elapsed: number; socket: Socket }> {
    const proxyUrl = new URL(proxy.url);
    const started = Date.now();
    const socket = net.connect({ host: proxyUrl.hostname, port: Number(proxyUrl.port) });
    socket.on('error', () => {});
    let text = '';
    socket.on('data', chunk => text += String(chunk));
    socket.write(data);
    const closed = await new Promise<boolean>((resolve) => {
        socket.once('close', () => resolve(true));
        setTimeout(() => resolve(false), waitMs);
    });
    return { text, closed, elapsed: Date.now() - started, socket };
}

/** Ask a proxy for a tunnel and return its status. */
async function proxyConnect(proxy: RenderProxy, target: string): Promise<{ status: number; socket: Socket }> {
    const proxyUrl = new URL(proxy.url);
    const socket = net.connect({ host: proxyUrl.hostname, port: Number(proxyUrl.port) });
    socket.on('error', () => {});
    socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
    return await new Promise((resolve, reject) => {
        socket.once('close', () => reject(new Error('closed without a reply')));
        socket.once('data', data => resolve({ status: Number(String(data).split(' ')[1]), socket }));
    });
}

/** A policy that treats the loopback test server as a public host. */
function loopbackAllowingPolicy(): DestinationPolicy {
    const policy = new DestinationPolicy();
    const isBlockedAddress = policy.isBlockedAddress.bind(policy);
    vi.spyOn(policy, 'isBlockedAddress').mockImplementation((ip, target) => ip !== '127.0.0.1' && isBlockedAddress(ip, target));
    return policy;
}

/** An origin that answers every connection with fixed bytes, or does what `behave` says. */
async function rawOrigin(behave: string | ((socket: Socket) => void)): Promise<{ port: number; connections: Socket[]; close: () => Promise<void> }> {
    const connections: Socket[] = [];
    const server: Server = net.createServer((socket) => {
        connections.push(socket);
        socket.on('error', () => {});
        socket.once('data', () => {
            if (typeof behave === 'string') {
                socket.end(Buffer.from(behave, 'latin1'));
            } else {
                behave(socket);
            }
        });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    return {
        port: (server.address() as AddressInfo).port,
        connections,
        close: async () => {
            connections.forEach(socket => socket.destroy());
            await new Promise(resolve => server.close(resolve));
        },
    };
}

describe('RenderProxy', () => {
    let server: LocalServer;
    const proxies: RenderProxy[] = [];
    const cleanup: (() => Promise<void> | void)[] = [];
    const listen = async (policy: DestinationPolicy) => {
        const proxy = await RenderProxy.listen(policy);
        proxies.push(proxy);
        return proxy;
    };
    /** A proxy for the loopback test server whose request filter approved `urls`. */
    const listenFor = async (...urls: string[]) => {
        const proxy = await listen(loopbackAllowingPolicy());
        for (const url of urls) {
            expect(await proxy.checkUrl(url)).toBeNull();
        }
        return proxy;
    };

    beforeEach(async () => {
        server = await startLocalServer((req, res) => {
            let body = '';
            req.on('data', chunk => body += String(chunk));
            req.on('end', () => res.end(`hello ${req.method} ${req.url} ${body}`));
        });
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await Promise.all(proxies.splice(0).map(proxy => proxy.close()));
        for (const task of cleanup.splice(0)) {
            await task();
        }
        await server.close();
    });

    describe('forwarding', () => {
        test('forwards a plain http request to an approved host over the checked connection', async () => {
            const base = `http://127.0.0.1:${server.port}`;
            const proxy = await listenFor(base);

            const response = await proxyGet(proxy, `${base}/asset?x=1`);
            const post = await proxyGet(proxy, `${base}/form`, 'POST', 'payload');

            expect(response).toEqual({ status: 200, body: 'hello GET /asset?x=1 ' });
            expect(post).toEqual({ status: 200, body: 'hello POST /form payload' });
            expect(server.requests).toEqual(['GET /asset?x=1', 'POST /form']);
            expect(proxy.connectedAddresses('127.0.0.1', server.port)).toEqual(['127.0.0.1']);
        });

        test('does not forward hop-by-hop headers in either direction', async () => {
            const origin = await rawOrigin('HTTP/1.1 200 OK\r\nConnection: close, X-Per-Hop\r\nX-Per-Hop: 1\r\nKeep-Alive: timeout=5\r\nProxy-Authenticate: Basic\r\nUpgrade: h2c\r\nX-Kept: yes\r\nContent-Length: 2\r\n\r\nhi');
            cleanup.push(origin.close);
            const proxy = await listenFor(`http://127.0.0.1:${origin.port}`);

            const reply = await proxyRaw(proxy, `GET http://127.0.0.1:${origin.port}/x HTTP/1.1\r\nHost: 127.0.0.1:${origin.port}\r\nProxy-Authorization: Basic c2VjcmV0\r\nProxy-Connection: keep-alive\r\nConnection: close, X-Client-Hop\r\nX-Client-Hop: 1\r\nX-Sent: yes\r\n\r\n`);

            const headers = reply.text.split('\r\n\r\n')[0]!.toLowerCase();
            expect(reply.text.startsWith('HTTP/1.1 200 OK')).toBe(true);
            expect(headers).toContain('x-kept: yes');
            for (const name of ['x-per-hop', 'keep-alive:', 'proxy-authenticate', 'upgrade:']) {
                expect(headers).not.toContain(name);
            }

            const base = `http://127.0.0.1:${server.port}`;
            expect(await proxy.checkUrl(base)).toBeNull();
            await proxyRaw(proxy, `GET ${base}/h HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\nProxy-Authorization: Basic c2VjcmV0\r\nConnection: close, X-Client-Hop\r\nX-Client-Hop: 1\r\nX-Sent: yes\r\n\r\n`, 1500);
            const sent = server.headers.get('/h') ?? {};
            expect(sent['x-sent']).toBe('yes');
            expect(sent['proxy-authorization']).toBeUndefined();
            expect(sent['x-client-hop']).toBeUndefined();
        });

        test('sets the Host header from the checked target, not from the client', async () => {
            const base = `http://127.0.0.1:${server.port}`;
            const proxy = await listenFor(base);

            const reply = await proxyRaw(proxy, `GET ${base}/host HTTP/1.1\r\nHost: internal.example\r\nHost: other.example\r\nConnection: close\r\n\r\n`);

            expect(reply.text).toMatch(/^HTTP\/1\.1 200 /);
            expect(server.headers.get('/host')?.host).toBe(`127.0.0.1:${server.port}`);
        });

        test('rejects a body on GET and HEAD, and keeps a Content-Length that Connection names', async () => {
            const base = `http://127.0.0.1:${server.port}`;
            const proxy = await listenFor(base);

            const get = await proxyRaw(proxy, `GET ${base}/get HTTP/1.1\r\nHost: x\r\nContent-Length: 4\r\nConnection: close\r\n\r\nbody`);
            const head = await proxyRaw(proxy, `HEAD ${base}/head HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n4\r\nbody\r\n0\r\n\r\n`);
            const post = await proxyRaw(proxy, `POST ${base}/post HTTP/1.1\r\nHost: x\r\nContent-Length: 4\r\nConnection: close, Content-Length\r\n\r\nbody`);

            expect(get.text).toMatch(/^HTTP\/1\.1 400 /);
            expect(head.text).toMatch(/^HTTP\/1\.1 400 /);
            expect(post.text).toContain('hello POST /post body');
            expect(server.requests).toEqual(['POST /post']);
            expect(server.headers.get('/post')?.['content-length']).toBe('4');
        });

        test('delivers the whole response through a tunnel when the origin closes and the reader is slow', async () => {
            let size = 0;
            const origin = await rawOrigin(socket => socket.end(Buffer.alloc(size, 'a')));
            cleanup.push(origin.close);
            const proxy = await listenFor(`https://127.0.0.1:${origin.port}`);
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);
            const proxyUrl = new URL(proxy.url);
            const missing: number[] = [];

            // The end of a response was lost in a few percent of runs, so repeat with varying sizes.
            for (let run = 0; run < 80; run++) {
                size = 300_000 + Math.floor(Math.random() * 900_000);
                const socket = net.connect({ host: proxyUrl.hostname, port: Number(proxyUrl.port), highWaterMark: 1024 } as net.NetConnectOpts);
                socket.on('error', () => {});
                socket.write(`CONNECT 127.0.0.1:${origin.port} HTTP/1.1\r\nHost: x\r\n\r\n`);
                await new Promise(resolve => socket.once('data', resolve));
                socket.pause();
                let received = 0;
                socket.on('data', (chunk: Buffer) => {
                    received += chunk.length;
                    // A reader that falls behind now and then.
                    if (Math.random() < 0.02) {
                        socket.pause();
                        setTimeout(() => socket.resume(), 3);
                    }
                });
                socket.write('go');
                socket.pause();
                setTimeout(() => socket.resume(), 60);
                await new Promise(resolve => socket.once('close', resolve));
                if (received !== size) {
                    missing.push(size - received);
                }
            }

            expect(missing).toEqual([]);
        }, 120000);

        test('delivers the whole request through a tunnel when the client closes and the origin is slow', async () => {
            const body = Buffer.alloc(4 * 1024 * 1024, 'b');
            let received = 0;
            let finished!: () => void;
            const done = new Promise<void>(resolve => finished = resolve);
            const origin = net.createServer((socket) => {
                socket.on('error', () => {});
                socket.on('data', (chunk: Buffer) => {
                    received += chunk.length;
                    // An origin that keeps falling behind.
                    socket.pause();
                    setTimeout(() => socket.resume(), 5);
                });
                socket.on('close', finished);
            });
            await new Promise<void>(resolve => origin.listen(0, '127.0.0.1', resolve));
            cleanup.push(() => new Promise<void>(resolve => origin.close(() => resolve())));
            const port = (origin.address() as AddressInfo).port;
            const proxy = await listenFor(`https://127.0.0.1:${port}`);
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);

            const { socket } = await proxyConnect(proxy, `127.0.0.1:${port}`);
            socket.end(body);
            await done;

            expect(received).toBe(body.length);
        }, 60000);

        test('gives up on a tunnel whose origin never sends a byte', async () => {
            const origin = await rawOrigin(() => {});
            cleanup.push(origin.close);
            vi.spyOn(RenderProxy, 'RESPONSE_TIMEOUT_MS', 'get').mockReturnValue(200);
            const proxy = await listenFor(`https://127.0.0.1:${origin.port}`);
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);

            const started = Date.now();
            const { status, socket } = await proxyConnect(proxy, `127.0.0.1:${origin.port}`);
            socket.write('hello');
            await new Promise(resolve => socket.once('close', resolve));

            expect(status).toBe(200);
            expect(Date.now() - started).toBeGreaterThanOrEqual(150);
            expect(Date.now() - started).toBeLessThan(2000);
            expect(failed).toEqual(['no_response']);
        });

        test('keeps a tunnel open while the origin is slow after its first byte', async () => {
            const origin = await rawOrigin((socket) => {
                socket.write('first');
                setTimeout(() => socket.end('last'), 600);
            });
            cleanup.push(origin.close);
            vi.spyOn(RenderProxy, 'RESPONSE_TIMEOUT_MS', 'get').mockReturnValue(200);
            const proxy = await listenFor(`https://127.0.0.1:${origin.port}`);
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);

            const { socket } = await proxyConnect(proxy, `127.0.0.1:${origin.port}`);
            let text = '';
            socket.on('data', chunk => text += String(chunk));
            socket.write('hello');
            await new Promise(resolve => socket.once('close', resolve));

            expect(text).toBe('firstlast');
        });

        test('tunnels a CONNECT to an approved host', async () => {
            const proxy = await listenFor(`https://127.0.0.1:${server.port}`);
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);

            const { status, socket } = await proxyConnect(proxy, `127.0.0.1:${server.port}`);
            socket.write('GET /tunnel HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
            const reply = await new Promise<string>((resolve) => {
                let text = '';
                socket.on('data', chunk => text += String(chunk));
                socket.on('close', () => resolve(text));
            });

            expect(status).toBe(200);
            expect(reply).toContain('hello GET /tunnel');
        });

        test('only opens tunnels to ports 443 and 80', async () => {
            const policy = new DestinationPolicy();
            const proxy = await listen(policy);
            const opened: string[] = [];
            vi.spyOn(internals(proxy), 'openSocket').mockImplementation((address, port) => {
                opened.push(`${address}:${port}`);
                return net.connect({ host: '127.0.0.1', port: server.port });
            });
            for (const url of ['https://8.8.8.8/', 'http://8.8.8.8/', 'https://8.8.8.8:8443/', 'https://8.8.8.8:22/']) {
                expect(await proxy.checkUrl(url)).toBeNull();
            }

            const statuses: number[] = [];
            for (const port of [443, 80, 8443, 22]) {
                const tunnel = await proxyConnect(proxy, `8.8.8.8:${port}`);
                statuses.push(tunnel.status);
                tunnel.socket.destroy();
            }

            expect(statuses).toEqual([200, 200, 403, 403]);
            expect(opened).toEqual(['8.8.8.8:443', '8.8.8.8:80']);
        });
    });

    describe('destinations', () => {
        test('refuses a host the request filter did not approve', async () => {
            const base = `http://127.0.0.1:${server.port}`;
            const proxy = await listen(loopbackAllowingPolicy());
            const openSocket = vi.spyOn(internals(proxy), 'openSocket');
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);

            const tunnel = await proxyConnect(proxy, `127.0.0.1:${server.port}`);
            tunnel.socket.destroy();

            expect((await proxyGet(proxy, `${base}/asset`)).status).toBe(403);
            expect(tunnel.status).toBe(403);
            expect(openSocket).not.toHaveBeenCalled();

            // Approval is per host and port.
            expect(await proxy.checkUrl('http://127.0.0.1:9/')).toBeNull();
            expect((await proxyGet(proxy, `${base}/asset`)).status).toBe(403);
            expect(server.requests).toEqual([]);
        });

        test.each([
            '127.0.0.1', 'localhost', '2130706433', '0x7f.1', '127.1', '[::1]', '[::ffff:127.0.0.1]', '0.0.0.0', '169.254.169.254', '10.0.0.5', 'metadata.google.internal',
        ])('refuses to connect to %s, also when it was approved by mistake', async (host) => {
            const policy = new DestinationPolicy();
            const resolve = vi.spyOn(policy, 'resolve');
            const proxy = await listen(policy);
            const openSocket = vi.spyOn(internals(proxy), 'openSocket');
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);

            // The request filter refuses it and does not approve it.
            expect(await proxy.checkUrl(`http://${host}:${server.port}/secret`)).not.toBeNull();
            // Simulate a request filter with a bug: the proxy checks the destination itself.
            const normalized = new URL(`http://${host}:${server.port}`).hostname.replace(/^\[(.*)\]$/, '$1');
            internals(proxy).approved.add(`${normalized}:${server.port}`);

            const tunnel = await proxyConnect(proxy, `${host}:${server.port}`);
            const plain = await proxyGet(proxy, `http://${host}:${server.port}/secret`);
            tunnel.socket.destroy();

            expect(tunnel.status).toBe(403);
            expect(plain.status).toBe(403);
            expect(openSocket).not.toHaveBeenCalled();
            expect(resolve).not.toHaveBeenCalled();
            expect(server.requests).toEqual([]);
        });

        test('connects to the address it checked, also when the name resolves differently later', async () => {
            const policy = new DestinationPolicy();
            // A rebinding name: public on the first lookup, internal on every later one.
            const resolve = vi.spyOn(policy, 'resolve').mockResolvedValueOnce(['93.184.216.34']).mockResolvedValue(['127.0.0.1']);
            const proxy = await listen(policy);
            const opened: string[] = [];
            vi.spyOn(internals(proxy), 'openSocket').mockImplementation((address, port) => {
                opened.push(address);
                return net.connect({ host: '127.0.0.1', port });
            });
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);
            const base = `http://rebind.example.com:${server.port}`;
            expect(await proxy.checkUrl(base)).toBeNull();

            const first = await proxyGet(proxy, `${base}/one`);
            const second = await proxyGet(proxy, `${base}/two`);
            const tunnel = await proxyConnect(proxy, `rebind.example.com:${server.port}`);
            tunnel.socket.destroy();

            expect([first.status, second.status, tunnel.status]).toEqual([200, 200, 200]);
            expect(opened).toEqual(['93.184.216.34', '93.184.216.34', '93.184.216.34']);
            expect(resolve).toHaveBeenCalledOnce();
            expect(proxy.connectedAddresses('rebind.example.com', server.port)).toEqual(['93.184.216.34']);
        });

        test('refuses a name when one of its addresses is internal', async () => {
            const policy = new DestinationPolicy();
            vi.spyOn(policy, 'resolve').mockResolvedValue(['93.184.216.34', '10.0.0.5']);
            const proxy = await listen(policy);
            const openSocket = vi.spyOn(internals(proxy), 'openSocket');
            internals(proxy).approved.add('mixed.example.com:80');

            expect(await proxy.checkUrl('http://mixed.example.com/')).toBe('internal_address');
            expect((await proxyGet(proxy, 'http://mixed.example.com/')).status).toBe(403);
            expect(openSocket).not.toHaveBeenCalled();
        });

        test('our own servers are only exempt for a tunnel to port 443', async () => {
            const policy = new DestinationPolicy(address => address === '10.0.0.4');
            const proxy = await listen(policy);
            const opened: string[] = [];
            vi.spyOn(internals(proxy), 'openSocket').mockImplementation((address, port) => {
                opened.push(`${address}:${port}`);
                return net.connect({ host: '127.0.0.1', port: server.port });
            });
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);
            for (const port of [443, 80, 3306, 9091]) {
                internals(proxy).approved.add(`10.0.0.4:${port}`);
            }

            const https = await proxyConnect(proxy, '10.0.0.4:443');
            const websocket = await proxyConnect(proxy, '10.0.0.4:80');
            const mysql = await proxyConnect(proxy, '10.0.0.4:3306');
            const api = await proxyConnect(proxy, '10.0.0.4:9091');
            const plain = await proxyGet(proxy, 'http://10.0.0.4/');
            const plain443 = await proxyGet(proxy, 'http://10.0.0.4:443/');
            for (const tunnel of [https, websocket, mysql, api]) {
                tunnel.socket.destroy();
            }

            expect(https.status).toBe(200);
            expect([websocket.status, mysql.status, api.status, plain.status, plain443.status]).toEqual([403, 403, 403, 403, 403]);
            expect(opened).toEqual(['10.0.0.4:443']);
        });

        test('one render cannot use the proxy of another', async () => {
            const base = `http://127.0.0.1:${server.port}`;
            const first = await listenFor(base);
            // Same policy, so only the missing approval stands between the second proxy and the host.
            const second = await listen(loopbackAllowingPolicy());
            const strict = await listen(new DestinationPolicy());

            // What the first render approved means nothing to the second proxy.
            expect((await proxyGet(second, `${base}/asset`)).status).toBe(403);
            expect(server.requests).toEqual([]);
            // A page cannot reach another render's proxy either: it is on loopback.
            expect(await strict.checkUrl(`${first.url}/`)).toBe('internal_address');
            expect((await proxyGet(first, `${base}/asset`)).status).toBe(200);
            // Once its own filter approves the host, the second render is served too.
            expect(await second.checkUrl(base)).toBeNull();
            expect((await proxyGet(second, `${base}/asset`)).status).toBe(200);
        });

        test('only listens on loopback', async () => {
            const proxy = await listen(new DestinationPolicy());

            expect((proxy as unknown as { server: http.Server }).server.address()).toMatchObject({ address: '127.0.0.1', family: 'IPv4' });
        });

        test('tries IPv4 first and gives up on an address that does not answer', async () => {
            const policy = new DestinationPolicy();
            vi.spyOn(policy, 'resolve').mockResolvedValue(['2606:4700::1', '93.184.216.34', '93.184.216.35']);
            const proxy = await listen(policy);
            const timeout = vi.spyOn(RenderProxy, 'CONNECT_TIMEOUT_MS', 'get').mockReturnValue(150);
            const opened: string[] = [];
            vi.spyOn(internals(proxy), 'openSocket').mockImplementation((address, port) => {
                opened.push(address);
                if (address === '93.184.216.34') {
                    // A black hole: the connection attempt never completes.
                    return new net.Socket();
                }
                return net.connect({ host: '127.0.0.1', port });
            });
            const base = `http://slow.example.com:${server.port}`;
            expect(await proxy.checkUrl(base)).toBeNull();

            const started = Date.now();
            const response = await proxyGet(proxy, `${base}/asset`);

            expect(response.status).toBe(200);
            expect(opened).toEqual(['93.184.216.34', '93.184.216.35']);
            expect(Date.now() - started).toBeLessThan(2000);
            expect(proxy.connectedAddresses('slow.example.com', server.port)).toEqual(['93.184.216.35']);
            timeout.mockRestore();
        });
    });

    describe('broken origins never crash or hang the proxy', () => {
        const origins: Record<string, string | ((socket: Socket) => void)> = {
            'a status code below 100': 'HTTP/1.1 099 Weird\r\nContent-Length: 2\r\n\r\nhi',
            'a control character in the reason phrase': 'HTTP/1.1 200 O\x01K\r\nContent-Length: 2\r\n\r\nhi',
            'a Trailer header with a Content-Length': 'HTTP/1.1 200 OK\r\nTrailer: X-Foo\r\nContent-Length: 2\r\n\r\nhi',
            'a control character in a header value': 'HTTP/1.1 200 OK\r\nX-A: a\x01b\r\nContent-Length: 2\r\n\r\nhi',
            'both Content-Length and Transfer-Encoding': 'HTTP/1.1 200 OK\r\nContent-Length: 2\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nhi\r\n0\r\n\r\n',
            'a 101 response': 'HTTP/1.1 101 Switching\r\nUpgrade: x\r\nConnection: upgrade\r\n\r\n',
            'a body shorter than its Content-Length': 'HTTP/1.1 200 OK\r\nContent-Length: 200\r\n\r\nhi',
            'garbage instead of HTTP': 'garbage\r\n\r\n',
            'a response without headers or length': 'HTTP/1.0 200\r\n\r\nbody',
            'an oversized header': `HTTP/1.1 200 OK\r\nX-Big: ${'a'.repeat(200_000)}\r\nContent-Length: 2\r\n\r\nhi`,
            'a reset before any response': socket => socket.resetAndDestroy(),
            'a reset in the middle of the body': (socket) => {
                socket.write('HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\npartial');
                setTimeout(() => socket.resetAndDestroy(), 50);
            },
            'an immediate close': socket => socket.destroy(),
        };

        test.each(Object.keys(origins))('origin sends %s', async (name) => {
            const uncaught: unknown[] = [];
            const onUncaught = (error: unknown) => uncaught.push(error);
            process.on('uncaughtException', onUncaught);
            const origin = await rawOrigin(origins[name]!);
            cleanup.push(origin.close);
            cleanup.push(() => void process.off('uncaughtException', onUncaught));
            const proxy = await listenFor(`http://127.0.0.1:${origin.port}`);

            const reply = await proxyRaw(proxy, `GET http://127.0.0.1:${origin.port}/x HTTP/1.1\r\nHost: 127.0.0.1:${origin.port}\r\nConnection: close\r\n\r\n`);

            // The client always gets an end: a reply or a closed connection, well before a render timeout.
            expect(reply.closed).toBe(true);
            expect(reply.elapsed).toBeLessThan(2500);
            expect(uncaught).toEqual([]);
            if (reply.text !== '') {
                expect(reply.text).toMatch(/^HTTP\/1\.1 (200|502) /);
            }
            // The proxy still works for the next request.
            expect(await proxy.checkUrl(`http://127.0.0.1:${server.port}`)).toBeNull();
            expect((await proxyGet(proxy, `http://127.0.0.1:${server.port}/next`)).status).toBe(200);
        });

        test('does not forward the reason phrase', async () => {
            const origin = await rawOrigin('HTTP/1.1 200 Evil Reason\r\nX-Good: 1\r\nContent-Length: 2\r\n\r\nhi');
            cleanup.push(origin.close);
            const proxy = await listenFor(`http://127.0.0.1:${origin.port}`);

            const reply = await proxyRaw(proxy, `GET http://127.0.0.1:${origin.port}/x HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);

            expect(reply.text.startsWith('HTTP/1.1 200 OK\r\n')).toBe(true);
            expect(reply.text).toContain('X-Good: 1');
            expect(reply.text).not.toContain('Evil');
            expect(reply.text.endsWith('hi')).toBe(true);
        });

        test('ends the response at once when the origin stops in the middle of the body', async () => {
            const origin = await rawOrigin('HTTP/1.1 200 OK\r\nContent-Length: 200\r\n\r\nhi');
            cleanup.push(origin.close);
            const proxy = await listenFor(`http://127.0.0.1:${origin.port}`);

            const reply = await proxyRaw(proxy, `GET http://127.0.0.1:${origin.port}/x HTTP/1.1\r\nHost: x\r\n\r\n`);

            expect(reply.closed).toBe(true);
            expect(reply.elapsed).toBeLessThan(1500);
        });

        test('answers 502 to a 101 response and refuses upgrade requests', async () => {
            const origin = await rawOrigin('HTTP/1.1 101 Switching\r\nUpgrade: x\r\nConnection: upgrade\r\n\r\n');
            cleanup.push(origin.close);
            const base = `http://127.0.0.1:${origin.port}`;
            const proxy = await listenFor(base);

            const switched = await proxyRaw(proxy, `GET ${base}/x HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
            const upgrade = await proxyRaw(proxy, `GET ${base}/x HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`);

            expect(switched.text).toMatch(/^HTTP\/1\.1 502 /);
            expect(switched.elapsed).toBeLessThan(1500);
            expect(upgrade.closed).toBe(true);
            expect(upgrade.text).not.toContain(' 101 ');
            expect(origin.connections).toHaveLength(1);
        });

        test('answers 504 when the origin never answers', async () => {
            const origin = await rawOrigin(() => {});
            cleanup.push(origin.close);
            vi.spyOn(RenderProxy, 'RESPONSE_TIMEOUT_MS', 'get').mockReturnValue(200);
            const proxy = await listenFor(`http://127.0.0.1:${origin.port}`);

            const reply = await proxyRaw(proxy, `GET http://127.0.0.1:${origin.port}/x HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);

            expect(reply.text).toMatch(/^HTTP\/1\.1 504 /);
            expect(reply.elapsed).toBeLessThan(2000);
            expect(failed).toEqual(['no_response']);
        });

        test('logs an origin that refuses the connection', async () => {
            const origin = await rawOrigin(() => {});
            const proxy = await listenFor(`http://127.0.0.1:${origin.port}`);
            await origin.close();

            const reply = await proxyRaw(proxy, `GET http://127.0.0.1:${origin.port}/x HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);

            expect(reply.text).not.toMatch(/^HTTP\/1\.1 200 /);
            expect(failed).toEqual(['unreachable']);
        });

        test('closes the origin connection when the client aborts in the middle of a request', async () => {
            const origin = await rawOrigin(() => {});
            cleanup.push(origin.close);
            const proxy = await listenFor(`http://127.0.0.1:${origin.port}`);

            const reply = await proxyRaw(proxy, `POST http://127.0.0.1:${origin.port}/x HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\npartial`, 300);
            const originClosed = new Promise<void>(resolve => origin.connections[0]!.once('close', () => resolve()));
            reply.socket.resetAndDestroy();

            await originClosed;
            await expect.poll(() => internals(proxy).sockets.size).toBe(0);
            // A client that leaves is not a failing resource
            expect(failed).toEqual([]);
        });

        test('survives a client that sends an oversized header or garbage', async () => {
            const proxy = await listenFor(`http://127.0.0.1:${server.port}`);

            const oversized = await proxyRaw(proxy, `GET http://127.0.0.1:${server.port}/x HTTP/1.1\r\nHost: x\r\nX-Big: ${'a'.repeat(200_000)}\r\n\r\n`);
            const garbage = await proxyRaw(proxy, '\x00\x01garbage\r\n\r\n');

            expect(oversized.closed).toBe(true);
            expect(garbage.closed).toBe(true);
            expect((await proxyGet(proxy, `http://127.0.0.1:${server.port}/next`)).status).toBe(200);
        });

        test('closes the origin connection when the client leaves while a tunnel is being opened', async () => {
            const policy = loopbackAllowingPolicy();
            let finishLookup!: (addresses: string[]) => void;
            vi.spyOn(policy, 'resolve').mockReturnValue(new Promise(resolve => finishLookup = resolve));
            const proxy = await listen(policy);
            const openSocket = vi.spyOn(internals(proxy), 'openSocket');
            internals(proxy).approved.add('pending.example.com:443');

            const proxyUrl = new URL(proxy.url);
            const client = net.connect({ host: proxyUrl.hostname, port: Number(proxyUrl.port) });
            client.on('error', () => {});
            client.write('CONNECT pending.example.com:443 HTTP/1.1\r\nHost: pending.example.com:443\r\n\r\n');
            await expect.poll(() => vi.mocked(policy.resolve).mock.calls.length).toBe(1);
            client.destroy();
            await expect.poll(() => internals(proxy).sockets.size).toBe(0);
            finishLookup(['127.0.0.1']);
            await new Promise(resolve => setTimeout(resolve, 100));

            // Nothing is opened for a client that is gone, and nothing stays open.
            expect(openSocket).not.toHaveBeenCalled();
            expect(internals(proxy).sockets.size).toBe(0);
        });
    });

    describe('lifecycle', () => {
        test('limits the number of hosts one render can look up', async () => {
            const policy = new DestinationPolicy();
            const resolve = vi.spyOn(policy, 'resolve').mockResolvedValue(['93.184.216.34']);
            const proxy = await listen(policy);

            for (let i = 0; i < RenderProxy.MAX_HOSTS; i++) {
                expect(await proxy.checkUrl(`https://host${i}.example.com/`)).toBeNull();
            }

            expect(await proxy.checkUrl('https://one-too-many.example.com/')).toBe('host_limit');
            // Known hosts and addresses stay usable.
            expect(await proxy.checkUrl('https://host0.example.com/again')).toBeNull();
            expect(await proxy.checkUrl('https://8.8.8.8/')).toBeNull();
            expect(resolve).toHaveBeenCalledTimes(RenderProxy.MAX_HOSTS);
        });

        test('drops open connections and refuses new ones once the render is refused', async () => {
            const proxy = await listenFor(`https://127.0.0.1:${server.port}`, `http://127.0.0.1:${server.port}`);
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);
            const tunnel = await proxyConnect(proxy, `127.0.0.1:${server.port}`);
            const closed = new Promise<void>(resolve => tunnel.socket.once('close', () => resolve()));

            proxy.refuseAll('violation');

            await closed;
            await expect(proxyGet(proxy, `http://127.0.0.1:${server.port}/after`)).rejects.toThrow();
            expect(server.requests).toEqual([]);
        });

        test('stops listening, closes every socket and cancels lookups on close', async () => {
            const policy = loopbackAllowingPolicy();
            const cancel = vi.fn();
            vi.spyOn(policy, 'createResolver').mockReturnValue({ cancel, resolve4: async () => await new Promise(() => {}), resolve6: async () => await new Promise(() => {}) } as unknown as Resolver);
            const proxy = await RenderProxy.listen(policy);
            const port = Number(new URL(proxy.url).port);
            expect(await proxy.checkUrl(`https://127.0.0.1:${server.port}`)).toBeNull();
            vi.spyOn(internals(proxy), 'isTunnelPort').mockReturnValue(true);
            const tunnel = await proxyConnect(proxy, `127.0.0.1:${server.port}`);
            const closed = new Promise<void>(resolve => tunnel.socket.once('close', () => resolve()));
            void proxy.checkUrl('https://pending.example.com/');

            await proxy.close();

            await closed;
            expect(cancel).toHaveBeenCalledOnce();
            const refused = await new Promise<boolean>((resolve) => {
                const socket = net.connect({ host: '127.0.0.1', port });
                socket.once('connect', () => resolve(false));
                socket.once('error', () => resolve(true));
            });
            expect(refused).toBe(true);
        });
    });

    describe('lookups', () => {
        /** A name server that never answers for "dead" names and answers the rest at once. */
        function fakeResolver(calls: string[] = []) {
            const rejectDead: ((error: Error) => void)[] = [];
            const query = async (hostname: string) => {
                calls.push(hostname);
                if (hostname.startsWith('dead')) {
                    return await new Promise<string[]>((_, reject) => rejectDead.push(reject));
                }
                return ['93.184.216.34'];
            };
            return {
                resolver: {
                    resolve4: query,
                    resolve6: async () => {
                        throw new Error('ENODATA');
                    },
                    cancel: () => rejectDead.splice(0).forEach(reject => reject(new Error('ECANCELLED'))),
                } as unknown as Resolver,
            };
        }

        test('a dead host does not delay other hosts of the same render or another render', async () => {
            vi.spyOn(DestinationPolicy, 'LOOKUP_TIMEOUT_MS', 'get').mockReturnValue(400);
            const policy = new DestinationPolicy();
            vi.spyOn(policy, 'createResolver').mockImplementation(() => fakeResolver().resolver);
            const proxy = await listen(policy);
            const other = await listen(policy);
            const started = Date.now();
            const elapsed = async (check: Promise<unknown>) => {
                const reason = await check;
                return { reason, ms: Date.now() - started };
            };

            const [dead, api, files, unrelated] = await Promise.all([
                elapsed(proxy.checkUrl('https://dead.example.com/tracker.js')),
                elapsed(proxy.checkUrl('https://api.example.com/')),
                elapsed(proxy.checkUrl('https://files.example.com/logo.png')),
                elapsed(other.checkUrl('https://ok.example.com/')),
            ]);

            expect(dead.reason).toBe('unresolvable');
            expect(dead.ms).toBeGreaterThanOrEqual(350);
            expect(dead.ms).toBeLessThan(1500);
            for (const fast of [api, files, unrelated]) {
                expect(fast.reason).toBeNull();
                expect(fast.ms).toBeLessThan(200);
            }
        });

        test('dead lookups of finished renders do not delay a later render', async () => {
            const policy = new DestinationPolicy();
            vi.spyOn(policy, 'createResolver').mockImplementation(() => fakeResolver().resolver);
            for (let i = 0; i < 3; i++) {
                const finished = await RenderProxy.listen(policy);
                const pending = finished.checkUrl(`https://dead${i}.example.com/`);
                await finished.close();
                // Closing cancels the lookup instead of leaving it running.
                expect(await pending).toBe('unresolvable');
            }

            const proxy = await listen(policy);
            const started = Date.now();

            expect(await proxy.checkUrl('https://ok.example.com/')).toBeNull();
            expect(Date.now() - started).toBeLessThan(200);
        });
    });
});
