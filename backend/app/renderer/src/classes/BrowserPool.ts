import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics } from '@stamhoofd/common-errors';
import { QueueHandler } from '@stamhoofd/queues';
import type { Browser, Page } from 'puppeteer';
import puppeteer from 'puppeteer';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

/** Shares four Chromium slots between PDF rendering and HTML prerendering. */
export class BrowserPool {
    private static readonly browsers: ({ browser: Browser; count: number } | null)[] = [null, null, null, null];
    private static nextBrowserIndex = 0;

    /** Schedule a render on one of four round-robin browser queues. */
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

    /** Close a browser and remove it from the pool. */
    static async clearBrowser(browser: Browser): Promise<void> {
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

    /**
     * Open a render page and attempt to close it before leaving the browser slot.
     * If rendering and closing both fail, propagate the original render error.
     */
    static async usePage<T>(browser: Browser, callback: (page: Page) => Promise<T>): Promise<T> {
        const page = await browser.newPage();
        let result: T;
        try {
            result = await callback(page);
        } catch (error) {
            try {
                await page.close();
            } catch {
                // Preserve the original render error.
            }
            throw error;
        }
        await page.close();
        return result;
    }
}
