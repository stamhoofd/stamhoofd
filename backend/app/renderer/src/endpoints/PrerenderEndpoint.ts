import { logs, SeverityNumber } from '@opentelemetry/api';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, isSimpleError, reportException, SimpleError } from '@stamhoofd/common-errors';

import type { Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, field, URLDecoder } from '@stamhoofd/common-encoding';
import type { Page } from 'puppeteer';
import { TrustedIPWhitelist } from '../classes/TrustedIPWhitelist.js';
import { rendererMetrics } from '../helpers/rendererMetrics.js';
import { TTLFileCache } from '../helpers/TTLFileCache.js';
import { BrowserPool } from '../classes/BrowserPool.js';
import { DestinationPolicy } from '../classes/DestinationPolicy.js';
import { FrontendServerAddresses } from '../classes/FrontendServerAddresses.js';
import { RenderBlockedError, RenderGuard } from '../classes/RenderGuard.js';
import { isIP } from 'node:net';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

type Params = Record<string, never>;
type Body = undefined;
class Query extends AutoEncoder {
    @field({ decoder: new URLDecoder() })
    url: URL;
}

type Data = {
    html: string;
    headers: Record<string, string>;
    statusCode: number;
};

type ResponseBody = string;

/** Serves cached or browser-rendered HTML to crawlers allowed by the renderer. */
export class PrerenderEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = Query as Decoder<Query>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/prerender', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    /** Check caller access before looking up the URL without tracking parameters. */
    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        // Only trusted IPs (legitimate crawlers/bots) may trigger a (potentially expensive)
        // prerender. Throws a 403 for non-whitelisted IPs when whitelisting is enabled.
        TrustedIPWhitelist.shared.assertAllowed(request.request.getIP());

        if (!FrontendServerAddresses.shared.configured) {
            PrerenderEndpoint.reportMissingServerAddresses();
            throw new SimpleError({
                statusCode: 403,
                code: 'prerender_disabled',
                message: 'Prerendering is not configured',
            });
        }

        if (PrerenderEndpoint.urlRejection(request.query.url) !== null) {
            // 403 and not 400: the web server only falls back to the normal page on 403 and 5xx.
            throw new SimpleError({
                statusCode: 403,
                code: 'invalid_url',
                message: 'This URL cannot be prerendered',
                field: 'url',
            });
        }

        // Strip click/campaign tracking parameters (e.g. ?fbclid) so we don't render and cache
        // a separate copy of the same page for every unique tracking value.
        const url = PrerenderEndpoint.stripTrackingParams(request.query.url.href);

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Prerendering page' });

        let data: Data | null = null;
        try {
            data = await PrerenderEndpoint.getUrlHtml(url, { retryCount: 2, startDate: new Date() });
        } catch (error) {
            if (isSimpleError(error)) {
                throw error;
            }
            void reportException({
                error,
                boundary: 'backend.renderer.prerender',
                logger,
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }
        if (!data) {
            throw new SimpleError({
                statusCode: 503,
                code: 'unavailable',
                message: 'Could not prerender',
            });
        }
        const response = new Response(data.html);
        data.headers['content-type'] = 'text/html';
        response.headers = data.headers;
        response.status = data.statusCode;
        return response;
    }

    /** Our own web servers may be on a private network, so their addresses pass the destination filter. */
    static readonly destinationPolicy = new DestinationPolicy(ip => FrontendServerAddresses.shared.includes(ip));

    private static missingServerAddressesReported = false;

    /** Report the missing setting once per process: every request is refused until it is set. */
    private static reportMissingServerAddresses(): void {
        if (this.missingServerAddressesReported) {
            return;
        }
        this.missingServerAddressesReported = true;
        void reportException({
            error: new Error('PRERENDER_ALLOWED_SERVER_IPS is not set'),
            boundary: 'backend.renderer.prerender_config',
            logger,
            body: 'Prerendering is disabled: PRERENDER_ALLOWED_SERVER_IPS lists no web server addresses',
        });
    }

    static readonly CACHE_TTL_MS = 60 * 1000 * 60 * 12; // 12 hours
    static fileCache = new TTLFileCache('prerender', this.CACHE_TTL_MS);

    /**
     * Response headers we never copy from the prerendered page onto our own response
     */
    static readonly SKIPPED_HEADERS = new Set([
        'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer',
        'transfer-encoding', 'upgrade', 'via', 'content-length', 'content-encoding', 'set-cookie', 'server',
        'content-security-policy',
    ]);

    /**
     * Query parameters used purely for click/campaign tracking. They never influence the
     * rendered page, so we drop them before requesting and caching the prerender. This keeps
     * the cache from fragmenting into near-identical entries (one per ?fbclid, ?gclid, ...).
     */
    static readonly TRACKING_QUERY_PARAMS = new Set([
        'fbclid', // Facebook
        'gclid', // Google Ads
        'gclsrc', // Google Ads
        'dclid', // Google DoubleClick
        'wbraid', // Google Ads
        'gbraid', // Google Ads
        'msclkid', // Microsoft / Bing Ads
        'yclid', // Yandex
        'twclid', // Twitter / X
        'ttclid', // TikTok
        'igshid', // Instagram
        'mc_cid', // Mailchimp
        'mc_eid', // Mailchimp
        '_hsenc', // HubSpot
        '_hsmi', // HubSpot
        'vero_id', // Vero
        'vero_conv', // Vero
        'oly_anon_id', // Omeda
        'oly_enc_id', // Omeda
        '_openstat', // Openstat
    ]);

    /**
     * Any query parameter whose name starts with one of these prefixes is treated as tracking
     * (e.g. utm_source, utm_medium, pk_campaign, mtm_kwd).
     */
    static readonly TRACKING_QUERY_PREFIXES = ['utm_', 'pk_', 'piwik_', 'mtm_', 'matomo_'];

    static isTrackingParam(key: string): boolean {
        const l = key.toLowerCase();
        if (this.TRACKING_QUERY_PARAMS.has(l)) {
            return true;
        }
        return this.TRACKING_QUERY_PREFIXES.some(prefix => l.startsWith(prefix));
    }

    /**
     * Remove tracking query parameters from a URL. Returns the original string untouched when it
     * isn't a valid absolute URL or when there is nothing to strip (so the common case keeps its
     * exact formatting).
     */
    static stripTrackingParams(rawUrl: string): string {
        let parsed: URL;
        try {
            parsed = new URL(rawUrl);
        } catch {
            return rawUrl;
        }

        let changed = false;
        for (const key of [...parsed.searchParams.keys()]) {
            if (this.isTrackingParam(key)) {
                parsed.searchParams.delete(key);
                changed = true;
            }
        }

        if (!changed) {
            return rawUrl;
        }
        return parsed.href;
    }

    /**
     * Legitimate prerender URLs are pages of our own frontends: https on the default port,
     * addressed by name. Returns why a URL is not such a page, or null when it may be rendered.
     * Whether the host is really ours is decided after loading, by the server that answered.
     */
    static urlRejection(url: URL): 'scheme' | 'credentials' | 'port' | 'host' | null {
        if (url.protocol !== 'https:') {
            return 'scheme';
        }
        if (url.username !== '' || url.password !== '') {
            return 'credentials';
        }
        if (url.port !== '') {
            return 'port';
        }

        const host = url.hostname.toLowerCase().replace(/\.+$/, '');
        // The URL parser turns numeric hosts ("2130706433", "0x7f.1") into a plain IPv4 address.
        if (host.startsWith('[') || isIP(host) !== 0 || !host.includes('.')) {
            return 'host';
        }

        return null;
    }

    /** Normalizes literal header keys in a Map, returning the object required by the HTTP boundary. */
    static cleanHeaders(headers: Record<string, string | undefined>): Record<string, string> {
        const cleanedHeaders = new Map<string, string>();
        for (const key of Object.keys(headers)) {
            const rawValue = headers[key];
            if (typeof rawValue !== 'string' || !rawValue) {
                continue;
            }
            const l = key.toLowerCase();
            if (this.SKIPPED_HEADERS.has(l)) {
                continue;
            }
            if (/[\r\n]/.test(rawValue)) {
                continue;
            }
            cleanedHeaders.set(l, rawValue);
        }
        return Object.fromEntries(cleanedHeaders);
    }

    /**
     * Check the cache before each render attempt, including retries. A concurrent
     * render may have populated it since the previous attempt released its browser.
     * A failing cache is reported, but never prevents the page from being rendered or returned.
     * Return `null` when page rendering fails and no further retry is allowed.
     */
    static async getUrlHtml(url: string, options: { retryCount: number; startDate: Date }): Promise<Data | null> {
        const existing = await this.fileCache.checkCache(url, this.CACHE_TTL_MS).catch((error: unknown) => {
            rendererMetrics.recordCacheOutcome('read_error');
            void reportException({
                error,
                boundary: 'backend.renderer.cache_read',
                logger,
                body: 'Failed to read prerender cache',
            });
            return undefined;
        });
        if (existing === null) {
            rendererMetrics.recordCacheOutcome('miss');
        } else if (existing !== undefined) {
            try {
                const d = JSON.parse(existing);

                if (typeof d === 'object' && d !== null && 'html' in d && 'statusCode' in d && 'headers' in d) {
                    rendererMetrics.recordCacheOutcome('hit');
                    return d;
                } else {
                    logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Invalid cached prerender data' });
                }
            } catch (error) {
                logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Prerender cache parse failed', attributes: { errorType: errorDiagnostics(error).errorType } });
            }
            rendererMetrics.recordCacheOutcome('invalid');
        }

        let renderError: unknown;
        const response = await BrowserPool.useBrowser(browser =>
            BrowserPool.usePage(browser, 'prerender', async (page, proxy) => {
                await page.setUserAgent({
                    userAgent: 'prerender',
                });

                await page.setJavaScriptEnabled(true);
                await page.emulateMediaType('screen');

                // Checks the requests of this page against the destination policy and skips
                // images, fonts and media: we only need the HTML.
                const guard = await RenderGuard.attach(page, 'prerender', proxy);
                return await PrerenderEndpoint.renderPage(page, guard, url).catch((error: unknown) => guard.rethrow(error));
            }, PrerenderEndpoint.destinationPolicy).catch((error: unknown) => {
                renderError = error;
                return null;
            }), 'prerender');

        // A refused destination stays refused: do not retry.
        if (renderError instanceof RenderBlockedError) {
            throw new SimpleError({
                statusCode: 403,
                code: 'blocked_destination',
                message: 'This URL cannot be prerendered',
            });
        }

        // Retry logic
        if (response === null) {
            const retry = options.retryCount > 0 && Date.now() - options.startDate.getTime() < 15000;
            if (renderError !== undefined) {
                const failure = {
                    body: 'Failed to render URL',
                    attributes: { errorType: errorDiagnostics(renderError).errorType },
                };
                if (retry) {
                    logger.emit({ ...failure, severityNumber: SeverityNumber.WARN });
                } else {
                    void reportException({
                        error: renderError,
                        boundary: 'backend.renderer.prerender',
                        logger,
                        ...failure,
                    });
                }
            }
            if (retry) {
                rendererMetrics.recordRetry('prerender');
                return this.getUrlHtml(url, { ...options, retryCount: options.retryCount - 1 });
            }
            return null;
        }

        // Store in cache
        try {
            await this.fileCache.cacheFile(url, JSON.stringify(response));
            rendererMetrics.recordCacheOutcome('stored');
        } catch (error) {
            rendererMetrics.recordCacheOutcome('write_error');
            void reportException({
                error,
                boundary: 'backend.renderer.cache_write',
                logger,
                body: 'Failed to write prerender cache',
            });
        }
        return response;
    }

    /** Load the URL in a guarded page and return its HTML once the checks on the document pass. */
    private static async renderPage(page: Page, guard: RenderGuard, url: string): Promise<Data | null> {
        // Navigate and wait until network is quiet
        const gotoResponse = await page.goto(url, {
            waitUntil: 'networkidle0',
            timeout: 30000,
        }).catch((error: unknown) => {
            // A name that does not resolve may be a temporary DNS failure: leave that to the retries.
            if (guard.blockedNavigationReason !== null && guard.blockedNavigationReason !== 'unresolvable') {
                throw new RenderBlockedError(guard.blockedNavigationReason);
            }
            throw error;
        });

        // ── httpHeaders ───────────────────────────────────────────────
        // Read prerender meta tags and honour status/header overrides.
        // e.g. <meta name="prerender-status-code" content="404">
        //      <meta name="prerender-header" content="Location: /new-url">
        const statusCode = gotoResponse?.status() ?? 200;
        const metaStatusCode = await page
            .evaluate(() => {
                const el = document.querySelector('meta[name="prerender-status-code"]');
                return el ? parseInt(el.getAttribute('content') ?? '', 10) : null;
            })
            .catch(() => null);

        const headers = gotoResponse?.headers();

        let effectiveStatus = metaStatusCode ?? statusCode;
        // Surface the status so callers can act on it if needed
        let metaLocation: string | undefined = undefined;
        if (effectiveStatus === 301 || effectiveStatus === 302) {
            const dmetaLocation = await page
                .evaluate(() => {
                    const el = document.querySelector('meta[name="prerender-header"][content^="Location"]');
                    return el ? el.getAttribute('content')?.replace(/^Location:\s*/i, '') : null;
                });
            if (dmetaLocation) {
                metaLocation = dmetaLocation;
            } else {
                void reportException({
                    error: new Error('Prerender redirect is missing a Location header'),
                    boundary: 'backend.renderer.prerender_redirect',
                    logger,
                    body: 'Missing Location header',
                });
                effectiveStatus = 500;
            }
        }

        // ── removeScriptTags + removePreloads ─────────────────────────
        // Strip <script> tags and <link rel="preload|modulepreload"> from the DOM
        await page.evaluate(() => {
            // Remove all script tags
            document.querySelectorAll('script').forEach(el => el.remove());

            // Remove preload / modulepreload link tags (removePreloads plugin)
            document.querySelectorAll('link[rel="preload"][as="script"], link[rel="prefetch"][as="script"], link[rel="prefetch"][as="style"], link[rel="modulepreload"][as="script"]')
                .forEach(el => el.remove());
        });

        // Ibject <base href="url here" />

        if (STAMHOOFD.environment === 'test') {
            await page.evaluate(() => {
                const child = document.createElement('base');
                child.href = location.href;
                document.head.prepend(child);
            });
        }

        const html = await page.evaluate(() => document.documentElement.outerHTML);

        // Redirects and scripts may have moved the page. Every hop was a public destination,
        // but a document from another origin is only returned if it could have been requested directly.
        const finalUrl = new URL(page.url());
        if (finalUrl.origin !== new URL(url).origin && PrerenderEndpoint.urlRejection(finalUrl) !== null) {
            throw new RenderBlockedError('final_url');
        }
        // Only return a document that one of our own web servers answered.
        guard.assertDocumentsServedBy(ip => FrontendServerAddresses.shared.includes(ip));

        if (!headers) {
            return null;
        }

        // lowercase, filter and sanitize the upstream headers before forwarding them
        const cleanedHeaders = PrerenderEndpoint.cleanHeaders(headers);

        if (metaLocation) {
            cleanedHeaders.location = metaLocation;
        }
        delete cleanedHeaders.connection;

        return {
            html: '<!doctype html>' + html,
            statusCode: effectiveStatus,
            headers: cleanedHeaders,
        };
    }
}
