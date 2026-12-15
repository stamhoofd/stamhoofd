import { isSpanContextValid, logs, SeverityNumber, SpanStatusCode, TraceFlags, trace } from '@opentelemetry/api';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { verifyInternalSignature } from '@stamhoofd/backend-env';
import { continueHttpRequest } from '@stamhoofd/backend-middleware';
import formidable from 'formidable';
import { firstValues } from 'formidable/src/helpers/firstValues.js';
import { promises as fs } from 'fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BrowserPool } from '../classes/BrowserPool.js';
import { FileCache } from '../helpers/FileCache.js';
import { rendererMetrics } from '../helpers/rendererMetrics.js';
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

/** Verifies a signed HTML render grant and returns the generated PDF. */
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
    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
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
    private async renderResponse(html: string, cacheId: string, timestamp: Date): Promise<Response<ResponseBody>> {
        let pdf: Uint8Array | null = null;
        try {
            pdf = await this.htmlToPdf(html, { retryCount: 2, startDate: new Date() });
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.renderer.pdf',
                logger,
                body: 'PDF rendering failed',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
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

    /**
     * Retry page failures only after releasing the browser. Return `null` when
     * the retry count or time budget runs out. Browser launch errors propagate.
     */
    async htmlToPdf(html: string, options: { retryCount: number; startDate: Date }): Promise<Uint8Array | null> {
        let renderError: unknown;
        const response = await BrowserPool.useBrowser(browser =>
            tracer.startActiveSpan('pdf.render', async (span) => {
                try {
                    const retry = 2 - options.retryCount;
                    if (Number.isInteger(retry) && retry >= 0 && retry <= 2) {
                        span.setAttribute('retry.count', retry);
                    }
                    const pdf = await BrowserPool.usePage(browser, 'pdf', async (page) => {
                        await page.setJavaScriptEnabled(false);
                        await page.emulateMediaType('screen');
                        await page.setContent(html, { waitUntil: 'load' });
                        return await page.pdf({
                            margin: { top: '50px', right: '50px', bottom: '50px', left: '50px' },
                            printBackground: true,
                            format: 'A4',
                            preferCSSPageSize: true,
                            displayHeaderFooter: false,
                        });
                    });

                    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Rendered document pdf' });
                    return pdf;
                } catch (error) {
                    renderError = error;
                    span.setAttribute('error.type', 'render');
                    span.setStatus({ code: SpanStatusCode.ERROR });
                    return null;
                } finally {
                    span.end();
                }
            }), 'pdf');
        if (response === null) {
            const retry = options.retryCount > 0 && new Date().getTime() - options.startDate.getTime() < 15000;
            const failure = {
                body: 'Failed to render document pdf',
                attributes: { errorType: errorDiagnostics(renderError).errorType },
            };
            if (retry) {
                logger.emit({ ...failure, severityNumber: SeverityNumber.WARN });
                rendererMetrics.recordRetry('pdf');
                return await this.htmlToPdf(html, { ...options, retryCount: options.retryCount - 1 });
            }
            void reportException({
                error: renderError,
                boundary: 'backend.renderer.pdf',
                logger,
                ...failure,
            });
        }
        return response;
    }
}
