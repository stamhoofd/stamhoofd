import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { QueueHandler } from '@stamhoofd/queues';
import type { Browser, BrowserContext, Page } from 'puppeteer';
import puppeteer from 'puppeteer';
import { rendererMetrics, type RenderOperation } from '../helpers/rendererMetrics.js';
import { DestinationPolicy } from './DestinationPolicy.js';
import { RenderProxy } from './RenderProxy.js';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

/** Shares up to four Chromium browsers between PDF rendering and HTML prerendering. */
export class BrowserPool {
    private static readonly maxAttempts = 50;
    private static readonly idle: { browser: Browser; count: number }[] = [];

    private static readonly closingBrowsers = new WeakSet<Browser>();

    /**
     * Take an idle browser only when the shared FIFO queue starts this attempt.
     * The queue limits concurrent launches and renders. Keep the browser exclusive
     * until the callback finishes, including page cleanup. Failed attempts count
     * toward recycling too.
     */
    static async useBrowser<T>(callback: (browser: Browser) => Promise<T>, operation: RenderOperation): Promise<T> {
        logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Requesting browser' });
        const queuedAt = performance.now();
        return await QueueHandler.schedule({
            queue: 'getBrowser',
            parallel: 4,
            handler: async () => {
                rendererMetrics.recordQueueWait(operation, performance.now() - queuedAt);
                let entry = this.idle.shift();
                if (entry && (entry.count >= this.maxAttempts || !entry.browser.connected)) {
                    await this.clearBrowser(entry.browser);
                    entry = undefined;
                }
                if (!entry) {
                    entry = { browser: await this.launchBrowser(), count: 0 };
                }
                entry.count++;
                try {
                    return await callback(entry.browser);
                } finally {
                    this.idle.push(entry);
                }
            },
        });
    }

    /**
     * Each render has its own browser context with its own proxy. These flags close what is
     * left outside of that.
     */
    private static readonly CHROMIUM_ARGS = [
        // QUIC and WebRTC use UDP, which does not go through an HTTP proxy.
        '--disable-quic',
        '--webrtc-ip-handling-policy=disable_non_proxied_udp',
        // The browser itself (its default context, outside any render) requests Google hosts
        // for updates and similar. Its proxy is a port where nothing listens and it resolves
        // no names, so the renderer process makes no connection of its own. A render context
        // replaces this proxy with its own.
        '--proxy-server=http://127.0.0.1:1',
        '--proxy-bypass-list=<-loopback>',
        '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
        '--disable-component-update',
        '--disable-domain-reliability',
        '--no-pings',
    ];

    /** Track unexpected disconnects separately from deliberate pool shutdown and recycling. */
    private static async launchBrowser(): Promise<Browser> {
        let browser: Browser;
        try {
            browser = await puppeteer.launch({ args: [...this.CHROMIUM_ARGS] });
        } catch (error) {
            rendererMetrics.recordLifecycleFailure('launch');
            throw error;
        }
        browser.once('disconnected', () => {
            if (!this.closingBrowsers.has(browser)) {
                rendererMetrics.recordLifecycleFailure('disconnect');
            }
        });
        return browser;
    }

    /** Close all browsers once the renderer has finished its outstanding work. */
    static async closeAll(): Promise<void> {
        for (const entry of this.idle.splice(0)) {
            await this.clearBrowser(entry.browser);
        }
    }

    /** Retire a browser removed from the pool. A failed close must not block its replacement. */
    private static async clearBrowser(browser: Browser): Promise<void> {
        this.closingBrowsers.add(browser);
        try {
            await browser.close();
        } catch (error) {
            rendererMetrics.recordLifecycleFailure('browser_close');
            void reportException({
                error,
                boundary: 'backend.renderer.browser_close',
                logger,
                body: 'Renderer browser close failed',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        } finally {
            this.closingBrowsers.delete(browser);
        }
    }

    /**
     * Open a render page in its own browser context, so cookies, cache and storage are never
     * shared between renders. The context reaches the network only through its own proxy,
     * which applies `policy` to every connection. Before leaving the browser slot the page is
     * emptied, the context (and with it the page) is closed and the proxy stops. If rendering
     * and closing both fail, propagate the original render error.
     */
    static async usePage<T>(browser: Browser, operation: RenderOperation, callback: (page: Page, proxy: RenderProxy) => Promise<T>, policy = DestinationPolicy.shared): Promise<T> {
        const proxy = await RenderProxy.listen(policy);
        let context: BrowserContext;
        let page: Page;
        try {
            // Chromium skips the proxy for loopback unless told otherwise.
            context = await browser.createBrowserContext({ proxyServer: proxy.url, proxyBypassList: ['<-loopback>'] });
        } catch (error) {
            rendererMetrics.recordLifecycleFailure('page_open');
            await proxy.close();
            throw error;
        }
        try {
            page = await context.newPage();
        } catch (error) {
            rendererMetrics.recordLifecycleFailure('page_open');
            await context.close().catch(() => {});
            await proxy.close();
            throw error;
        }

        rendererMetrics.changeActivePages(operation, 1);
        let result: T;
        try {
            result = await callback(page, proxy);
        } catch (error) {
            // Cleanup failures are counted separately; preserve the original render error.
            await this.closeContext(context, page, proxy, operation).catch(() => {});
            throw error;
        }
        await this.closeContext(context, page, proxy, operation);
        return result;
    }

    /** Stop counting the page as owned even if Chromium rejects the close request. */
    private static async closeContext(context: BrowserContext, page: Page, proxy: RenderProxy, operation: RenderOperation): Promise<void> {
        try {
            // Closing a context lifts request interception while scripts may still run.
            // Stop the page's network first, then unload its document while it is still guarded.
            proxy.refuseAll('closed');
            await Promise.resolve().then(() => page.goto('about:blank', { timeout: this.UNLOAD_TIMEOUT_MS })).catch(() => {});
            await context.close();
        } catch (error) {
            rendererMetrics.recordLifecycleFailure('page_close');
            throw error;
        } finally {
            rendererMetrics.changeActivePages(operation, -1);
            await proxy.close();
        }
    }

    private static readonly UNLOAD_TIMEOUT_MS = 2000;
}
