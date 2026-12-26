import { Request, TestServer } from '@stamhoofd/node-endpoints';
import { PrerenderEndpoint } from './PrerenderEndpoint.js';
import nock from 'nock';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import fs from 'fs/promises';
import { lookup } from 'node:dns/promises';
import { BrowserPool } from '../classes/BrowserPool.js';
import { TrustedIPWhitelist } from '../classes/TrustedIPWhitelist.js';

describe('cleanHeaders dictionary isolation', () => {
    test('preserves special response header names without mutating the result prototype', () => {
        const input = JSON.parse('{"__proto__":"first","constructor":"second","prototype":"third"}');
        const output = PrerenderEndpoint.cleanHeaders(input);
        expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
        expect(Object.getOwnPropertyDescriptor(output, '__proto__')?.value).toBe('first');
        expect(output).toEqual(input);
    });

    test('rejects structured values instead of treating them as header prototype state', () => {
        const input = JSON.parse('{"__proto__":{"location":"https://untrusted.example"}}');
        const output = PrerenderEndpoint.cleanHeaders(input);
        expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
        expect(output).toEqual({});
        expect(output.location).toBeUndefined();
    });
});

async function fileExists(path: string): Promise<boolean> {
    try {
        await fs.access(path, fs.constants.F_OK);
        return true;
    } catch {
        return false;
    }
}

describe('Endpoint.Prerender', () => {
    const endpoint = new PrerenderEndpoint();
    const testServer = new TestServer();

    // These tests render the live site, so "our own web servers" are whatever serves it right now.
    let liveServers: string[] = [];

    beforeAll(async () => {
        await PrerenderEndpoint.fileCache.clear();
        const records = await Promise.all(['shop.stamhoofd.be', 'shop.stamhoofd.nl'].map(host => lookup(host, { all: true })));
        liveServers = records.flat().map(record => record.address);
    });

    beforeEach(() => {
        nock.enableNetConnect();
        TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', liveServers);
    });

    test('Returns 200 when healthy', async () => {
        const request = Request.post({
            path: '/prerender',
            query: {
                url: 'https://shop.stamhoofd.be/test/',
            },
        });

        const response = await testServer.test(endpoint, request);
        expect(response.status).toBe(200);
        expect(typeof response.body).toBe('string');
        expect(response.body.startsWith('<!doctype html>')).toBe(true);
    });

    test('Uses cache', async ({ onTestFinished }) => {
        const render = vi.spyOn(BrowserPool, 'useBrowser').mockRejectedValue(new Error('Browser unavailable'));
        onTestFinished(() => render.mockRestore());

        const request = Request.post({
            path: '/prerender',
            query: {
                url: 'https://shop.stamhoofd.be/test/',
            },
        });

        const response = await testServer.test(endpoint, request);
        expect(render).not.toHaveBeenCalled();
        expect(response.status).toBe(200);
        expect(typeof response.body).toBe('string');
        expect(response.body.startsWith('<!doctype html>')).toBe(true);
    });

    test('Does not use stale cache', async ({ onTestFinished }) => {
        const render = vi.spyOn(BrowserPool, 'useBrowser').mockRejectedValue(new Error('Browser unavailable'));
        onTestFinished(() => render.mockRestore());

        const file = PrerenderEndpoint.fileCache.keyToFilePath('https://shop.stamhoofd.be/test/');
        const mtimeMs = Date.now() - 13 * 60 * 1000 * 60;
        await fs.utimes(file, mtimeMs / 1000, mtimeMs / 1000);

        const request = Request.post({
            path: '/prerender',
            query: {
                url: 'https://shop.stamhoofd.be/test/',
            },
        });

        await expect(testServer.test(endpoint, request)).rejects.toThrow(STExpect.simpleError({ code: 'unavailable', statusCode: 503 }));
        expect(render).toHaveBeenCalledOnce();
    });

    test('Purges stale cache', async () => {
        nock.disableNetConnect();

        const file = PrerenderEndpoint.fileCache.keyToFilePath('https://shop.stamhoofd.be/test/');
        const mtimeMs = Date.now() - 13 * 60 * 1000 * 60;
        await fs.utimes(file, mtimeMs / 1000, mtimeMs / 1000);
        expect(await fileExists(file)).toEqual(true);

        await PrerenderEndpoint.fileCache.purgeCache(12 * 60 * 1000 * 60);

        expect(await fileExists(file)).toEqual(false);
    });

    describe('cache failures', () => {
        const rendered = { html: '<!doctype html><html></html>', statusCode: 200, headers: {} };
        const longUrl = 'https://shop.stamhoofd.be/test/?' + 'filter[]=value&'.repeat(200);
        const get = (url: string) => testServer.test(endpoint, Request.post({ path: '/prerender', query: { url } }));

        beforeEach(({ onTestFinished }) => {
            onTestFinished(() => {
                vi.restoreAllMocks();
            });
        });

        test('Renders and caches a URL that is longer than a filename can be', async () => {
            const render = vi.spyOn(BrowserPool, 'useBrowser').mockResolvedValue(rendered);

            expect((await get(longUrl)).body).toBe(rendered.html);
            expect((await get(longUrl)).body).toBe(rendered.html);
            expect(render).toHaveBeenCalledOnce();

            // A URL that only differs at the end has its own cache entry
            await get(longUrl + 'other');
            expect(render).toHaveBeenCalledTimes(2);
        });

        test.each(['checkCache', 'cacheFile'] as const)('Returns the page when %s fails', async (method) => {
            await PrerenderEndpoint.fileCache.clear();
            vi.spyOn(BrowserPool, 'useBrowser').mockResolvedValue(rendered);
            vi.spyOn(PrerenderEndpoint.fileCache, method).mockRejectedValue(new Error('Disk failure'));

            const response = await get('https://shop.stamhoofd.be/failing-cache/');
            expect(response.status).toBe(200);
            expect(response.body).toBe(rendered.html);
        });

        test('Purges expired files every hour', async () => {
            vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
            const purge = vi.spyOn(PrerenderEndpoint.fileCache, 'purgeCache').mockResolvedValue();
            try {
                PrerenderEndpoint.fileCache.startAutoPurge();
                vi.advanceTimersByTime(60 * 60 * 1000);
                expect(purge).toHaveBeenCalledExactlyOnceWith(PrerenderEndpoint.CACHE_TTL_MS);
            } finally {
                PrerenderEndpoint.fileCache.stopAutoPurge();
                vi.useRealTimers();
            }
        });
    });

    test('Returns 301 when redirecting to different domain locale', async () => {
        const request = Request.post({
            path: '/prerender',
            query: {
                url: 'https://shop.stamhoofd.nl/test/',
            },
        });

        const response = await testServer.test(endpoint, request);
        expect(response.status).toBe(301);
        expect(response.headers).toEqual(expect.objectContaining({
            location: 'https://shop.stamhoofd.be/test',
        }));
    });

    describe('IP whitelist', () => {
        afterEach(() => {
            TrustedIPWhitelist.shared.setFromText('');
        });

        test('Blocks requests from non-whitelisted IPs with a 403', async () => {
            // Enable whitelisting with a list that does not contain the test request's IP.
            // No network/render happens: the request is rejected before any browser work.
            TestUtils.setEnvironment('PRERENDER_IP_WHITELIST_URL', 'https://example.com/list.txt');
            TrustedIPWhitelist.shared.setFromText('1.2.3.4\n10.0.0.0/8');
            nock.disableNetConnect();

            const request = Request.post({
                path: '/prerender',
                query: {
                    url: 'https://shop.stamhoofd.be/test/',
                },
            });

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({ code: 'ip_not_whitelisted', statusCode: 403 }),
            );
        });
    });

    describe('stripTrackingParams', () => {
        test('Strips a single tracking parameter (fbclid)', () => {
            expect(PrerenderEndpoint.stripTrackingParams('https://shop.stamhoofd.be/test/?fbclid=abc123'))
                .toBe('https://shop.stamhoofd.be/test/');
        });

        test('Keeps non-tracking parameters and drops tracking ones', () => {
            expect(PrerenderEndpoint.stripTrackingParams('https://shop.stamhoofd.be/test/?fbclid=abc&page=2&utm_source=news'))
                .toBe('https://shop.stamhoofd.be/test/?page=2');
        });

        test('Strips utm_* prefixed parameters', () => {
            expect(PrerenderEndpoint.stripTrackingParams('https://shop.stamhoofd.be/test/?utm_source=nl&utm_medium=email&utm_campaign=x'))
                .toBe('https://shop.stamhoofd.be/test/');
        });

        test('Matches tracking parameter names case-insensitively', () => {
            expect(PrerenderEndpoint.stripTrackingParams('https://shop.stamhoofd.be/test/?FBCLID=abc&UTM_Source=x'))
                .toBe('https://shop.stamhoofd.be/test/');
        });

        test('Returns the original string unchanged when there is nothing to strip', () => {
            const url = 'https://shop.stamhoofd.be/test/?page=2&sort=name';
            expect(PrerenderEndpoint.stripTrackingParams(url)).toBe(url);
        });

        test('Leaves a URL without query parameters untouched', () => {
            const url = 'https://shop.stamhoofd.be/test/';
            expect(PrerenderEndpoint.stripTrackingParams(url)).toBe(url);
        });

        test('Does not treat a parameter merely containing a tracking name as tracking', () => {
            const url = 'https://shop.stamhoofd.be/test/?myfbclid=x&customization=y';
            expect(PrerenderEndpoint.stripTrackingParams(url)).toBe(url);
        });
    });

    describe('cleanHeaders', () => {
        test('Ignores the Content-Security-Policy header (the renderer sets its own via CORSMiddleware)', () => {
            // Caddy sets two CSP headers on documents; Puppeteer hands them back as one newline-joined
            // value. We never forward it (CORSMiddleware overwrites it anyway), so the crash-prone
            // header is dropped regardless of how Puppeteer joined it.
            const cleaned = PrerenderEndpoint.cleanHeaders({
                'content-security-policy': `script-src 'nonce-abc' 'strict-dynamic'; object-src 'none'; base-uri 'none'\nscript-src 'self' 'nonce-abc'`,
            });

            expect(cleaned).not.toHaveProperty('content-security-policy');
        });

        test('Ignores any header whose value contains a CR/LF (would throw ERR_INVALID_CHAR)', () => {
            const cleaned = PrerenderEndpoint.cleanHeaders({
                'x-newline': 'a\nb',
                'x-carriage-return': 'a\r\nb',
                'x-ok': 'clean',
            });

            expect(cleaned).not.toHaveProperty('x-newline');
            expect(cleaned).not.toHaveProperty('x-carriage-return');
            expect(cleaned['x-ok']).toBe('clean');
        });

        test('Lowercases keys and forwards other single-line headers unchanged', () => {
            const cleaned = PrerenderEndpoint.cleanHeaders({
                'Cache-Control': 'no-cache',
            });

            expect(cleaned['cache-control']).toBe('no-cache');
        });

        test('Drops hop-by-hop, set-cookie and empty headers', () => {
            const cleaned = PrerenderEndpoint.cleanHeaders({
                'connection': 'keep-alive',
                'transfer-encoding': 'chunked',
                'set-cookie': 'session=1',
                'content-length': '123',
                'x-empty': '',
            });

            expect(cleaned).toEqual({});
        });
    });
});
