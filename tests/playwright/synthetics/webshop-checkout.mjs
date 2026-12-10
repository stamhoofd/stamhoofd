import { chromium } from '@playwright/test';

function parseOrigin(value) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.origin !== value) throw new Error('Expected an exact HTTPS origin');
    return url.origin;
}

const started = performance.now();
let stage = 'configuration';
let measurements;

function report(outcome) {
    console.log(JSON.stringify({
        journey: 'webshop_checkout',
        outcome,
        stage,
        duration_ms: Math.round(performance.now() - started),
        ...measurements,
    }));
}

const watchdog = setTimeout(() => {
    report('timeout');
    process.exit(1);
}, 60_000);

try {
    const allowedOrigin = parseOrigin(process.env.STAM_SYNTHETIC_WEBSHOP_ORIGIN);
    const target = new URL(process.env.STAM_SYNTHETIC_WEBSHOP_URL);
    const allowedOrigins = new Set([allowedOrigin]);
    for (const origin of (process.env.STAM_SYNTHETIC_READ_ORIGINS ?? '').split(',').filter(Boolean)) {
        allowedOrigins.add(parseOrigin(origin.trim()));
    }
    if (target.origin !== allowedOrigin || target.username || target.password || target.search || target.hash) {
        throw new Error('Expected a public fixture URL on the configured origin');
    }

    stage = 'browser';
    const browser = await chromium.launch({ timeout: 10_000 });
    try {
        const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
        context.setDefaultTimeout(10_000);
        await context.routeWebSocket('**/*', socket => socket.close());

        let interceptedSubmission = false;
        await context.route('**/*', async (route) => {
            const request = route.request();
            const url = new URL(request.url());
            const method = request.method();
            if (!allowedOrigins.has(url.origin) || (request.isNavigationRequest() && url.origin !== allowedOrigin)) {
                await route.abort();
                return;
            }
            if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
                if (stage === 'submit' && method === 'POST' && /\/webshop\/[^/]+\/order$/.test(url.pathname)) {
                    interceptedSubmission = true;
                }
                await route.abort();
                return;
            }

            // Route handlers only see the first URL of a redirect. Keep the fixture URL
            // canonical and prevent a redirected request from escaping the allowlist.
            try {
                const response = await route.fetch({ maxRedirects: 0, timeout: 8_000 });
                try {
                    const status = response.status();
                    if (status >= 300 && status < 400 && status !== 304) {
                        await route.abort();
                    } else {
                        await route.fulfill({ response });
                    }
                } finally {
                    await response.dispose();
                }
            } catch {
                await route.abort().catch(() => {});
            }
        });

        const page = await context.newPage();
        stage = 'shop';
        const response = await page.goto(target.href, { waitUntil: 'domcontentloaded' });
        if (!response?.ok()) throw new Error('Shop unavailable');
        await page.locator('.modern-webshop-view').waitFor();

        stage = 'startup_measurement';
        const mountMs = await page.evaluate(() => performance.getEntriesByName('stamhoofd.webshop.mount', 'measure')[0]?.duration);
        if (!Number.isFinite(mountMs)) throw new Error('Startup measurement missing');
        measurements = { mount_ms: Math.round(mountMs) };

        stage = 'cart';
        await page.getByTestId('product-box').click();
        const item = page.getByTestId('cart-item-view');
        await item.getByTestId('save-button').click();
        await item.waitFor({ state: 'hidden' });
        await page.getByTestId('cart-button').click();
        await page.getByTestId('cart-checkout-button').click();

        stage = 'customer';
        const customer = page.getByTestId('customer-step');
        await customer.locator('input[name="fname"]').fill('Synthetic');
        await customer.locator('input[name="lname"]').fill('Checkout');
        await customer.locator('input[name="email"]').fill('checkout@example.invalid');
        await customer.getByTestId('save-button').click();

        stage = 'submit';
        await page.getByTestId('payment-step').getByTestId('save-button').click();
        const submission = await page.waitForFunction(() => {
            const entry = performance.getEntriesByName('stamhoofd.webshop.submit', 'measure')[0];
            return entry?.detail?.outcome === 'failed' ? { duration: entry.duration } : null;
        });
        if (!interceptedSubmission) throw new Error('Expected an intercepted order submission');
        const { duration } = await submission.jsonValue();
        measurements.intercepted_submit_ms = Math.round(duration);
        stage = 'complete';
    } finally {
        await browser.close();
    }
    report('passed');
} catch {
    report('failed');
    process.exitCode = 1;
} finally {
    clearTimeout(watchdog);
}
