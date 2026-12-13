import puppeteer, { type Browser } from 'puppeteer';
import { BrowserPool } from './BrowserPool.js';

/** Give each launch a distinct browser identity without starting Chromium. */
function mockBrowser(): Browser {
    return {
        connected: true,
        close: vi.fn<Browser['close']>().mockResolvedValue(undefined),
    } as unknown as Browser;
}

afterEach(async () => {
    await BrowserPool.closeAll();
    vi.restoreAllMocks();
});

test('dispatches queued work in order to the first available browser', async () => {
    const launch = vi.spyOn(puppeteer, 'launch').mockImplementation(async () => mockBrowser());
    let release!: () => void;
    let releaseSecond!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const secondGate = new Promise<void>((resolve) => {
        releaseSecond = resolve;
    });
    const busy = Array.from({ length: 4 }, (_, i) => BrowserPool.useBrowser(async (browser) => {
        await (i === 1 ? secondGate : gate);
        return browser;
    }));
    const queued = [5, 6].map(id => BrowserPool.useBrowser(async browser => ({ id, browser })));
    try {
        releaseSecond();
        const second = await busy[1];
        const next = await Promise.race(queued);
        expect(next.id).toBe(5);
        expect(next.browser).toBe(second);
        expect(launch).toHaveBeenCalledTimes(4);
    } finally {
        release();
        await Promise.allSettled([...busy, ...queued]);
    }
});
