import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics } from '@stamhoofd/common-errors';
import type { HTTPRequest, Page } from 'puppeteer';
import { TargetType } from 'puppeteer';
import type { RenderOperation } from '../helpers/rendererMetrics.js';
import type { RenderProxy } from './RenderProxy.js';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

/** Thrown when a render touched a refused destination and its result must not be returned. */
export class RenderBlockedError extends Error {
    constructor(readonly reason: string) {
        super(`Render blocked: ${reason}`);
    }
}

/**
 * The in-page layer of a render. The render's proxy (`RenderProxy`) decides where Chromium may
 * connect; this guard adds what the proxy cannot know: which frame and resource type asks,
 * whether the page opened something it should not, and which document ended up in the page.
 *
 * Requests that Chromium reports to the page, including those of its dedicated workers, are
 * paused and checked against the same destination policy as the proxy uses. A request that
 * passes approves its host and port at the proxy. Requests from popups and from shared and
 * service workers are not reported here, which is why the proxy is the primary layer: it
 * serves them only for a host and port that was already approved.
 */
export class RenderGuard {
    /** Origin of the empty document that PDF content is written into. Never resolved or requested. */
    static readonly DOCUMENT_URL = 'http://document.invalid/';

    /**
     * Enforced by Chromium on PDF documents, independent of request interception:
     * no scripts, plugins, workers or connections, and frames only from data: URLs.
     * Images, fonts and stylesheets are not restricted here.
     */
    static readonly DOCUMENT_CSP = [
        `script-src 'none'`, `object-src 'none'`, 'frame-src data:', `worker-src 'none'`,
        `connect-src 'none'`, `form-action 'none'`, `manifest-src 'none'`,
    ].join('; ');

    private static readonly PDF_RESOURCE_TYPES = new Set(['image', 'font', 'stylesheet']);

    /** Prerendering only needs the HTML, so costly or unneeded resource types are skipped. */
    private static readonly PRERENDER_BLOCKED_RESOURCE_TYPES = new Set([
        'image', 'media', 'font', 'stylesheet', 'texttrack', 'object', 'beacon', 'csp_violationreport', 'imageset',
        'websocket', 'eventsource',
    ]);

    /** Top-level navigation requests that were let through: every redirect hop and every document. */
    private readonly navigations: URL[] = [];
    private violation: string | null = null;
    private blockedNavigation: string | null = null;
    private documentServed = false;

    private constructor(
        private readonly page: Page,
        private readonly operation: RenderOperation,
        private readonly proxy: RenderProxy,
    ) {}

    static async attach(page: Page, operation: RenderOperation, proxy: RenderProxy): Promise<RenderGuard> {
        const guard = new RenderGuard(page, operation, proxy);
        await page.setRequestInterception(true);
        page.on('request', request => void guard.handleRequest(request));
        // Without an answer, a login prompt (401 or 407) leaves the request waiting until the
        // render times out. There are no credentials to give: answering with empty ones makes
        // Chromium ask once more, after which the prompt is cancelled and the response is used.
        // This answers every scheme: an NTLM or Digest origin gets a handshake with an empty user.
        await page.authenticate({ username: '', password: '' });

        // A second page (popup, form target) or a shared or service worker is outside interception.
        page.browserContext().on('targetcreated', (target) => {
            if (target !== page.target() && RenderGuard.FORBIDDEN_TARGETS.has(target.type())) {
                guard.fail(target.type() === TargetType.PAGE ? 'popup' : 'worker');
            }
        });

        if (operation === 'prerender') {
            await guard.restrictScriptedConnections();
        }
        return guard;
    }

    private static readonly FORBIDDEN_TARGETS = new Set<string>([
        TargetType.PAGE, TargetType.BACKGROUND_PAGE, TargetType.SERVICE_WORKER, TargetType.SHARED_WORKER, TargetType.WEBVIEW,
    ]);

    /**
     * Prerendered pages run scripts. Remove the APIs that open connections or pages outside
     * request interception; our frontends need none of them while prerendering. A script can
     * get some of them back (for example from a frame it creates), so this is not relied on:
     * the proxy still checks every connection and a new page or socket fails the render.
     */
    private async restrictScriptedConnections(): Promise<void> {
        await this.page.setBypassServiceWorker(true);
        await this.page.evaluateOnNewDocument(() => {
            for (const name of ['WebSocket', 'WebTransport', 'RTCPeerConnection', 'webkitRTCPeerConnection', 'SharedWorker', 'Worker']) {
                Object.defineProperty(globalThis, name, { value: undefined, configurable: false, writable: false });
            }
            Object.defineProperty(globalThis, 'open', { value: () => null, configurable: false, writable: false });
            Object.defineProperty(Navigator.prototype, 'serviceWorker', { get: () => undefined, configurable: false });
        });

        const client = await this.page.createCDPSession();
        await client.send('Network.enable');
        client.on('Network.webSocketCreated', () => this.fail('websocket'));
    }

    /** Open the empty CSP-restricted document. Only valid for PDF renders. */
    async openDocument(): Promise<void> {
        await this.page.goto(RenderGuard.DOCUMENT_URL, { waitUntil: 'load' });
    }

    /** Throws when the render may not be returned. Call after rendering, before using the result. */
    assertClean(): void {
        if (this.violation === null && this.operation === 'pdf' && this.page.url() !== RenderGuard.DOCUMENT_URL) {
            this.fail('document_navigated');
        }
        if (this.violation === null) {
            const extra = this.page.browserContext().targets().some(target => target !== this.page.target() && RenderGuard.FORBIDDEN_TARGETS.has(target.type()));
            if (extra) {
                this.fail('extra_target');
            }
        }
        if (this.violation !== null) {
            throw new RenderBlockedError(this.violation);
        }
    }

    /**
     * Throws unless every top-level navigation of this render, redirects included, was answered
     * by an address accepted by `isOwnServer`, and the page is still on the origin of the last
     * of them. The addresses are the ones the proxy connected to for that host. A navigation
     * the proxy never connected for (cache, service worker, or anything unexpected) is refused,
     * so a document that was not seen being fetched cannot pass. Scripts and meta refreshes
     * that move the page elsewhere are covered because they are navigations too.
     */
    assertDocumentsServedBy(isOwnServer: (ip: string) => boolean): void {
        const last = this.navigations.at(-1);
        const ours = (url: URL) => {
            const addresses = this.proxy.connectedAddresses(url.hostname, url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port));
            return addresses.length > 0 && addresses.every(isOwnServer);
        };
        if (this.violation === null) {
            if (!last || !this.navigations.every(ours)) {
                this.fail('foreign_server');
            } else if (new URL(this.page.url()).origin !== last.origin) {
                this.fail('document_navigated');
            }
        }
        this.assertClean();
    }

    /** Rethrow a render error, as a refusal when the render was stopped for a violation. */
    rethrow(error: unknown): never {
        if (this.violation !== null) {
            throw new RenderBlockedError(this.violation);
        }
        throw error;
    }

    /** The reason the top-level navigation was refused, if it was. */
    get blockedNavigationReason(): string | null {
        return this.blockedNavigation;
    }

    /** Record the first violation and stop the page at once: nothing more may leave it. */
    private fail(reason: string): void {
        if (this.violation !== null) {
            return;
        }
        this.violation = reason;
        logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Render blocked', attributes: { reason, operation: this.operation } });
        this.proxy.refuseAll(reason);
        this.page.close().catch(() => {});
    }

    private async handleRequest(request: HTTPRequest): Promise<void> {
        try {
            if (request.isInterceptResolutionHandled()) {
                return;
            }
            if (this.violation !== null) {
                await request.abort('blockedbyclient');
                return;
            }
            if (this.operation === 'pdf' && this.isDocumentRequest(request)) {
                this.documentServed = true;
                await request.respond({
                    status: 200,
                    contentType: 'text/html; charset=utf-8',
                    headers: {
                        'content-security-policy': RenderGuard.DOCUMENT_CSP,
                        'referrer-policy': 'no-referrer',
                    },
                    body: '<!doctype html>',
                });
                return;
            }

            const reason = await this.blockReason(request);
            if (reason === null && this.violation === null) {
                if (request.isNavigationRequest() && request.frame() === this.page.mainFrame()) {
                    this.navigations.push(new URL(request.url()));
                }
                await request.continue();
                return;
            }
            if (reason !== null && request.isNavigationRequest() && request.frame() === this.page.mainFrame()) {
                this.blockedNavigation ??= reason;
            }
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Blocked browser request', attributes: { reason: reason ?? 'violation', operation: this.operation, resourceType: request.resourceType() } });
            await request.abort('blockedbyclient');
        } catch (error) {
            logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Browser request handling failed', attributes: { errorType: errorDiagnostics(error).errorType } });
            // Never leave a request paused or let it through after an error.
            if (!request.isInterceptResolutionHandled()) {
                await request.abort('blockedbyclient').catch(() => {});
            }
        }
    }

    /** The first top-level navigation of a PDF page, to the empty document. */
    private isDocumentRequest(request: HTTPRequest): boolean {
        return !this.documentServed
            && request.url() === RenderGuard.DOCUMENT_URL
            && request.isNavigationRequest()
            && request.frame() === this.page.mainFrame();
    }

    private async blockReason(request: HTTPRequest): Promise<string | null> {
        const url = request.url();
        const scheme = url.slice(0, url.indexOf(':') + 1).toLowerCase();
        const type = request.resourceType();

        if (this.operation === 'pdf') {
            // Document HTML has no reason to navigate or to embed remote pages.
            if (request.isNavigationRequest() || type === 'document') {
                return scheme === 'data:' && request.frame() !== this.page.mainFrame() ? null : 'navigation';
            }
            if (!RenderGuard.PDF_RESOURCE_TYPES.has(type)) {
                return 'resource_type';
            }
        } else if (RenderGuard.PRERENDER_BLOCKED_RESOURCE_TYPES.has(type)) {
            return 'resource_type';
        }

        if (scheme === 'data:' || scheme === 'blob:' || scheme === 'about:') {
            return null;
        }
        return await this.proxy.checkUrl(url);
    }
}
