import { isSpanContextValid, logs, SeverityNumber, SpanStatusCode, TraceFlags, trace } from '@opentelemetry/api';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, SimpleError } from '@stamhoofd/common-errors';
import { verifyInternalSignature } from '@stamhoofd/backend-env';
import { continueHttpRequest } from '@stamhoofd/backend-middleware';
import { QueueHandler } from '@stamhoofd/queues';
import formidable from 'formidable';
import { firstValues } from 'formidable/src/helpers/firstValues.js';
import { promises as fs } from 'fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'puppeteer';
import puppeteer from 'puppeteer';

import { FileCache } from '../helpers/FileCache.js';
import { htmlToPdfRoute } from '../helpers/traceRendererHttpRequest.js';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

const tracer = trace.getTracer('@stamhoofd/backend-renderer');

type Params = Record<string, never>;
type Body = undefined;
type Query = undefined;
type ResponseBody = Uint8Array;

/** Only the sampled W3C traceparent can be authenticated by a PDF render grant. */
function authenticatedRenderParent(request: Request, grant: string) {
    const traceparent = request.headers.traceparent;
    const proof = request.headers['x-stam-render-trace'];
    if (typeof traceparent !== 'string' || traceparent.length !== 55
        || typeof proof !== 'string' || proof.length !== 44 || !/^[a-z0-9+/]{43}=$/i.test(proof)) {
        return;
    }

    const match = /^00-([a-f0-9]{32})-([a-f0-9]{16})-01$/.exec(traceparent);
    if (!match || !verifyInternalSignature(proof, 'renderer-trace-v1', grant, traceparent)) {
        return;
    }

    const parent = { traceId: match[1]!, spanId: match[2]!, traceFlags: TraceFlags.SAMPLED, isRemote: true };
    return isSpanContextValid(parent) ? parent : undefined;
}

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class HtmlToPdfEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, htmlToPdfRoute, {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    /**
     * Reads multipart HTML into memory and removes the request's upload directory
     * whether parsing succeeds or fails, before signature verification or rendering.
     * Returns PDF bytes after rendering and caching the signed resource version.
     * The html-to-pdf grant binds the HTML bytes, cache ID, version and expiry;
     * expired grants or expiries beyond the next minute are rejected before rendering.
     */
    async handle(request: DecodedRequest<Params, Query, Body>) {
        const uploadDir = await fs.mkdtemp(join(tmpdir(), 'stamhoofd-renderer-'));
        const form = formidable({
            uploadDir,
            maxTotalFileSize: 20 * 1024 * 1024,
            keepExtensions: false,
            maxFiles: 1,
        });

        const { html, cacheId, timestamp, signature, expires } = await new Promise<{ html: string; cacheId: string; timestamp: Date; signature: string; expires: string }>((resolve, reject) => {
            if (!request.request.request) {
                reject(new SimpleError({
                    code: 'invalid_request',
                    message: 'Invalid request',
                    statusCode: 500,
                }));
                return;
            }

            // eslint-disable-next-line @typescript-eslint/no-misused-promises
            form.parse(request.request.request, async (err: Error, fieldsMultiple, files) => {
                if (err) {
                    reject(err);
                    return;
                }
                if (!files.html || files.html.length !== 1) {
                    reject(new SimpleError({
                        code: 'missing_field',
                        message: 'Field html is required',
                        field: 'html',
                    }));
                    return;
                }
                const fields = firstValues(form, fieldsMultiple);
                const expires: unknown = fields.expires;

                if (typeof expires !== 'string' || !/^\d+$/.test(expires)) {
                    reject(new SimpleError({ code: 'invalid_signature', message: 'Missing expiration', statusCode: 403 }));
                    return;
                }

                if (!fields.signature || typeof fields.signature !== 'string') {
                    reject(new SimpleError({
                        code: 'missing_field',
                        message: 'Field signature is required',
                        field: 'signature',
                    }));
                    return;
                }
                if (!fields.cacheId || typeof fields.cacheId !== 'string') {
                    reject(new SimpleError({
                        code: 'missing_field',
                        message: 'Field cacheId is required',
                        field: 'cacheId',
                    }));
                    return;
                }
                if (!fields.timestamp || typeof fields.timestamp !== 'string') {
                    reject(new SimpleError({
                        code: 'missing_field',
                        message: 'Field timestamp is required',
                        field: 'timestamp',
                    }));
                    return;
                }

                let html;
                try {
                    html = await fs.readFile(files.html[0].filepath, 'utf8');
                } catch (e) {
                    reject(new SimpleError({
                        code: 'invalid_field',
                        message: 'Could not read html',
                        field: 'html',
                    }));
                    return;
                }

                resolve({
                    html,
                    expires,
                    signature: fields.signature,
                    cacheId: fields.cacheId,
                    timestamp: new Date(parseInt(fields.timestamp as string)),
                });
                return;
            });
        }).finally(async () => {
            // A private directory also covers partial files omitted from failed parse results.
            await fs.rm(uploadDir, { recursive: true, force: true });
        });

        // Verify signature first
        if (Number(expires) <= Date.now() || Number(expires) > Date.now() + 60000
            || !verifyInternalSignature(signature, 'html-to-pdf', cacheId, timestamp.getTime().toString(), expires, html)) {
            throw new SimpleError({
                code: 'invalid_signature',
                message: 'Invalid signature',
            });
        }

        return continueHttpRequest(authenticatedRenderParent(request.request, signature), () =>
            this.renderResponse(html, cacheId, timestamp),
        );
    }

    /** Renders and caches the PDF after grant verification, then returns a non-cacheable HTTP response. */
    private async renderResponse(html: string, cacheId: string, timestamp: Date) {
        let pdf: Uint8Array | null = null;
        try {
            pdf = await this.htmlToPdf(html, { retryCount: 2, startDate: new Date() });
        } catch (error) {
            logger.emit({ severityNumber: SeverityNumber.ERROR, body: 'PDF rendering failed', attributes: { errorType: errorDiagnostics(error).errorType } });
        }
        if (!pdf) {
            throw new SimpleError({
                code: 'internal_error',
                message: 'Could not generate pdf',
            });
        }
        await FileCache.write(cacheId, timestamp, pdf);
        const response = new Response(pdf);
        response.headers['Cache-Control'] = 'no-store';
        response.headers['Content-Type'] = 'application/pdf';
        response.headers['Content-Length'] = pdf.byteLength.toString();
        return response;
    }

    static browsers: ({ browser: Browser; count: number } | null)[] = [null, null, null, null];
    static nextBrowserIndex = 0;

    static async useBrowser<T>(callback: (browser: Browser) => Promise<T>): Promise<T> {
        logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Requesting browser' });
        this.nextBrowserIndex++;
        if (this.nextBrowserIndex >= this.browsers.length) {
            this.nextBrowserIndex = 0;
        }
        return await QueueHandler.schedule({
            queue: 'getBrowser',
            id: String(this.nextBrowserIndex),
            handler: async () => {
                if (!this.browsers[this.nextBrowserIndex]) {
                    this.browsers[this.nextBrowserIndex] = { browser: await puppeteer.launch({}), count: 0 };
                }
                const browser = this.browsers[this.nextBrowserIndex]!;
                if (browser.count > 50 || !browser.browser.connected) {
                    try {
                        await browser.browser.close();
                    } catch (error) {
                        logger.emit({ severityNumber: SeverityNumber.ERROR, body: 'Renderer browser close failed', attributes: { errorType: errorDiagnostics(error).errorType } });
                    }
                    this.browsers[this.nextBrowserIndex] = { browser: await puppeteer.launch({}), count: 0 };
                }

                return await callback(browser.browser);
            },
        });
    }

    static async clearBrowser(browser: Browser) {
        try {
            await browser.close();
        } catch (error) {
            logger.emit({ severityNumber: SeverityNumber.ERROR, body: 'Renderer browser close failed', attributes: { errorType: errorDiagnostics(error).errorType } });
        }
        const i = this.browsers.findIndex(b => b?.browser === browser);
        if (i >= 0) {
            this.browsers[i] = null;
        }
    }

    async htmlToPdf(html: string, options: { retryCount: number; startDate: Date }): Promise<Uint8Array | null> {
        const response = await HtmlToPdfEndpoint.useBrowser(browser =>
            tracer.startActiveSpan('pdf.render', async (span) => {
                try {
                    const retry = 2 - options.retryCount;
                    if (Number.isInteger(retry) && retry >= 0 && retry <= 2) {
                        span.setAttribute('retry.count', retry);
                    }
                    // Create a new page
                    const page = await browser.newPage();
                    await page.setJavaScriptEnabled(false);
                    await page.emulateMediaType('screen');
                    await page.setContent(html, { waitUntil: 'load' });

                    // Downlaod the PDF
                    const pdf = await page.pdf({
                        // path: directory + this.id + '.pdf',
                        margin: { top: '50px', right: '50px', bottom: '50px', left: '50px' },
                        printBackground: true,
                        format: 'A4',
                        preferCSSPageSize: true,
                        displayHeaderFooter: false,
                    });
                    await page.close();

                    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Rendered document pdf' });
                    return pdf;
                } catch (error) {
                    span.setAttribute('error.type', 'render');
                    span.setStatus({ code: SpanStatusCode.ERROR });
                    logger.emit({ severityNumber: SeverityNumber.ERROR, body: 'Failed to render document pdf', attributes: { errorType: errorDiagnostics(error).errorType } });
                    return null;
                } finally {
                    span.end();
                }
            }),
        );
        if (response === null && options.retryCount > 0 && new Date().getTime() - options.startDate.getTime() < 15000) {
            // Retry
            return await this.htmlToPdf(html, { ...options, retryCount: options.retryCount - 1 });
        }
        return response;
    }
}
