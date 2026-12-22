import { context, logs, propagation, SeverityNumber, SpanStatusCode, trace } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { signInternal } from '@stamhoofd/backend-env';
import { setExceptionReporter } from '@stamhoofd/common-errors';
import { initializeTelemetry } from '@stamhoofd/node-application';
import { Router, RouterServer } from '@stamhoofd/node-endpoints';
import { Version } from '@stamhoofd/structures';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { rm } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { join } from 'node:path';
import type { Browser, Page } from 'puppeteer';
import { traceRendererHttpRequest } from '../helpers/traceRendererHttpRequest.js';
import { FileCache } from '../helpers/FileCache.js';
import { BrowserPool } from '../classes/BrowserPool.js';
import { HtmlToPdfEndpoint } from './HtmlToPdfEndpoint.js';

describe('render request trace parentage', () => {
    const traceId = '12345678901234567890123456789012';
    const spanId = '1234567890123456';
    const sampledParent = `00-${traceId}-${spanId}-01`;
    const exporter = new InMemorySpanExporter();
    const endpoint = new HtmlToPdfEndpoint();
    const router = new Router();
    router.endpoints.push(endpoint);
    const app = new RouterServer(router);
    app.wrapHttpRequest = traceRendererHttpRequest;
    const server = createServer((req, res) => void app.requestListener(req, res));
    let url: string;
    let telemetry: ReturnType<typeof initializeTelemetry>;

    /** Builds the multipart request used to exercise grant and trace-parent verification. */
    function renderForm(html: string, cacheId: string, timestamp: string, expires: string, grant: string) {
        const form = new FormData();
        form.set('html', new Blob([html], { type: 'text/html' }));
        form.set('cacheId', cacheId);
        form.set('timestamp', timestamp);
        form.set('expires', expires);
        form.set('signature', grant);
        return form;
    }

    beforeAll(async () => {
        telemetry = initializeTelemetry('renderer', { traces: () => new SimpleSpanProcessor({ exporter }) });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
        url = `http://127.0.0.1:${address.port}/v${Version}/html-to-pdf`;
    });

    afterAll(async () => {
        await new Promise<void>(resolve => server.close(() => resolve()));
        await telemetry.shutdown();
        context.disable();
        propagation.disable();
        trace.disable();
    });

    afterEach(() => {
        exporter.reset();
        setExceptionReporter(undefined);
        vi.restoreAllMocks();
    });

    test.each([
        'valid parent',
        'missing proof',
        'different parent',
        'different grant',
        'record-only parent',
        'invalid trace ID',
        'expired grant',
        'malformed multipart',
    ])('handles a render request with %s', async (mode) => {
        const html = '<html>Private document content</html>';
        const cacheId = 'private-cache-key';
        const timestamp = '2000';
        const expires = String(Date.now() + (mode === 'expired grant' ? -1000 : 50_000));
        const grant = signInternal('html-to-pdf', cacheId, timestamp, expires, html);
        let parent = sampledParent;
        if (mode === 'record-only parent') parent = `00-${traceId}-${spanId}-00`;
        if (mode === 'invalid trace ID') parent = `00-${'0'.repeat(32)}-${spanId}-01`;
        const proof = signInternal(
            'renderer-trace-v1',
            mode === 'different grant' ? 'other-grant' : grant,
            mode === 'different parent' ? `00-${traceId}-f${spanId.slice(1)}-01` : parent,
        );
        const headers = new Headers({
            traceparent: parent,
            tracestate: 'vendor=private',
            baggage: 'private=detail',
        });
        if (mode !== 'missing proof') headers.set('x-stam-render-trace', proof);

        const render = vi.spyOn(endpoint, 'htmlToPdf').mockImplementation(async () => {
            expect(trace.getActiveSpan()?.spanContext().traceId === traceId).toBe(mode === 'valid parent');
            expect(trace.getActiveSpan()?.spanContext().traceState).toBeUndefined();
            expect(propagation.getActiveBaggage()).toBeUndefined();
            return Buffer.from('PDF');
        });
        vi.spyOn(FileCache, 'write').mockResolvedValue();
        if (mode === 'malformed multipart') headers.set('content-type', 'multipart/form-data');
        const response = await fetch(url, {
            method: 'POST',
            body: renderForm(html, cacheId, timestamp, expires, grant),
            headers,
        });
        const body = await response.text();
        if (mode === 'expired grant' || mode === 'malformed multipart') {
            expect(response.ok).toBe(false);
            expect(render).not.toHaveBeenCalled();
        } else {
            expect(response.status).toBe(200);
            expect(body).toBe('PDF');
            expect(render).toHaveBeenCalledTimes(1);
        }

        await expect.poll(() => exporter.getFinishedSpans().length).toBe(1);
        const [span] = exporter.getFinishedSpans();
        expect(span!.name).toBe('POST HtmlToPdfEndpoint');
        expect(span!.parentSpanContext?.spanId).toBe(mode === 'valid parent' ? spanId : undefined);
        expect(span!.spanContext().traceId === traceId).toBe(mode === 'valid parent');
        expect(span!.attributes).toMatchObject({
            'stamhoofd.endpoint.name': 'HtmlToPdfEndpoint',
            'http.response.status_code': response.status,
        });
        expect(JSON.stringify(span!.attributes)).not.toContain('private');
    });

    test('ends an independent server span when the client aborts during multipart parsing', async () => {
        const started = once(server, 'request');
        const client = request(url, {
            method: 'POST',
            headers: {
                'content-type': 'multipart/form-data; boundary=renderer-test',
                'content-length': '4096',
                'traceparent': sampledParent,
                'x-stam-render-trace': signInternal('renderer-trace-v1', 'incomplete-grant', sampledParent),
            },
        });
        client.on('error', () => {});
        client.write('--renderer-test\r\n');
        await started;
        client.destroy();

        await expect.poll(() => exporter.getFinishedSpans().length).toBe(1);
        const [span] = exporter.getFinishedSpans();
        expect(span!.name).toBe('POST HtmlToPdfEndpoint');
        expect(span!.parentSpanContext).toBeUndefined();
        expect(span!.spanContext().traceId).not.toBe(traceId);
        expect(span!.status.code).toBe(SpanStatusCode.ERROR);
    });

    test('records the failed render attempt and its retry under the authenticated request', async () => {
        const report = vi.fn();
        setExceptionReporter(report);
        const pdf = vi.fn<Page['pdf']>().mockRejectedValueOnce(new Error('private browser error')).mockResolvedValueOnce(Buffer.from('PDF'));
        const close = vi.fn<Page['close']>().mockResolvedValue(undefined);
        const browser = {
            newPage: async (): Promise<Partial<Page>> => ({
                setJavaScriptEnabled: vi.fn<Page['setJavaScriptEnabled']>().mockResolvedValue(undefined),
                emulateMediaType: vi.fn<Page['emulateMediaType']>().mockResolvedValue(undefined),
                setContent: vi.fn<Page['setContent']>().mockResolvedValue(undefined),
                pdf,
                close,
            }),
        } as unknown as Browser;
        vi.spyOn(BrowserPool, 'useBrowser').mockImplementation(callback => callback(browser));
        vi.spyOn(FileCache, 'write').mockResolvedValue();

        const html = '<html>Private document content</html>';
        const cacheId = 'private-cache-key';
        const timestamp = '2000';
        const expires = String(Date.now() + 50_000);
        const grant = signInternal('html-to-pdf', cacheId, timestamp, expires, html);
        const response = await fetch(url, {
            method: 'POST',
            body: renderForm(html, cacheId, timestamp, expires, grant),
            headers: {
                'traceparent': sampledParent,
                'x-stam-render-trace': signInternal('renderer-trace-v1', grant, sampledParent),
            },
        });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('PDF');
        expect(close).toHaveBeenCalledTimes(2);
        expect(report).not.toHaveBeenCalled();

        await expect.poll(() => exporter.getFinishedSpans().length).toBe(3);
        const spans = exporter.getFinishedSpans();
        const requestSpan = spans.find(span => span.name === 'POST HtmlToPdfEndpoint')!;
        const attempts = spans.filter(span => span.name === 'pdf.render');
        expect(requestSpan.parentSpanContext?.spanId).toBe(spanId);
        for (const attempt of attempts) {
            expect(attempt.parentSpanContext?.spanId).toBe(requestSpan.spanContext().spanId);
        }
        expect(attempts.map(span => span.attributes)).toEqual([
            { 'retry.count': 0, 'error.type': 'render' },
            { 'retry.count': 1 },
        ]);
        expect(attempts.map(span => span.status)).toEqual([
            { code: SpanStatusCode.ERROR },
            { code: SpanStatusCode.UNSET },
        ]);
    });

    test('warns during PDF retries and reports the final error once', async ({ onTestFinished }) => {
        const report = vi.fn();
        setExceptionReporter(report);
        const emit = vi.fn<(record: LogRecord) => void>();
        logs.setGlobalLoggerProvider({
            getLogger: name => ({
                emit: name === '@stamhoofd/backend-renderer' ? emit : () => {},
                enabled: () => true,
            }),
        });
        onTestFinished(() => logs.disable());
        const finalError = new Error('Final browser error');
        const pdf = vi.fn<Page['pdf']>()
            .mockRejectedValueOnce(new Error('First browser error'))
            .mockRejectedValueOnce(new Error('Second browser error'))
            .mockRejectedValueOnce(finalError);
        const close = vi.fn<Page['close']>().mockResolvedValue(undefined);
        const browser = {
            newPage: async (): Promise<Partial<Page>> => ({
                setJavaScriptEnabled: vi.fn<Page['setJavaScriptEnabled']>().mockResolvedValue(undefined),
                emulateMediaType: vi.fn<Page['emulateMediaType']>().mockResolvedValue(undefined),
                setContent: vi.fn<Page['setContent']>().mockResolvedValue(undefined),
                pdf,
                close,
            }),
        } as unknown as Browser;
        vi.spyOn(BrowserPool, 'useBrowser').mockImplementation(callback => callback(browser));

        const html = '<html>Document</html>';
        const cacheId = 'failed-document';
        const timestamp = '2000';
        const expires = String(Date.now() + 50_000);
        const grant = signInternal('html-to-pdf', cacheId, timestamp, expires, html);
        const response = await fetch(url, {
            method: 'POST',
            body: renderForm(html, cacheId, timestamp, expires, grant),
        });
        expect(response.ok).toBe(false);
        await response.text();
        expect(pdf).toHaveBeenCalledTimes(3);
        expect(close).toHaveBeenCalledTimes(3);
        expect(report).toHaveBeenCalledExactlyOnceWith('backend.renderer.pdf', finalError);
        expect(report.mock.calls[0][1]).toBe(finalError);

        const renderFailures = emit.mock.calls
            .map(([record]) => record)
            .filter(record => record.body === 'Failed to render document pdf');
        expect(renderFailures.map(record => record.severityNumber)).toEqual([
            SeverityNumber.WARN,
            SeverityNumber.WARN,
            SeverityNumber.ERROR,
        ]);
        expect(renderFailures[2]).toMatchObject({
            eventName: 'exception.reported',
            attributes: {
                'exception.boundary': 'backend.renderer.pdf',
                'exception.type': 'Error',
            },
        });
    });

    test('renders a signed synthetic document in Chromium over HTTP and caches the PDF', async () => {
        const html = '<!doctype html><html><body><h1>Renderer smoke test</h1></body></html>';
        const cacheId = `renderer-smoke-${randomUUID()}`;
        const timestamp = String(Date.now());
        const expires = String(Date.now() + 50_000);
        const grant = signInternal('html-to-pdf', cacheId, timestamp, expires, html);
        try {
            const response = await fetch(url, {
                method: 'POST',
                body: renderForm(html, cacheId, timestamp, expires, grant),
                redirect: 'error',
                signal: AbortSignal.timeout(20_000),
            });
            expect(response.status).toBe(200);
            expect(response.headers.get('content-type')).toBe('application/pdf');
            const pdf = Buffer.from(await response.arrayBuffer());
            expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
            expect(pdf.subarray(-10).toString().trimEnd()).toMatch(/%%EOF$/);
            expect(await FileCache.read(cacheId, new Date(Number(timestamp)))).toEqual(pdf);
        } finally {
            await BrowserPool.closeAll();
            await rm(join(STAMHOOFD.CACHE_PATH!, cacheId), { recursive: true, force: true });
        }
    });
});
