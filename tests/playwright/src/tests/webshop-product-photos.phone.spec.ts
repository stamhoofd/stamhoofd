// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { Organization, OrganizationFactory } from '@stamhoofd/models';
import { File, Image, Product, ProductPrice, Resolution, RichText, STPackageBundle, TranslatedString, WebshopOrderMode } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

/**
 * Swipe with native touch input, so the browser decides whether it scrolls
 */
async function swipe(page: Page, from: { x: number; y: number }, distance: { x?: number; y?: number }) {
    const client = await page.context().newCDPSession(page);
    try {
        await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
        for (const part of [0.2, 0.4, 0.6, 0.8, 1]) {
            await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (distance.x ?? 0) * part, y: from.y + (distance.y ?? 0) * part }] });
        }
        // Hold still before lifting the finger, otherwise the scroll continues for a random distance
        await page.waitForTimeout(200);
    } finally {
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await client.detach();
    }
}

test.describe('Webshop product photos', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function createWebshop(page: Page, orderMode: WebshopOrderMode) {
        await page.route('https://files.example.com/**', route => route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#ccc"/></svg>',
        }));
        const created = await new OrganizationFactory({ name: `Photos${WorkerData.id}-${Date.now()}`, packages: [STPackageBundle.Webshops] }).create();
        await STPackageService.updateOrganizationPackages(created.id);
        const { webshop } = await TestWebshops.create({
            organization: (await Organization.getByID(created.id))!,
            name: `Photos ${WorkerData.id}`,
            orderMode,
            buildProducts: () => [Product.create({
                name: TranslatedString.create('Poster'),
                // Long enough to scroll
                description: TranslatedRichText.create(RichText.create({ text: Array.from({ length: 40 }, (_, i) => `Regel ${i + 1}`).join('\n') })),
                prices: [ProductPrice.create({ price: 10_0000 })],
                images: Array.from({ length: 9 }, (_, i) => {
                    const file = new File({ id: `photo-${i}`, server: 'https://files.example.com', path: `photo-${i}.svg`, size: 1000 });
                    return Image.create({ source: file, resolutions: [new Resolution({ file, width: 600, height: 400 })] });
                }),
            })],
        });
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
    }

    test('The thumbnails and the page scroll when a swipe starts on a thumbnail', async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'Playwright has no native touch input in WebKit');

        await createWebshop(page, WebshopOrderMode.Cart);
        await page.getByTestId('product-box').click();
        const thumbnail = page.getByTestId('cart-item-view').locator('.thumbnail img').nth(2);
        await expect(thumbnail).toBeVisible();

        /** The center of the thumbnail, once the sheet and the scroll stand still */
        const center = async () => {
            let previous = '';
            await expect.poll(async () => {
                const bounds = JSON.stringify(await thumbnail.boundingBox());
                const still = bounds === previous;
                previous = bounds;
                return still;
            }, { intervals: [150] }).toBe(true);
            const bounds = (await thumbnail.boundingBox())!;
            return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
        };

        const start = await center();
        await swipe(page, start, { y: -120 });
        const scrolled = await center();
        expect(scrolled.y).toBeLessThan(start.y - 50);

        await swipe(page, scrolled, { x: -120 });
        expect((await center()).x).toBeLessThan(scrolled.x - 50);
    });

    test('The chosen photo is still shown after going back from the next step', async ({ page }) => {
        await createWebshop(page, WebshopOrderMode.Single);
        await page.getByTestId('single-order-button').click();
        const view = page.getByTestId('cart-item-view');
        const photo = view.locator('.image-box').nth(3);
        await view.locator('.thumbnail').nth(3).click();
        await expect(photo).toBeInViewport({ ratio: 0.9 });

        await view.getByTestId('save-button').or(view.locator('button.primary')).first().click();
        await expect(page.getByTestId('customer-step')).toBeVisible();
        await expect(view).toHaveCount(0);
        await page.goBack();

        await expect(page.getByTestId('customer-step')).toHaveCount(0);
        await expect(view.locator('.thumbnail').nth(3)).toHaveClass(/active/);
        await expect(photo).toBeInViewport({ ratio: 0.9 });
    });
});
