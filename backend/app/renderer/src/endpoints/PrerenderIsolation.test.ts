import { Request, TestServer } from '@stamhoofd/node-endpoints';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import nock from 'nock';
import { setExceptionReporter } from '@stamhoofd/common-errors';
import { createSocket } from 'node:dgram';
import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { BrowserPool } from '../classes/BrowserPool.js';
import { RenderGuard } from '../classes/RenderGuard.js';
import { RenderProxy } from '../classes/RenderProxy.js';
import { TrustedIPWhitelist } from '../classes/TrustedIPWhitelist.js';
import { startLocalServer, type LocalServer } from '../../tests/helpers/localServer.js';
import { PrerenderEndpoint } from './PrerenderEndpoint.js';

/** What Chromium sends for an empty username and password. */
const emptyCredentials = 'Basic ' + Buffer.from(':').toString('base64');

/** A public-style address that is not one of our web servers. */
const foreignAddress = '93.184.216.34';

/**
 * Both test servers listen on loopback. Report the given ports as answered by a foreign public
 * address, so one server can be ours and the other not.
 */
function serveFromForeignAddress(...ports: number[]) {
    const connectedAddresses = RenderProxy.prototype.connectedAddresses;
    vi.spyOn(RenderProxy.prototype, 'connectedAddresses').mockImplementation(function (this: RenderProxy, hostname: string, port: number) {
        const addresses = connectedAddresses.call(this, hostname, port);
        return ports.includes(port) ? addresses.map(() => foreignAddress) : addresses;
    });
}

/** Let the destination filter treat loopback as a public host, without making it one of our servers. */
function allowLoopbackDestination() {
    const policy = PrerenderEndpoint.destinationPolicy;
    const isBlockedAddress = policy.isBlockedAddress.bind(policy);
    vi.spyOn(policy, 'isBlockedAddress').mockImplementation((ip, target) => ip !== '127.0.0.1' && isBlockedAddress(ip, target));
}

const page = (body: string) => `<html><head><title>Page</title></head><body>${body}</body></html>`;

describe('Prerender URL validation', () => {
    const endpoint = new PrerenderEndpoint();
    const testServer = new TestServer();

    beforeEach(() => {
        TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', ['203.0.113.10']);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test.each([
        ['credentials', 'https://user:secret@shop.stamhoofd.be/test/', 'credentials'],
        ['a username', 'https://user@shop.stamhoofd.be/test/', 'credentials'],
        ['a non-default port', 'https://shop.stamhoofd.be:8443/test/', 'port'],
        ['plain http', 'http://shop.stamhoofd.be/test/', 'scheme'],
        ['another scheme', 'file:///etc/passwd', 'scheme'],
        ['an IPv4 host', 'https://127.0.0.1/test/', 'host'],
        ['a public IPv4 host', 'https://8.8.8.8/test/', 'host'],
        ['a decimal host', 'https://2130706433/test/', 'host'],
        ['a hexadecimal host', 'https://0x7f.1/test/', 'host'],
        ['an IPv6 host', 'https://[::1]/test/', 'host'],
        ['a single-label host', 'https://localhost/test/', 'host'],
    ])('does not accept a URL with %s', (_name, url, reason) => {
        expect(PrerenderEndpoint.urlRejection(new URL(url))).toBe(reason);
    });

    test.each([
        ['an IPv4 host', 'https://127.0.0.1/test/'],
        ['a decimal host', 'https://2130706433/test/'],
        ['an IPv6 host', 'https://[::1]/test/'],
        ['a single-label host', 'https://localhost/test/'],
    ])('rejects a URL with %s before rendering', async (_name, url) => {
        const render = vi.spyOn(PrerenderEndpoint, 'getUrlHtml').mockResolvedValue({ html: 'x', headers: {}, statusCode: 200 });

        await expect(testServer.test(endpoint, Request.post({ path: '/prerender', query: { url } })))
            .rejects.toThrow(STExpect.simpleError({ code: 'invalid_url', statusCode: 403 }));
        expect(render).not.toHaveBeenCalled();
    });

    test('passes on the refusal of a blocked destination', async () => {
        vi.spyOn(PrerenderEndpoint.destinationPolicy, 'resolve').mockResolvedValue(['10.0.0.5']);
        vi.spyOn(PrerenderEndpoint.fileCache, 'checkCache').mockResolvedValue(null);

        await expect(testServer.test(endpoint, Request.post({ path: '/prerender', query: { url: 'https://internal.stamhoofd.example/' } })))
            .rejects.toThrow(STExpect.simpleError({ code: 'blocked_destination', statusCode: 403 }));
        await BrowserPool.closeAll();
    }, 60000);

    test('accepts a frontend URL', async () => {
        const render = vi.spyOn(PrerenderEndpoint, 'getUrlHtml').mockResolvedValue({ html: 'x', headers: {}, statusCode: 200 });

        const response = await testServer.test(endpoint, Request.post({ path: '/prerender', query: { url: 'https://shop.stamhoofd.be/test/' } }));

        expect(response.status).toBe(200);
        expect(render).toHaveBeenCalledOnce();
    });

    describe('without PRERENDER_ALLOWED_SERVER_IPS', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', undefined);
            (PrerenderEndpoint as unknown as { missingServerAddressesReported: boolean }).missingServerAddressesReported = false;
        });

        test.each(['production', 'staging', 'test'] as const)('refuses every prerender in %s and reports the missing setting once', async (environment) => {
            TestUtils.setEnvironment('environment', environment);
            // The caller is a trusted crawler; this test is about the missing server list.
            vi.spyOn(TrustedIPWhitelist.shared, 'assertAllowed').mockReturnValue();
            const report = vi.fn();
            setExceptionReporter(report);
            const render = vi.spyOn(PrerenderEndpoint, 'getUrlHtml').mockResolvedValue({ html: 'x', headers: {}, statusCode: 200 });

            for (const url of ['https://shop.stamhoofd.be/test/', 'https://shop.stamhoofd.be/other/']) {
                await expect(testServer.test(endpoint, Request.post({ path: '/prerender', query: { url } })))
                    .rejects.toThrow(STExpect.simpleError({ code: 'prerender_disabled', statusCode: 403 }));
            }
            expect(render).not.toHaveBeenCalled();
            expect(report).toHaveBeenCalledOnce();
        });
    });
});

describe('Prerender network isolation', () => {
    let server: LocalServer;
    let other: LocalServer;
    const options = () => ({ retryCount: 0, startDate: new Date() });
    const blocked = STExpect.simpleError({ code: 'blocked_destination', statusCode: 403 });

    beforeEach(async () => {
        nock.enableNetConnect();
        // The loopback test server is one of our web servers, reachable like a public host.
        TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', ['127.0.0.1']);
        allowLoopbackDestination();
        await PrerenderEndpoint.fileCache.clear();
        other = await startLocalServer((req, res) => {
            const url = new URL(req.url ?? '/', 'http://127.0.0.1');
            if (url.pathname === '/to-ours') {
                res.statusCode = 302;
                res.setHeader('location', `http://127.0.0.1:${url.searchParams.get('port')}/`);
                res.end();
                return;
            }
            res.setHeader('content-type', 'text/html');
            res.setHeader('access-control-allow-origin', '*');
            if (url.pathname === '/popup-frame') {
                res.end(page(`<form id="f" method="post" target="_blank" action="http://localhost:${server.port}/internal"><input name="a" value="b"></form>
                    <script>try { window.open("http://localhost:${server.port}/internal"); } catch {} document.getElementById("f").submit();</script>`));
                return;
            }
            res.end(page('OTHERORIGIN'));
        });
        server = await startLocalServer((req, res) => {
            const url = new URL(req.url ?? '/', 'http://127.0.0.1');
            const redirect = (location: string) => {
                res.statusCode = 302;
                res.setHeader('location', location);
                res.end();
            };
            res.setHeader('content-type', 'text/html');
            switch (url.pathname) {
                case '/start': return redirect('/internal');
                case '/to-localhost': return redirect(`http://localhost:${server.port}/internal`);
                case '/to-other-origin': return redirect(`http://127.0.0.1:${other.port}/`);
                case '/internal': return res.end(page('INTERNALSECRET'));
                case '/login':
                case '/login-script.js':
                case '/login-data':
                    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="shop"', 'content-type': 'text/html' });
                    return res.end(page('LOGINREQUIRED'));
                case '/proxy-login-data':
                    res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="fake"', 'content-type': 'text/html' });
                    return res.end(page('PROXYLOGIN'));
                case '/uses-login': return res.end(page(`<script src="/login-script.js"></script><script>
                    Promise.all(["/login-data", "/proxy-login-data"].map(path => fetch(path).then(r => r.status, () => "failed")))
                        .then(statuses => document.body.append("statuses=" + statuses.join()));
                </script>`));
                case '/popups-elsewhere': {
                    const elsewhere = `http://127.0.0.1:${url.searchParams.get('port')}`;
                    return res.end(page(`
                        <form id="unapproved" method="post" target="_blank" action="${elsewhere}/form"><input name="a" value="b"></form>
                        <form id="approved" method="post" target="_blank" action="/popup-target"><input name="a" value="b"></form>
                        <script>
                            document.getElementById("unapproved").submit();
                            document.getElementById("approved").submit();
                            try { window.open("${elsewhere}/opened"); } catch {}
                        </script>opening`));
                }
                case '/open-popup': return res.end(page(`<script>
                    let opened = null;
                    try { opened = window.open("http://localhost:${server.port}/internal"); } catch {}
                    document.body.append(opened ? "POPUP" : "NOPOPUP");
                </script>`));
                case '/form-popup': return res.end(page(`<form id="f" method="post" target="_blank" action="http://localhost:${server.port}/internal"><input name="a" value="b"></form>
                    <script>
                        document.getElementById("f").submit();
                        setTimeout(() => fetch("http://127.0.0.1:${other.port}/exfil", { mode: "no-cors" }).catch(() => {}), 300);
                    </script>submitted`));
                case '/frame-popup': return res.end(page(`<iframe src="http://127.0.0.1:${other.port}/popup-frame"></iframe>framing`));
                case '/worker': {
                    const nested = `fetch("http://localhost:${server.port}/internal", { mode: "no-cors" }).catch(() => {});`;
                    const worker = `
                        try { new WebSocket("ws://localhost:${url.searchParams.get('ws')}/"); } catch {}
                        try { new WebTransport("https://127.0.0.1:${url.searchParams.get('udp')}/x"); } catch {}
                        fetch("http://localhost:${server.port}/internal", { mode: "no-cors" }).catch(() => {});
                        try { new Worker(URL.createObjectURL(new Blob([${JSON.stringify(nested)}]))); } catch {}
                    `;
                    return res.end(page(`<script>
                        try { new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}]))); document.body.append("WORKERSTARTED"); } catch { document.body.append("NOWORKER"); }
                    </script>`));
                }
                case '/hammer': return res.end(page(`<script>setInterval(() => fetch("http://localhost:${server.port}/internal", { mode: "no-cors" }).catch(() => {}), 2)</script>hammering`));
                case '/script-away': return res.end(page(`<script>setTimeout(() => { location.href = "http://127.0.0.1:${other.port}/"; }, 50)</script>moving`));
                case '/meta-away': return res.end(`<html><head><meta http-equiv="refresh" content="0;url=http://127.0.0.1:${other.port}/"></head><body>moving</body></html>`);
                case '/fetch-other': return res.end(page(`<script>
                    fetch("http://127.0.0.1:${other.port}/data").then(r => r.text()).then(t => document.body.append(t), () => document.body.append("FETCHFAILED"));
                </script>`));
                case '/set-cookie':
                    res.setHeader('set-cookie', 'session=leaked; Path=/');
                    return res.end(page('<script>localStorage.setItem("stored", "leaked")</script>cookie set'));
                case '/read-state': return res.end(page('<script>document.body.append("cookie=[" + document.cookie + "] storage=[" + localStorage.getItem("stored") + "]")</script>'));
                case '/fetch-internal': return res.end(page(`<script>
                    fetch("http://localhost:${server.port}/internal").then(r => r.text()).then(t => document.body.append(t), () => document.body.append("FETCHFAILED"));
                </script>`));
                case '/frame-internal': return res.end(page(`<iframe src="http://localhost:${server.port}/internal"></iframe>framed`));
                case '/websocket': return res.end(page(`<script>
                    try { new WebSocket("ws://127.0.0.1:${url.searchParams.get('port')}/"); document.body.append("SOCKETOPENED"); } catch { document.body.append("NOSOCKET"); }
                </script>`));
                case '/status': return res.end('<html><head><meta name="prerender-status-code" content="404"></head><body>gone</body></html>');
                default: return res.end(page('hello'));
            }
        });
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await server.close();
        await other.close();
    });

    afterAll(async () => {
        await BrowserPool.closeAll();
    });

    test('refuses a loopback URL without requesting it', async () => {
        vi.restoreAllMocks();

        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/start`, options())).rejects.toThrow(blocked);
        expect(server.requests).toEqual([]);
    }, 60000);

    test('renders an allowed host and honours the status meta tag', async () => {
        const data = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/status`, options());

        expect(data?.statusCode).toBe(404);
        expect(data?.html).toContain('gone');
    }, 60000);

    test('follows a redirect on the same origin', async () => {
        const data = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/start`, options());

        expect(data?.html).toContain('INTERNALSECRET');
    }, 60000);

    test('refuses a redirect to an internal host', async () => {
        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/to-localhost`, options())).rejects.toThrow(blocked);
        expect(server.requests).toEqual(['GET /to-localhost']);
    }, 60000);

    test('returns and caches a document answered by one of our servers', async () => {
        const cacheFile = vi.spyOn(PrerenderEndpoint.fileCache, 'cacheFile');
        const url = `http://127.0.0.1:${server.port}/`;

        const data = await PrerenderEndpoint.getUrlHtml(url, options());

        expect(data?.html).toContain('hello');
        expect(cacheFile).toHaveBeenCalledOnce();
        expect(await PrerenderEndpoint.fileCache.checkCache(url)).not.toBeNull();
    }, 60000);

    test('refuses a document answered by another public server, without caching or retrying', async () => {
        serveFromForeignAddress(server.port);
        const cacheFile = vi.spyOn(PrerenderEndpoint.fileCache, 'cacheFile');
        const url = `http://127.0.0.1:${server.port}/`;

        await expect(PrerenderEndpoint.getUrlHtml(url, { retryCount: 2, startDate: new Date() })).rejects.toThrow(blocked);

        expect(server.requests.filter(request => request === 'GET /')).toHaveLength(1);
        expect(cacheFile).not.toHaveBeenCalled();
        expect(await PrerenderEndpoint.fileCache.checkCache(url)).toBeNull();
    }, 60000);

    test('refuses a loopback server that is not one of ours even when the destination filter allows it', async () => {
        TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', ['203.0.113.10']);

        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/`, options())).rejects.toThrow(blocked);
    }, 60000);

    test('refuses a redirect from one of our servers to another server', async () => {
        serveFromForeignAddress(other.port);
        // Same origin rules aside: the redirect target is a valid URL here, only its server is not ours.
        vi.spyOn(PrerenderEndpoint, 'urlRejection').mockReturnValue(null);
        const cacheFile = vi.spyOn(PrerenderEndpoint.fileCache, 'cacheFile');

        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/to-other-origin`, options())).rejects.toThrow(blocked);
        expect(cacheFile).not.toHaveBeenCalled();
    }, 60000);

    test('refuses a redirect from another server to one of ours', async () => {
        serveFromForeignAddress(other.port);
        vi.spyOn(PrerenderEndpoint, 'urlRejection').mockReturnValue(null);

        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${other.port}/to-ours?port=${server.port}`, options())).rejects.toThrow(blocked);
    }, 60000);

    test.each(['/script-away', '/meta-away'])('refuses a page that moves itself to another server (%s)', async (path) => {
        serveFromForeignAddress(other.port);
        vi.spyOn(PrerenderEndpoint, 'urlRejection').mockReturnValue(null);
        const cacheFile = vi.spyOn(PrerenderEndpoint.fileCache, 'cacheFile');

        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}${path}`, options())).rejects.toThrow(blocked);
        expect(other.requests).toContain('GET /');
        expect(cacheFile).not.toHaveBeenCalled();
    }, 60000);

    test('a page may load scripts and data from other public servers', async () => {
        serveFromForeignAddress(other.port);

        const data = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/fetch-other`, options());

        expect(data?.html).toContain('OTHERORIGIN');
    }, 60000);

    test('refuses a final document on another origin that is not a valid prerender URL', async () => {
        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/to-other-origin`, options())).rejects.toThrow(blocked);
    }, 60000);

    test('scripts and frames cannot read an internal host', async () => {
        const fetched = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/fetch-internal`, options());
        const framed = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/frame-internal`, options());

        expect(fetched?.html).toContain('FETCHFAILED');
        expect(fetched?.html).not.toContain('INTERNALSECRET');
        expect(framed?.html).toContain('framed');
        expect(server.requests).not.toContain('GET /internal');
    }, 60000);

    test('pages cannot open WebSockets', async () => {
        let connections = 0;
        const socketServer: Server = createServer(() => connections++);
        await new Promise<void>(resolve => socketServer.listen(0, '127.0.0.1', resolve));
        const port = (socketServer.address() as AddressInfo).port;

        try {
            const data = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/websocket?port=${port}`, options());

            expect(data?.html).toContain('NOSOCKET');
            expect(connections).toBe(0);
        } finally {
            socketServer.close();
        }
    }, 60000);

    /** A TCP and a UDP listener that count what reaches them. */
    async function countingListeners() {
        const counts = { tcp: 0, udp: 0 };
        const tcp: Server = createServer(() => counts.tcp++);
        await new Promise<void>(resolve => tcp.listen(0, '127.0.0.1', resolve));
        const udp = createSocket('udp4');
        udp.on('message', () => counts.udp++);
        await new Promise<void>(resolve => udp.bind(0, '127.0.0.1', resolve));
        return {
            counts,
            query: `ws=${(tcp.address() as AddressInfo).port}&udp=${udp.address().port}`,
            close: () => {
                tcp.close();
                udp.close();
            },
        };
    }

    test('pages cannot open popups or workers', async () => {
        const listeners = await countingListeners();
        try {
            const popup = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/open-popup`, options());
            const worker = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/worker?${listeners.query}`, options());

            expect(popup?.html).toContain('NOPOPUP');
            expect(worker?.html).toContain('NOWORKER');
            expect(listeners.counts).toEqual({ tcp: 0, udp: 0 });
            expect(server.requests).not.toContain('GET /internal');
        } finally {
            listeners.close();
        }
    }, 60000);

    test.each(['/form-popup', '/frame-popup'])('refuses a render that opens a second page without script APIs (%s)', async (path) => {
        const cacheFile = vi.spyOn(PrerenderEndpoint.fileCache, 'cacheFile');

        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}${path}`, options())).rejects.toThrow(blocked);

        expect(server.requests).not.toContain('POST /internal');
        expect(server.requests).not.toContain('GET /internal');
        expect(cacheFile).not.toHaveBeenCalled();
    }, 60000);

    test('stops the page at the first violation, before it can send anything else', async () => {
        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/form-popup`, options())).rejects.toThrow(blocked);
        await new Promise(resolve => setTimeout(resolve, 600));

        expect(other.requests).not.toContain('GET /exfil');
    }, 60000);

    describe('when a script gets the removed APIs back', () => {
        beforeEach(() => {
            // Only the proxy, the Chromium flags and the target check remain.
            vi.spyOn(RenderGuard.prototype as unknown as { restrictScriptedConnections: () => Promise<void> }, 'restrictScriptedConnections').mockResolvedValue();
        });

        test('a popup fails the render and never reaches an internal host', async () => {
            await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/open-popup`, options())).rejects.toThrow(blocked);

            expect(server.requests).not.toContain('GET /internal');
        }, 60000);

        test('a popup only reaches a host and port that the request filter approved for this render', async () => {
            // Leave out the layer that stops the render on a second page: only approval remains.
            vi.spyOn(RenderGuard.prototype as unknown as { fail: () => void }, 'fail').mockImplementation(() => {});
            // A public host as far as the address policy goes, but no request of the page went there.
            const elsewhere = await startLocalServer((_req, res) => res.end(page('ELSEWHERE')));
            try {
                const data = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/popups-elsewhere?port=${elsewhere.port}`, options());
                await new Promise(resolve => setTimeout(resolve, 1000));

                expect(data?.html).toContain('opening');
                // The popup to the page's own host and port is served: that one was approved.
                expect(server.requests).toContain('POST /popup-target');
                expect(elsewhere.requests).toEqual([]);
            } finally {
                await elsewhere.close();
            }
        }, 60000);

        test('workers cannot reach an internal host by fetch, WebSocket or WebTransport', async () => {
            const listeners = await countingListeners();
            try {
                const data = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/worker?${listeners.query}`, options());
                await new Promise(resolve => setTimeout(resolve, 500));

                expect(data?.html).toContain('WORKERSTARTED');
                expect(listeners.counts).toEqual({ tcp: 0, udp: 0 });
                expect(server.requests).not.toContain('GET /internal');
            } finally {
                listeners.close();
            }
        }, 60000);
    });

    test('a page that keeps requesting an internal host never connects, also while the render is closed', async () => {
        for (let i = 0; i < 10; i++) {
            await BrowserPool.useBrowser(browser => BrowserPool.usePage(browser, 'prerender', async (page, proxy) => {
                await RenderGuard.attach(page, 'prerender', proxy);
                await page.goto(`http://127.0.0.1:${server.port}/hammer`, { waitUntil: 'domcontentloaded' });
                // Leave while the page is still sending requests.
                await new Promise(resolve => setTimeout(resolve, 200));
            }, PrerenderEndpoint.destinationPolicy), 'prerender');
        }
        await new Promise(resolve => setTimeout(resolve, 300));

        expect(server.requests.filter(request => request === 'GET /hammer')).toHaveLength(10);
        expect(server.requests).not.toContain('GET /internal');
    }, 60000);

    test('retries a main document whose name does not resolve', async () => {
        vi.restoreAllMocks();
        const resolve = vi.spyOn(PrerenderEndpoint.destinationPolicy, 'resolve').mockRejectedValue(new Error('EAI_AGAIN'));

        const data = await PrerenderEndpoint.getUrlHtml('https://temporary-failure.example.com/', { retryCount: 2, startDate: new Date() });

        expect(data).toBeNull();
        expect(resolve).toHaveBeenCalledTimes(3);
    }, 60000);

    test('a login prompt of the origin gets no credentials and does not stall the render', async () => {
        const started = Date.now();
        const document = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/login`, options());
        const page = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/uses-login`, options());

        expect(document?.statusCode).toBe(401);
        expect(document?.html).toContain('LOGINREQUIRED');
        expect(page?.html).toContain('statuses=401,407');
        expect(Date.now() - started).toBeLessThan(20_000);
        for (const path of ['/login', '/login-script.js', '/login-data', '/proxy-login-data']) {
            expect(server.requests).toContain(`GET ${path}`);
            // The prompt is answered with empty credentials ("Basic Og==") and then cancelled.
            expect(server.headers.get(path)?.authorization ?? emptyCredentials).toBe(emptyCredentials);
            expect(server.headers.get(path)?.['proxy-authorization']).toBeUndefined();
        }
    }, 60000);

    test('refuses a document when one of the addresses that served its host is not ours', async () => {
        vi.spyOn(RenderProxy.prototype, 'connectedAddresses').mockReturnValue(['127.0.0.1', foreignAddress]);
        const cacheFile = vi.spyOn(PrerenderEndpoint.fileCache, 'cacheFile');

        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/`, options())).rejects.toThrow(blocked);
        expect(cacheFile).not.toHaveBeenCalled();
    }, 60000);

    test('refuses a document whose connection the proxy never saw', async () => {
        vi.spyOn(RenderProxy.prototype, 'connectedAddresses').mockReturnValue([]);
        const cacheFile = vi.spyOn(PrerenderEndpoint.fileCache, 'cacheFile');

        await expect(PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/`, options())).rejects.toThrow(blocked);
        expect(cacheFile).not.toHaveBeenCalled();
    }, 60000);

    test('cookies and storage of one render are not visible in the next', async () => {
        const first = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/set-cookie`, options());
        const second = await PrerenderEndpoint.getUrlHtml(`http://127.0.0.1:${server.port}/read-state`, options());

        expect(first?.html).toContain('cookie set');
        expect(second?.html).toContain('cookie=[] storage=[null]');
        expect(server.headers.get('/read-state')?.cookie).toBeUndefined();
    }, 60000);
});
