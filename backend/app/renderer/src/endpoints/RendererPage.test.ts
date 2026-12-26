import net from 'node:net';
import type { Browser, BrowserContext, Page } from 'puppeteer';
import { BrowserPool } from '../classes/BrowserPool.js';

test('preserves the render error when page cleanup also fails', async () => {
    const renderError = new Error('render failed');
    const close = vi.fn<BrowserContext['close']>().mockRejectedValue(new Error('close failed'));
    const browser = { createBrowserContext: async () => ({ newPage: async () => ({}) as Page, close }) } as unknown as Browser;

    await expect(BrowserPool.usePage(browser, 'pdf', async () => {
        throw renderError;
    })).rejects.toBe(renderError);
    expect(close).toHaveBeenCalledOnce();
});

test('opens every page in a new browser context and closes it', async () => {
    const contexts: { close: ReturnType<typeof vi.fn> }[] = [];
    const browser = {
        createBrowserContext: async () => {
            const context = { newPage: async () => ({ context }), close: vi.fn().mockResolvedValue(undefined) };
            contexts.push(context);
            return context;
        },
    } as unknown as Browser;

    const pages = [
        await BrowserPool.usePage(browser, 'pdf', async page => page),
        await BrowserPool.usePage(browser, 'prerender', async page => page),
    ];

    expect(contexts).toHaveLength(2);
    expect(pages[0]).not.toBe(pages[1]);
    for (const context of contexts) {
        expect(context.close).toHaveBeenCalledOnce();
    }
});

test('closes the browser context when the page cannot be opened', async () => {
    const openError = new Error('page failed');
    const close = vi.fn<BrowserContext['close']>().mockResolvedValue(undefined);
    const browser = {
        createBrowserContext: async () => ({
            newPage: async () => {
                throw openError;
            },
            close,
        }),
    } as unknown as Browser;

    await expect(BrowserPool.usePage(browser, 'pdf', async () => {})).rejects.toBe(openError);
    expect(close).toHaveBeenCalledOnce();
});

test('unloads the page before the context is closed, also after a render error', async () => {
    for (const fails of [false, true]) {
        const steps: string[] = [];
        const page = {
            goto: async (url: string) => {
                steps.push(`goto ${url}`);
            },
        } as unknown as Page;
        const browser = {
            createBrowserContext: async (options: { proxyServer?: string; proxyBypassList?: string[] }) => {
                steps.push(`context ${options.proxyServer?.replace(/\d+$/, 'port')} ${options.proxyBypassList?.join()}`);
                return {
                    newPage: async () => page,
                    close: async () => {
                        steps.push('close context');
                    },
                };
            },
        } as unknown as Browser;

        const render = BrowserPool.usePage(browser, 'prerender', async () => {
            steps.push('render');
            if (fails) {
                throw new Error('render failed');
            }
        });
        await (fails ? expect(render).rejects.toThrow('render failed') : render);

        // Loopback must not bypass the proxy, and the page is emptied while interception is still on.
        expect(steps).toEqual(['context http://127.0.0.1:port <-loopback>', 'render', 'goto about:blank', 'close context']);
    }
});

test('stops the proxy of a render when it ends', async () => {
    let proxyUrl = '';
    const browser = {
        createBrowserContext: async (options: { proxyServer: string }) => {
            proxyUrl = options.proxyServer;
            return { newPage: async () => ({}) as Page, close: async () => {} };
        },
    } as unknown as Browser;

    const listening = async () => await new Promise<boolean>((resolve) => {
        const socket = net.connect({ host: '127.0.0.1', port: Number(new URL(proxyUrl).port) });
        socket.once('connect', () => resolve(true));
        socket.once('error', () => resolve(false));
        socket.once('close', () => socket.destroy());
    });

    await BrowserPool.usePage(browser, 'pdf', async () => {
        expect(await listening()).toBe(true);
    });

    expect(await listening()).toBe(false);
});
