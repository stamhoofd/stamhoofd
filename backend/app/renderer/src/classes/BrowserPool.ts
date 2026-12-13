import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics } from '@stamhoofd/common-errors';
import { QueueHandler } from '@stamhoofd/queues';
import type { Browser, Page } from 'puppeteer';
import puppeteer from 'puppeteer';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

/** Shares up to four Chromium browsers between PDF rendering and HTML prerendering. */
export class BrowserPool {
    private static readonly maxAttempts = 50;
    private static readonly idle: { browser: Browser; count: number }[] = [];

    /**
     * Take an idle browser only when the shared FIFO queue starts this attempt.
     * The queue limits concurrent launches and renders. Keep the browser exclusive
     * until the callback finishes, including page cleanup. Failed attempts count
     * toward recycling too.
     */
    static async useBrowser<T>(callback: (browser: Browser) => Promise<T>): Promise<T> {
        logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Requesting browser' });
        return await QueueHandler.schedule({
            queue: 'getBrowser',
            parallel: 4,
            handler: async () => {
                let entry = this.idle.shift();
                if (entry && (entry.count >= this.maxAttempts || !entry.browser.connected)) {
                    await this.clearBrowser(entry.browser);
                    entry = undefined;
                }
                if (!entry) {
                    entry = { browser: await puppeteer.launch({}), count: 0 };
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

    /** Close all browsers once the renderer has finished its outstanding work. */
    static async closeAll(): Promise<void> {
        for (const entry of this.idle.splice(0)) {
            await this.clearBrowser(entry.browser);
        }
    }

    /** Retire a browser removed from the pool. A failed close must not block its replacement. */
    private static async clearBrowser(browser: Browser): Promise<void> {
        try {
            await browser.close();
        } catch (error) {
            logger.emit({ severityNumber: SeverityNumber.ERROR, body: 'Renderer browser close failed', attributes: { errorType: errorDiagnostics(error).errorType } });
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
