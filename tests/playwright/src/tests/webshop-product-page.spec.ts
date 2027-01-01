// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { Organization, OrganizationFactory } from '@stamhoofd/models';
import { File, Image, Option, OptionMenu, PaymentMethod, Product, ProductPrice, Resolution, RichText, STPackageBundle, TranslatedString, WebshopLayout, WebshopOrderMode } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { WebshopOrderFlow } from '../flows/WebshopOrderFlow.js';
import { WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

const phone = { width: 390, height: 844 };

let organizationCounter = 0;

async function createOrganization() {
    organizationCounter += 1;
    const organization = await new OrganizationFactory({
        name: `ProductPage${WorkerData.id}-${Date.now()}-${organizationCounter}`,
        packages: [STPackageBundle.Webshops],
    }).create();

    // Recalculate meta.packages so the public webshop is not rendered as "closed"
    await STPackageService.updateOrganizationPackages(organization.id);
    return (await Organization.getByID(organization.id))!;
}

/**
 * Longer than the screen of a smartphone
 */
function longDescription() {
    const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragraaf ${i + 1} met alle info over dit product`);
    return RichText.create({ text: paragraphs.join('\n\n'), html: paragraphs.map(p => `<p>${p}</p>`).join('') });
}

function menu(name: string, optionCount: number) {
    return OptionMenu.create({
        name: TranslatedString.create(name),
        options: Array.from({ length: optionCount }, (_, i) => Option.create({ name: TranslatedString.create(`${name} ${i + 1}`) })),
    });
}

/**
 * Can only be ordered once, so without option menus there is nothing to choose
 */
function product(name: string, optionMenus: OptionMenu[]) {
    return Product.create({
        name: TranslatedString.create(name),
        description: TranslatedRichText.create(longDescription()),
        prices: [ProductPrice.create({ price: 0 })],
        maxPerOrder: 1,
        optionMenus,
    });
}

const shortForm = () => product('Kort formulier', [menu('Soort', 3)]);
const longForm = () => product('Lang formulier', [menu('Eerste', 7), menu('Tweede', 7), menu('Derde', 7)]);
const nothingToChoose = () => product('Niets te kiezen', []);

async function createWebshop(products: Product[], orderMode: WebshopOrderMode) {
    const { webshop } = await TestWebshops.create({
        organization: await createOrganization(),
        name: `Productpagina ${WorkerData.id}`,
        orderMode,
        buildProducts: () => products,
        paymentMethods: [PaymentMethod.PointOfSale],
    });
    return webshop;
}

function locators(page: Page) {
    const view = page.getByTestId('cart-item-view');
    return {
        view,
        hint: page.getByTestId('order-hint-button').filter({ visible: true }),
        more: view.getByTestId('expand-description-button'),
        saveButton: view.getByTestId('save-button'),
        // Always visible at the bottom, instead of below the form
        stickySaveButton: view.locator('.st-toolbar').getByTestId('save-button'),
    };
}

/**
 * The hint scrolls smoothly: wait until the element stays at the same place
 */
async function waitForScrollEnd(element: Locator) {
    let previous: number | null = null;
    await expect.poll(async () => {
        const top = (await element.boundingBox())!.y;
        const stopped = top === previous;
        previous = top;
        return stopped;
    }, { intervals: [200] }).toBe(true);
}

/**
 * Desktop browsers have no safe area
 */
async function setSafeArea(page: Page, bottom: number) {
    await page.addInitScript((value) => {
        document.addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('--st-safe-area-bottom', value));
    }, `${bottom}px`);
}

async function openProduct(page: Page, name: string) {
    await page.getByTestId('product-box').filter({ hasText: name }).click({ timeout: 15000 });
    await expect(page.getByTestId('cart-item-view')).toBeVisible();
}

test.describe('Webshop product page @webshop-product-page', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('Limits a long description when the form and its button then fit on the screen', async ({ page }) => {
        await page.setViewportSize(phone);
        const webshop = await createWebshop([shortForm()], WebshopOrderMode.Cart);
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await openProduct(page, 'Kort formulier');
        const { view, hint, more, saveButton, stickySaveButton } = locators(page);

        await expect(more).toBeVisible();
        await expect(view.getByRole('heading', { name: 'Soort', exact: true })).toBeInViewport({ ratio: 1 });
        await expect(saveButton).toBeInViewport({ ratio: 1 });
        await expect(stickySaveButton).toHaveCount(0);
        await expect(hint).toHaveCount(0);

        // The whole description pushes the button below the screen
        await more.click();
        await expect(more).toHaveCount(0);
        await expect(saveButton).not.toBeInViewport();
        await expect(hint).toBeInViewport({ ratio: 1 });
    });

    test('Points to the start of a form that does not fit on the screen', async ({ page }) => {
        await page.setViewportSize(phone);
        const webshop = await createWebshop([longForm()], WebshopOrderMode.Cart);
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await openProduct(page, 'Lang formulier');
        const { view, hint, more, saveButton, stickySaveButton } = locators(page);

        await expect(hint).toBeInViewport({ ratio: 1 });
        await expect(more).toHaveCount(0);
        await expect(stickySaveButton).toHaveCount(0);

        // First to the title of the first choice, below the navigation bar
        await hint.click();
        const title = view.getByRole('heading', { name: 'Eerste', exact: true });
        await waitForScrollEnd(title);
        const barBottom = await view.locator('.st-navigation-bar').evaluate(bar => bar.getBoundingClientRect().bottom);
        const titleTop = (await title.boundingBox())!.y;
        expect(titleTop).toBeGreaterThanOrEqual(barBottom);
        expect(titleTop).toBeLessThan(barBottom + 80);
        await expect(saveButton).not.toBeInViewport();

        // Then to the button, which replaces the hint
        await hint.click();
        await expect(saveButton).toBeInViewport({ ratio: 1 });
        await expect(hint).toHaveCount(0);
    });

    test('Keeps the button visible when there is nothing to choose @extra', async ({ page }) => {
        await page.setViewportSize(phone);
        const webshop = await createWebshop([nothingToChoose()], WebshopOrderMode.Cart);
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await openProduct(page, 'Niets te kiezen');
        const { hint, more, stickySaveButton } = locators(page);

        await expect(stickySaveButton).toBeInViewport({ ratio: 1 });
        await expect(more).toHaveCount(0);
        await expect(hint).toHaveCount(0);
    });

    test('Keeps the button visible when editing an item of the cart', async ({ page }) => {
        await page.setViewportSize(phone);
        const webshop = await createWebshop([longForm()], WebshopOrderMode.Cart);
        const flow = new WebshopOrderFlow(page, { orderMode: WebshopOrderMode.Cart });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await flow.addProduct('Lang formulier');
        await expect(page.getByTestId('cart-item-view')).toHaveCount(0);

        // The product is in the cart, so opening it again edits that item
        await openProduct(page, 'Lang formulier');
        const { hint, stickySaveButton } = locators(page);
        await expect(stickySaveButton).toBeInViewport({ ratio: 1 });
        await expect(hint).toHaveCount(0);
    });

    test('Keeps the button visible after returning from a later step', async ({ page }) => {
        await page.setViewportSize(phone);
        const webshop = await createWebshop([longForm(), shortForm()], WebshopOrderMode.Single);
        const flow = new WebshopOrderFlow(page, { orderMode: WebshopOrderMode.Single });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        const { hint, saveButton, stickySaveButton } = locators(page);

        await flow.addProduct('Lang formulier');
        const customerStep = page.getByTestId('customer-step');
        await expect(customerStep).toBeVisible({ timeout: 15000 });

        await page.goBack();
        await expect(customerStep).toHaveCount(0);
        await expect(stickySaveButton).toBeInViewport({ ratio: 1 });
        await expect(hint).toHaveCount(0);

        // Also when the later step was restored after a reload
        await saveButton.click();
        await expect(customerStep).toBeVisible({ timeout: 15000 });
        // Updated at the end of the transition
        await expect(page).toHaveURL(/\/checkout\/customer$/);
        await page.reload();
        await expect(customerStep).toBeVisible({ timeout: 15000 });
        await page.getByRole('button', { name: 'Terug', exact: true }).click();
        await expect(customerStep).toHaveCount(0);
        await expect(stickySaveButton).toBeInViewport({ ratio: 1 });
    });

    test('Counts the photos when limiting the description @extra', async ({ page }) => {
        const withPhoto = shortForm();
        withPhoto.images = [Image.create({
            source: new File({ id: 'product-photo', server: 'https://files.example.com', path: 'product-photo.jpg', size: 1000 }),
            resolutions: [new Resolution({ file: new File({ id: 'product-photo-600', server: 'https://files.example.com', path: 'product-photo-600.jpg', size: 1000 }), width: 600, height: 400 })],
        })];
        const webshop = await createWebshop([withPhoto], WebshopOrderMode.Cart);
        const { hint, more, saveButton } = locators(page);

        // Enough room for a photo, the form and a part of the description
        await page.setViewportSize({ width: 390, height: 1100 });
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await openProduct(page, 'Kort formulier');
        await expect(more).toBeVisible();
        await expect(saveButton).toBeInViewport({ ratio: 1 });

        // Too little is left of the description next to the photo
        await page.setViewportSize({ width: 390, height: 750 });
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await openProduct(page, 'Kort formulier');
        await expect(hint).toBeInViewport({ ratio: 1 });
        await expect(more).toHaveCount(0);
    });

    test('Points to the form in the column next to the content', async ({ page }) => {
        await page.setViewportSize({ width: 1200, height: 844 });
        const webshop = await createWebshop([longForm()], WebshopOrderMode.Single);
        webshop.meta.layout = WebshopLayout.Split;
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: 'Alle info over deze actie', html: '<p>Alle info over deze actie</p>' }));
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const column = page.locator('.preview-panel-column');
        const hint = column.getByTestId('order-hint-button');
        await expect(hint).toBeInViewport({ ratio: 1, timeout: 15000 });
        // Not a second one below the content
        await expect(page.getByTestId('order-hint-button')).toHaveCount(1);

        await hint.click();
        const title = column.getByRole('heading', { name: 'Eerste', exact: true });
        await expect(title).toBeInViewport({ ratio: 1 });
        await waitForScrollEnd(title);
        // Below the bar of the webshop, that lies over the column
        expect((await title.boundingBox())!.y).toBeGreaterThan(70);
        expect((await title.boundingBox())!.y).toBeLessThan(150);
        await hint.click();
        await expect(column.getByTestId('save-button')).toBeInViewport({ ratio: 1 });
        await expect(hint).toBeHidden();
    });

    test('Points to the form in the column of a webshop without a description @extra', async ({ page }) => {
        await page.setViewportSize({ width: 1200, height: 844 });
        const webshop = await createWebshop([longForm()], WebshopOrderMode.Single);
        webshop.meta.layout = WebshopLayout.Split;
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(page.locator('.preview-panel-column').getByTestId('order-hint-button')).toBeInViewport({ ratio: 1, timeout: 15000 });

        // The form moves to the page when the window becomes too narrow for a column
        await page.setViewportSize(phone);
        await expect(page.locator('.modern-webshop-view').getByTestId('order-hint-button')).toBeInViewport({ ratio: 1 });
        await expect(page.getByTestId('order-hint-button')).toHaveCount(1);
    });

    test('Limits the description of a form on the page, above the safe area', async ({ page }) => {
        await page.setViewportSize(phone);
        const webshop = await createWebshop([shortForm()], WebshopOrderMode.Single);
        await setSafeArea(page, 34);
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const { hint, more, saveButton } = locators(page);

        await expect(more).toBeVisible({ timeout: 15000 });
        await expect(hint).toHaveCount(0);
        // As close to the bottom as possible
        const box = (await saveButton.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(phone.height - 34 - 15);
        expect(box.y + box.height).toBeGreaterThan(phone.height - 34 - 15 - 10);
    });

    test('Shows nothing below the hint in the safe area of the page @extra', async ({ page }) => {
        await page.setViewportSize(phone);
        const webshop = await createWebshop([longForm()], WebshopOrderMode.Single);
        await setSafeArea(page, 34);
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(page.getByTestId('order-hint-button')).toBeInViewport({ ratio: 1, timeout: 15000 });

        const { bar, button } = await page.locator('.order-hint > .bar').evaluate(element => ({
            bar: element.getBoundingClientRect().bottom,
            button: element.querySelector('button')!.getBoundingClientRect().bottom,
        }));
        expect(bar).toBeCloseTo(phone.height, 0);
        expect(button).toBeCloseTo(phone.height - 34 - 15, 0);
    });

    for (const orderMode of [WebshopOrderMode.Cart, WebshopOrderMode.Single, WebshopOrderMode.Bulk]) {
        test(`Shows two lines of a long description in the product list (${orderMode}) @extra`, async ({ page }) => {
            const webshop = await createWebshop([shortForm(), longForm()], orderMode);
            await page.goto(WorkerData.urls.webshopUri(webshop.uri));

            const description = page.locator('.modern-webshop-view p').filter({ hasText: 'Paragraaf 1 met alle info' }).first();
            await expect(description).toBeVisible({ timeout: 15000 });
            const { height, lineHeight, text } = await description.evaluate(element => ({
                height: element.clientHeight,
                lineHeight: parseFloat(getComputedStyle(element).lineHeight),
                text: element.textContent,
            }));
            expect(Math.round(height / lineHeight)).toBe(2);
            // No empty line between the paragraphs
            expect(text).toContain('Paragraaf 1 met alle info over dit product\nParagraaf 2');
        });
    }
});
