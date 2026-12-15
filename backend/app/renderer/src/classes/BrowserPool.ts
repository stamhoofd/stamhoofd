import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { QueueHandler } from '@stamhoofd/queues';
import type { Browser, Page } from 'puppeteer';
import puppeteer from 'puppeteer';
import { rendererMetrics, type RenderOperation } from '../helpers/rendererMetrics.js';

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

    /** Track unexpected disconnects separately from deliberate pool shutdown and recycling. */
    private static async launchBrowser(): Promise<Browser> {
        let browser: Browser;
        try {
            browser = await puppeteer.launch({});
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
     * Open a render page and attempt to close it before leaving the browser slot.
     * If rendering and closing both fail, propagate the original render error.
     */
    static async usePage<T>(browser: Browser, operation: RenderOperation, callback: (page: Page) => Promise<T>): Promise<T> {
        let page: Page;
        try {
            page = await browser.newPage();
        } catch (error) {
            rendererMetrics.recordLifecycleFailure('page_open');
            throw error;
        }

        rendererMetrics.changeActivePages(operation, 1);
        let result: T;
        try {
            result = await callback(page);
        } catch (error) {
            // Cleanup failures are counted separately; preserve the original render error.
            await this.closePage(page, operation).catch(() => {});
            throw error;
        }
        await this.closePage(page, operation);
        return result;
    }

    /** Stop counting the page as owned even if Chromium rejects the close request. */
    private static async closePage(page: Page, operation: RenderOperation): Promise<void> {
        try {
            await page.close();
        } catch (error) {
            rendererMetrics.recordLifecycleFailure('page_close');
            throw error;
        } finally {
            rendererMetrics.changeActivePages(operation, -1);
        }
    }
}
