import type { Browser, Page } from 'puppeteer';
import { BrowserPool } from '../classes/BrowserPool.js';

test('preserves the render error when page cleanup also fails', async () => {
    const renderError = new Error('render failed');
    const close = vi.fn<Page['close']>().mockRejectedValue(new Error('close failed'));
    const browser = { newPage: async (): Promise<Pick<Page, 'close'>> => ({ close }) } as Browser;

    await expect(BrowserPool.usePage(browser, 'pdf', async () => {
        throw renderError;
    })).rejects.toBe(renderError);
    expect(close).toHaveBeenCalledOnce();
});
