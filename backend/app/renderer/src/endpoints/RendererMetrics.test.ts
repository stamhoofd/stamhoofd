import { initializeTelemetry } from '@stamhoofd/node-application';
import { prometheusReader } from '@stamhoofd/node-application/prometheus';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:net';
import nock from 'nock';
import type { Browser, Page } from 'puppeteer';
import puppeteer from 'puppeteer';
import type { Mock } from 'vitest';
import { BrowserPool } from '../classes/BrowserPool.js';
import { RenderGuard } from '../classes/RenderGuard.js';
import { HtmlToPdfEndpoint } from './HtmlToPdfEndpoint.js';
import { PrerenderEndpoint } from './PrerenderEndpoint.js';

let telemetry: ReturnType<typeof initializeTelemetry>;
let metricsUrl: string;

beforeAll(async () => {
    const socket = createServer().listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const address = socket.address();
    if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
    await new Promise<void>(resolve => socket.close(() => resolve()));
    vi.stubEnv('STAM_METRICS_PORT', String(address.port));
    telemetry = initializeTelemetry('renderer', { metrics: prometheusReader });
    metricsUrl = `http://127.0.0.1:${address.port}/metrics`;
});

afterAll(async () => {
    vi.unstubAllEnvs();
    await telemetry.shutdown();
});

beforeEach(() => {
    nock.enableNetConnect('127.0.0.1');
});

afterEach(async () => {
    await BrowserPool.closeAll();
    nock.disableNetConnect();
    vi.restoreAllMocks();
});

/** Collect the same Prometheus exposition a renderer replica serves. */
async function scrape(): Promise<string> {
    const response = await fetch(metricsUrl);
    expect(response.status).toBe(200);
    return response.text();
}

/** Distinguish an absent series from a reported zero. */
function sample(text: string, name: string, label: string): number | undefined {
    const line = text.split('\n').find(line => line.startsWith(`stamhoofd_renderer_${name}{`) && line.includes(label));
    return line === undefined ? undefined : Number(line.split(' ').at(-1));
}

/** Simulate Puppeteer's disconnect event on close and allow individual lifecycle failures. */
function mockBrowser(): {
    browser: Browser;
    events: EventEmitter;
    newPage: Mock<Browser['newPage']>;
    closePage: Mock<Page['close']>;
    close: Mock<Browser['close']>;
} {
    const events = new EventEmitter();
    const closePage = vi.fn<Page['close']>().mockResolvedValue(undefined);
    const page: Partial<Page> = {
        setJavaScriptEnabled: vi.fn<Page['setJavaScriptEnabled']>().mockResolvedValue(undefined),
        emulateMediaType: vi.fn<Page['emulateMediaType']>().mockResolvedValue(undefined),
        setContent: vi.fn<Page['setContent']>().mockResolvedValue(undefined),
        pdf: vi.fn<Page['pdf']>().mockResolvedValue(Buffer.from('PDF')),
        close: closePage,
    };
    const newPage = vi.fn<Browser['newPage']>().mockResolvedValue(page as Page);
    const close = vi.fn<Browser['close']>(async () => {
        events.emit('disconnected');
    });
    // The request guard needs a real page, so it is stubbed.
    vi.spyOn(RenderGuard, 'attach').mockResolvedValue({ openDocument: async () => {}, assertClean: () => {} } as unknown as RenderGuard);
    const browser = {
        connected: true,
        once: events.once.bind(events),
        createBrowserContext: async () => ({ newPage, close: closePage }),
        close,
    } as unknown as Browser;
    return { browser, events, newPage, closePage, close };
}

test('measures queue wait at dequeue', async () => {
    const first = mockBrowser();
    vi.spyOn(puppeteer, 'launch').mockResolvedValueOnce(first.browser).mockImplementation(async () => mockBrowser().browser);

    let release!: () => void;
    let pageOpened!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const opened = new Promise<void>((resolve) => {
        pageOpened = resolve;
    });
    const active = BrowserPool.useBrowser(browser => BrowserPool.usePage(browser, 'pdf', async () => {
        pageOpened();
        await gate;
    }), 'pdf');
    const blockers = Array.from({ length: 3 }, () => BrowserPool.useBrowser(() => gate, 'prerender'));
    const waiting = BrowserPool.useBrowser(async browser => browser, 'pdf');
    try {
        await opened;
        const busy = await scrape();
        expect(sample(busy, 'pages_active', 'operation="pdf"')).toBe(1);
        expect(sample(busy, 'queue_wait_count', 'operation="pdf"')).toBe(1);
        release();
        await Promise.all([active, waiting]);
        const idle = await scrape();
        expect(sample(idle, 'pages_active', 'operation="pdf"')).toBe(0);
        expect(sample(idle, 'queue_wait_count', 'operation="pdf"')).toBe(2);
        expect(sample(idle, 'queue_wait_sum', 'operation="pdf"')).toBeGreaterThan(0);
    } finally {
        release();
        await Promise.allSettled([active, ...blockers, waiting]);
    }
});

test('counts browser lifecycle failures and retries without recording a trace', async () => {
    const error = new Error('private browser error');
    const broken = mockBrowser();
    const healthy = mockBrowser();
    broken.newPage.mockImplementationOnce(async () => {
        Object.defineProperty(broken.browser, 'connected', { value: false });
        broken.events.emit('disconnected');
        throw error;
    });
    broken.close.mockRejectedValueOnce(error);
    healthy.closePage.mockRejectedValueOnce(error);
    vi.spyOn(puppeteer, 'launch')
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce(broken.browser)
        .mockResolvedValueOnce(healthy.browser)
        .mockImplementation(async () => mockBrowser().browser);

    const endpoint = new HtmlToPdfEndpoint();
    const options = { retryCount: 2, startDate: new Date() };
    await expect(endpoint.htmlToPdf('<html>private PDF payload</html>', options)).rejects.toBe(error);
    expect(await endpoint.htmlToPdf('<html>private PDF payload</html>', options)).toEqual(Buffer.from('PDF'));

    await BrowserPool.closeAll();

    const text = await scrape();
    for (const stage of ['launch', 'page_open', 'page_close', 'disconnect', 'browser_close']) {
        expect(sample(text, 'browser_failures_total', `stage="${stage}"`)).toBe(1);
    }
    expect(sample(text, 'retries_total', 'operation="pdf"')).toBe(2);
    expect(sample(text, 'pages_active', 'operation="pdf"')).toBe(0);
    expect(text).toContain('queue="getBrowser"');
    expect(text).not.toMatch(/private|getBrowser\d/);
});

test('distinguishes prerender cache lookups and writes without recording URLs', async () => {
    const url = 'https://example.test/private-path';
    const cached = { html: '<!doctype html><html></html>', statusCode: 200, headers: {} };
    const error = new Error('private file error');
    vi.spyOn(PrerenderEndpoint.fileCache, 'checkCache')
        .mockResolvedValueOnce(JSON.stringify(cached))
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce('invalid JSON')
        .mockRejectedValueOnce(error);
    vi.spyOn(PrerenderEndpoint.fileCache, 'cacheFile')
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce(undefined);
    const render = vi.spyOn(BrowserPool, 'useBrowser').mockResolvedValue(cached);
    const get = (): ReturnType<typeof PrerenderEndpoint.getUrlHtml> => PrerenderEndpoint.getUrlHtml(url, { retryCount: 2, startDate: new Date() });

    expect(await get()).toEqual(cached);
    expect(render).not.toHaveBeenCalled();
    expect(await get()).toEqual(cached);
    expect(await get()).toEqual(cached);
    expect(await get()).toEqual(cached);
    expect(render).toHaveBeenCalledTimes(3);

    const text = await scrape();
    const outcomes = { hit: 1, miss: 1, invalid: 1, read_error: 1, stored: 2, write_error: 1 };
    for (const [outcome, count] of Object.entries(outcomes)) {
        expect(sample(text, 'prerender_cache_outcomes_total', `outcome="${outcome}"`)).toBe(count);
    }
    expect(text).not.toMatch(/private|example\.test/);
});
