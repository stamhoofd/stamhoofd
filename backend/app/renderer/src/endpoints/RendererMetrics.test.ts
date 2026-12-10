import { initializeTelemetry } from '@stamhoofd/node-application';
import { prometheusReader } from '@stamhoofd/node-application/prometheus';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:net';
import nock from 'nock';
import type { Browser } from 'puppeteer';
import puppeteer from 'puppeteer';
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
    for (const entry of HtmlToPdfEndpoint.browsers) {
        if (entry) await HtmlToPdfEndpoint.clearBrowser(entry.browser);
    }
    nock.disableNetConnect();
    vi.restoreAllMocks();
});

async function scrape() {
    const response = await fetch(metricsUrl);
    expect(response.status).toBe(200);
    return response.text();
}

function sample(text: string, name: string, label: string) {
    const line = text.split('\n').find(line => line.startsWith(`stamhoofd_renderer_${name}{`) && line.includes(label));
    return line === undefined ? undefined : Number(line.split(' ').at(-1));
}

function mockBrowser() {
    const events = new EventEmitter();
    const closePage = vi.fn().mockResolvedValue(undefined);
    const newPage = vi.fn().mockResolvedValue({
        setJavaScriptEnabled: vi.fn(),
        emulateMediaType: vi.fn(),
        setContent: vi.fn(),
        pdf: vi.fn().mockResolvedValue(Buffer.from('PDF')),
        close: closePage,
    });
    const close = vi.fn(async () => {
        events.emit('disconnected');
    });
    const browser = {
        connected: true,
        once: events.once.bind(events),
        newPage,
        close,
    } as unknown as Browser;
    return { browser, events, newPage, closePage, close };
}

test('measures queue wait at dequeue and keeps concurrent callbacks on their selected browser', async () => {
    const first = mockBrowser();
    vi.spyOn(puppeteer, 'launch').mockResolvedValueOnce(first.browser).mockImplementation(async () => mockBrowser().browser);

    let release!: () => void;
    let pageOpened!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const opened = new Promise<void>(resolve => { pageOpened = resolve; });
    const active = HtmlToPdfEndpoint.useBrowser(browser => HtmlToPdfEndpoint.usePage(browser, 'pdf', async () => {
        pageOpened();
        await gate;
    }), 'pdf');
    const waiting: Promise<Browser>[] = [];
    try {
        await opened;
        for (let i = 0; i < 3; i++) {
            await HtmlToPdfEndpoint.useBrowser(async browser => browser, 'prerender');
        }
        waiting.push(HtmlToPdfEndpoint.useBrowser(async browser => browser, 'pdf'));
        await HtmlToPdfEndpoint.useBrowser(async browser => browser, 'prerender');
        const busy = await scrape();
        expect(sample(busy, 'pages_active', 'operation="pdf"')).toBe(1);
        expect(sample(busy, 'queue_wait_milliseconds_count', 'operation="pdf"')).toBe(1);
        release();
        expect(await waiting[0]).toBe(first.browser);
        const idle = await scrape();
        expect(sample(idle, 'pages_active', 'operation="pdf"')).toBe(0);
        expect(sample(idle, 'queue_wait_milliseconds_count', 'operation="pdf"')).toBe(2);
        expect(sample(idle, 'queue_wait_milliseconds_sum', 'operation="pdf"')).toBeGreaterThan(0);
    } finally {
        release();
        await Promise.allSettled([active, ...waiting]);
    }
});

test('counts browser lifecycle failures and retries without recording a trace', async () => {
    const error = new Error('private browser error');
    const broken = mockBrowser();
    const healthy = mockBrowser();
    broken.newPage.mockRejectedValueOnce(error);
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

    broken.events.emit('disconnected');
    broken.close.mockRejectedValueOnce(error);
    await HtmlToPdfEndpoint.clearBrowser(broken.browser);
    await HtmlToPdfEndpoint.clearBrowser(healthy.browser);

    const text = await scrape();
    for (const stage of ['launch', 'page_open', 'page_close', 'disconnect', 'browser_close']) {
        expect(sample(text, 'browser_failures_total', `stage="${stage}"`)).toBe(1);
    }
    expect(sample(text, 'retries_total', 'operation="pdf"')).toBe(2);
    expect(sample(text, 'pages_active', 'operation="pdf"')).toBe(0);
    expect(text).not.toMatch(/private|getBrowser/);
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
        .mockRejectedValueOnce(error);
    const render = vi.spyOn(HtmlToPdfEndpoint, 'useBrowser').mockResolvedValue(cached);
    const get = () => PrerenderEndpoint.getUrlHtml(url, { retryCount: 2, startDate: new Date() });

    expect(await get()).toEqual(cached);
    expect(render).not.toHaveBeenCalled();
    expect(await get()).toEqual(cached);
    await expect(get()).rejects.toBe(error);
    await expect(get()).rejects.toBe(error);
    expect(render).toHaveBeenCalledTimes(2);

    const text = await scrape();
    for (const outcome of ['hit', 'miss', 'invalid', 'read_error', 'stored', 'write_error']) {
        expect(sample(text, 'prerender_cache_outcomes_total', `outcome="${outcome}"`)).toBe(1);
    }
    expect(text).not.toMatch(/private|example\.test/);
});
