// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { Order, Organization, OrganizationFactory, Webshop } from '@stamhoofd/models';
import { File, Image, PaymentMethod, Product, ProductPrice, ProductType, Resolution, RichText, STPackageBundle, TranslatedString, WebshopField, WebshopLayout, WebshopOrderMode, WebshopTicketType } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { WebshopOrderFlow } from '../flows/WebshopOrderFlow.js';
import { WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

let organizationCounter = 0;

async function createOrganization() {
    organizationCounter += 1;
    const organization = await new OrganizationFactory({
        name: `ModernShop${WorkerData.id}-${Date.now()}-${organizationCounter}`,
        packages: [STPackageBundle.Webshops],
    }).create();

    // Recalculate meta.packages so the public webshop is not rendered as "closed"
    await STPackageService.updateOrganizationPackages(organization.id);
    return (await Organization.getByID(organization.id))!;
}

/**
 * The payment step hides the checkout progress when the order preview has its own column (900px, see PreviewPanel)
 */
const withoutPreviewColumn = { width: 880, height: 800 };

/**
 * Wait until the navigation transition of the webshop is done: the navigation controller keeps the leaving view
 * next to the entering one until the transition ends.
 */
async function waitForNavigationTransition(page: Page) {
    await page.waitForFunction(() => document.querySelector('.webshop-controller-main .navigation-controller')?.children.length === 1);
}

async function fetchOrders(webshopId: string) {
    return await Order.select().where('webshopId', webshopId).fetch();
}

/**
 * A description that is longer than the screen of a smartphone
 */
function longDescription(paragraphCount = 40) {
    const paragraphs = Array.from({ length: paragraphCount }, (_, i) => `Paragraaf ${i + 1} met alle info over deze actie`);
    return TranslatedRichText.create(RichText.create({ text: paragraphs.join('\n'), html: paragraphs.map(p => `<p>${p}</p>`).join('') }));
}

test.describe('Modern webshop view @webshop-modern', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('Opens a webshop with a link that looks like a locale', async ({ page }) => {
        const organization = await createOrganization();

        for (const uri of ['31-12', 'ab-cd']) {
            // Left behind by a previous run
            await Webshop.delete().where('uri', uri);
            const { webshop } = await TestWebshops.create({ organization, name: `Locale link ${uri}` });
            webshop.uri = uri;
            await webshop.save();

            await page.goto(WorkerData.urls.webshopUri(uri));
            await expect(page.locator('.modern-webshop-view')).toContainText(webshop.meta.name.toString());
        }
    });

    test('Orders from the cart on the webshop page itself', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern cart ${WorkerData.id}`,
            productCount: 2,
            cartEnabled: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        const flow = new WebshopOrderFlow(page, { cartEnabled: true });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(page.locator('.modern-webshop-view')).toBeVisible();

        await flow.addProduct('Product 1');
        await flow.addProduct('Product 2', { count: 2 });

        // Adding stays on the webshop page; the toast opens the cart, which is pushed on the page itself
        await expect(page.getByTestId('cart-button')).toContainText('3');
        await page.getByTestId('cart-added-toast').first().getByRole('button', { name: 'Bekijk winkelmandje' }).click();
        await expect(page.locator('.cart-item-row')).toHaveCount(2);

        await flow.goToCheckout();
        await flow.fillCustomer();
        await flow.confirmPayment();
        await flow.expectOrderConfirmed();

        const orders = await fetchOrders(webshop.id);
        expect(orders).toHaveLength(1);
        expect(orders[0].data.cart.items.map(i => i.amount)).toEqual([1, 2]);
    });

    test('Returns to the cart from the checkout with the cart step in the progress', async ({ page }) => {
        await page.setViewportSize(withoutPreviewColumn);
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern back to cart ${WorkerData.id}`,
            productCount: 2,
            cartEnabled: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        const flow = new WebshopOrderFlow(page, { cartEnabled: true });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await flow.addProduct('Product 1');
        await flow.goToCheckout();
        await flow.fillCustomer();
        await expect(page.getByTestId('payment-step')).toBeVisible({ timeout: 15000 });

        await page.getByTestId('checkout-progress').getByRole('button', { name: 'Winkelmandje' }).click();
        await expect(page.getByTestId('payment-step')).toHaveCount(0);
        await expect(page.getByTestId('customer-step')).toHaveCount(0);
        await expect(page.getByTestId('cart-checkout-button')).toBeVisible();
        await expect(page.locator('.cart-item-row')).toHaveCount(1);
    });

    test('Shows the checkout progress in the cart and checkout steps', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern progress ${WorkerData.id}`,
            productCount: 2,
            cartEnabled: true,
            paymentMethods: [PaymentMethod.PointOfSale],
            deliveryCountries: [Country.France],
        });

        const flow = new WebshopOrderFlow(page, { cartEnabled: true });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        const progress = page.getByTestId('checkout-progress');
        await expect(progress).toHaveCount(0);

        await flow.addProduct('Product 1');
        await flow.openCart();
        const steps = progress.locator('.titles .title');
        const current = progress.locator('[aria-current="step"] .title');
        await expect(steps).toHaveText(['Winkelmandje', 'Leveringsadres', 'Contactgegevens', 'Betalen']);
        await expect(current).toHaveText('Winkelmandje');
        await expect(progress.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');

        // The next step continues like the button of the view: the address is validated first
        await progress.getByRole('button', { name: 'Leveringsadres' }).click();
        await expect(page.getByTestId('address-step')).toBeVisible();
        await expect(current).toHaveText('Leveringsadres');
        await progress.getByRole('button', { name: 'Contactgegevens' }).click();
        await expect(page.getByTestId('address-step').locator('.error-box').first()).toBeVisible();
        await expect(page.getByTestId('customer-step')).toHaveCount(0);

        await progress.getByRole('button', { name: 'Winkelmandje' }).click();
        await expect(page.getByTestId('address-step')).toHaveCount(0);
        await flow.fillDeliveryAddressStep({ street: 'Rue de Test', number: '10', postalCode: '75001', city: 'Paris', country: Country.France });
        await expect(current).toHaveText('Contactgegevens');
        // Previous steps and the next step can be clicked, later steps not
        await expect(progress.getByRole('button').locator('.title')).toHaveText(['Winkelmandje', 'Leveringsadres', 'Betalen']);

        // Not all titles fit on small screens: only the step number
        await page.setViewportSize({ width: 360, height: 700 });
        await expect(page.getByTestId('steps-compact')).toHaveText('Stap 3 van 4');
        await expect(progress).toBeInViewport();
        await page.getByTestId('steps-compact').click();
        await page.getByTestId('steps-menu').getByRole('button', { name: 'Leveringsadres' }).click();
        await expect(page.getByTestId('address-step')).toBeVisible();
        await expect(page.getByTestId('customer-step')).toHaveCount(0);
        await expect(page.getByTestId('steps-compact')).toHaveText('Stap 2 van 4');
        await page.getByTestId('steps-compact').click();
        await page.getByTestId('steps-menu').getByRole('button', { name: 'Contactgegevens' }).click();
        await expect(page.getByTestId('customer-step')).toBeVisible();

        await page.setViewportSize({ width: 1280, height: 800 });
        await expect(page.getByTestId('steps-compact')).toHaveCount(0);

        // Back to a previous step
        await progress.getByRole('button', { name: 'Leveringsadres' }).click();
        await expect(page.getByTestId('address-step')).toBeVisible();
        await expect(page.getByTestId('customer-step')).toHaveCount(0);
        await expect(current).toHaveText('Leveringsadres');
        await progress.getByRole('button', { name: 'Contactgegevens' }).click();
        await expect(page.getByTestId('customer-step')).toBeVisible();

        await flow.fillCustomer();
        await expect(page.getByTestId('payment-step')).toBeVisible({ timeout: 15000 });
        await expect(progress.getByRole('progressbar')).toHaveCount(0);
        await page.setViewportSize(withoutPreviewColumn);
        await expect(current).toHaveText('Betalen');
        await expect(progress.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');

        await flow.confirmPayment();
        await flow.expectOrderConfirmed();
        await expect(progress).toHaveCount(0);
    });

    test('Shows the cart below the progress bar when returning to it after a reload', async ({ page }) => {
        await page.setViewportSize(withoutPreviewColumn);
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern progress reload ${WorkerData.id}`,
            productCount: 2,
            cartEnabled: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        const flow = new WebshopOrderFlow(page, { cartEnabled: true });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await flow.addProduct('Product 1');
        await flow.goToCheckout();
        await flow.fillCustomer();
        await expect(page.getByTestId('payment-step')).toBeVisible({ timeout: 15000 });

        // The reload restores the cart below the steps. A slow cart chunk must never leave a loading view in its place.
        await page.route('**/CartView-*.js', async (route) => {
            await new Promise(resolve => setTimeout(resolve, 1000));
            await route.continue();
        });
        await page.reload();
        await expect(page.getByTestId('customer-step').or(page.getByTestId('payment-step'))).toBeVisible({ timeout: 15000 });

        // Every frame: every view below the progress bar (also the loading view of the cart) has the same top inset
        type SampleWindow = { insets: string[]; stopSamples: boolean };
        await page.evaluate(() => {
            const w = window as unknown as SampleWindow;
            w.insets = [];
            w.stopSamples = false;
            const sample = () => {
                for (const wrapper of document.querySelectorAll('.webshop-controller-main .navigation-controller > div')) {
                    if (!wrapper.querySelector('.modern-webshop-view')) {
                        w.insets.push(getComputedStyle(wrapper).getPropertyValue('--st-safe-area-top'));
                    }
                }
                if (!w.stopSamples) {
                    requestAnimationFrame(sample);
                }
            };
            requestAnimationFrame(sample);
        });

        await page.getByTestId('checkout-progress').getByRole('button', { name: 'Winkelmandje' }).click();
        await expect(page.getByTestId('cart-checkout-button')).toBeVisible();
        await waitForNavigationTransition(page);

        const insets = await page.evaluate(() => {
            const w = window as unknown as SampleWindow;
            w.stopSamples = true;
            return w.insets;
        });
        expect(insets.length).toBeGreaterThan(0);
        expect(new Set(insets).size).toBe(1);

        const progressBottom = (await page.getByTestId('checkout-progress').boundingBox())!;
        const cartTitle = (await page.locator('.cart-view main h1').boundingBox())!;
        expect(cartTitle.y).toBeGreaterThanOrEqual(progressBottom.y + progressBottom.height);
    });

    test('Keeps the webshop bar above the views while the cart opens', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern bar ${WorkerData.id}`,
            productCount: 2,
            cartEnabled: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        const flow = new WebshopOrderFlow(page, { cartEnabled: true });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await flow.addProduct('Product 1');

        // Sample the top of the screen on every frame: the loading view of the cart must never cover the bar
        type SampleWindow = { barSamples: boolean[]; stopBarSamples: boolean };
        await page.evaluate(() => {
            const w = window as unknown as SampleWindow;
            w.barSamples = [];
            w.stopBarSamples = false;
            const sample = () => {
                w.barSamples.push(!!document.elementFromPoint(5, 5)?.closest('.webshop-controller-bar'));
                if (!w.stopBarSamples) {
                    requestAnimationFrame(sample);
                }
            };
            requestAnimationFrame(sample);
        });

        await page.getByTestId('cart-button').click();
        await expect(page.locator('.cart-item-row')).toHaveCount(1);
        await waitForNavigationTransition(page);

        const samples = await page.evaluate(() => {
            const w = window as unknown as SampleWindow;
            w.stopBarSamples = true;
            return w.barSamples;
        });
        expect(samples.length).toBeGreaterThan(0);
        expect(samples.filter(onTop => !onTop)).toHaveLength(0);
    });

    test('Keeps the webshop bar without cart button above the order on small screens', async ({ page }) => {
        // Other pushed views slide the bar away on small screens
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.setViewportSize({ width: 390, height: 844 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern order bar ${WorkerData.id}`,
            productCount: 2,
            cartEnabled: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        const bar = page.locator('.webshop-controller-bar');
        const websiteLink = page.getByTestId('website-link');
        const backToWebshop = page.getByTestId('back-to-webshop-button');
        const flow = new WebshopOrderFlow(page, { cartEnabled: true });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(websiteLink).toBeVisible();
        await flow.addProduct('Product 1');
        await flow.goToCheckout();
        // The bar shows the checkout progress instead of the logo
        await expect(page.getByTestId('checkout-progress')).toBeInViewport();
        await expect(websiteLink).toHaveCount(0);
        await flow.fillCustomer();
        await flow.confirmPayment();
        await flow.expectOrderConfirmed();

        await expect(bar).toBeInViewport();
        await expect(page.getByTestId('cart-button')).toHaveCount(0);
        // The order replaces the website link with a link back to the webshop
        await expect(websiteLink).toHaveCount(0);
        await expect(backToWebshop).toBeVisible();

        // Back to the webshop: the cart button returns
        await page.goBack();
        await expect(page.locator('.modern-webshop-view')).toBeVisible();
        await expect(page.getByTestId('order-view')).toHaveCount(0);
        await expect(page.getByTestId('cart-button')).toBeVisible();

        // The link in the confirmation email
        const [order] = await fetchOrders(webshop.id);
        await page.goto(WorkerData.urls.webshopUri(webshop.uri) + '/order/' + order.id);
        await flow.expectOrderConfirmed();
        await expect(bar).toBeInViewport();
        await expect(page.getByTestId('cart-button')).toHaveCount(0);

        await backToWebshop.click();
        await expect(page.locator('.modern-webshop-view')).toBeVisible();
        await expect(page.getByTestId('order-view')).toHaveCount(0);
        await expect(websiteLink).toBeVisible();
    });

    test('Shows the product form on the page when a single product webshop has no description', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern inline ${WorkerData.id}`,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
            buildProducts: () => [Product.create({
                name: TranslatedString.create('Inkomticket'),
                description: TranslatedRichText.create(RichText.create({ text: 'Toegang tot het hele weekend' })),
                prices: [ProductPrice.create({ price: 1500 })],
                // Like the existing webshops that order one at a time: the amount can still be chosen
                allowMultiple: true,
                customFields: [WebshopField.create({ name: TranslatedString.create('Naam op badge'), required: true })],
            })],
        });
        // A description that was cleared in the editor leaves empty html behind
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: '\n', html: '<p></p><p></p>' }));
        await webshop.save();

        const flow = new WebshopOrderFlow(page, { cartEnabled: false });
        // A link to the checkout that someone shared opens the webshop, without an error about the form
        await page.goto(WorkerData.urls.webshopUri(webshop.uri) + '/checkout/customer');

        // The form replaces the order button and shows the description of the product, but not its name: the page
        // already has the title of the webshop.
        // In the stacked layout, the form is shown below the content.
        const view = page.locator('.modern-webshop');
        const form = view.getByTestId('cart-item-view');
        await expect(form).toBeVisible({ timeout: 15000 });
        await expect(view.getByTestId('single-order-button')).toHaveCount(0);
        await expect(view.getByRole('heading', { level: 1 })).toHaveText(`Modern inline ${WorkerData.id}`);
        await expect(form).toContainText('Toegang tot het hele weekend');
        await expect(page.locator('.toast-view')).toHaveCount(0);
        await expect(form.getByRole('heading', { name: 'Inkomticket' })).toHaveCount(0);

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(form).toBeVisible({ timeout: 15000 });

        // Changes are saved right away, so they survive reloads, also while the required field is still empty
        const amountInput = form.getByTestId('amount-number-input').locator('input');
        await amountInput.fill('2');
        await amountInput.press('Tab');
        for (let i = 0; i < 2; i++) {
            await page.reload();
            await expect(amountInput).toHaveValue(/^2/, { timeout: 15000 });
            await expect(form.locator('.error-box')).toHaveCount(0);
        }
        const badgeInput = form.locator('.field-box input');
        await badgeInput.fill('Jan');
        await amountInput.fill('3');
        await amountInput.press('Tab');

        await form.getByTestId('save-button').click();
        await expect(page.getByTestId('customer-step')).toBeVisible({ timeout: 15000 });

        // Fewer left than chosen during the checkout: back to the form, which kept what was filled in
        webshop.products[0].stock = 2;
        await webshop.save();
        await flow.fillCustomer();
        const toast = page.locator('.toast-view').first();
        await expect(toast).toContainText('nog maar 2 stuks beschikbaar', { timeout: 15000 });
        await toast.click();
        await expect(form.locator('.error-box')).toContainText('nog maar 2 stuks beschikbaar');
        await expect(badgeInput).toHaveValue('Jan');
        await amountInput.fill('2');
        await amountInput.press('Tab');

        // Only one per order anymore: the amount can't be chosen in the form, so it is lowered with a message
        webshop.products[0].maxPerOrder = 1;
        await webshop.save();
        await page.reload();
        await expect(toast).toBeVisible({ timeout: 15000 });
        await toast.click();
        await expect(badgeInput).toHaveValue('Jan');
        await expect(amountInput).toHaveCount(0);
        await form.getByTestId('save-button').click();

        await flow.goToCheckout();
        await flow.fillCustomer();
        await flow.confirmPayment();
        await flow.expectOrderConfirmed();

        const orders = await fetchOrders(webshop.id);
        expect(orders).toHaveLength(1);
        expect(orders[0].data.cart.items.map(i => i.amount)).toEqual([1]);
    });

    test('Continues to the checkout from the product form of a free webshop', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern free ${WorkerData.id}`,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
            buildProducts: () => [Product.create({
                name: TranslatedString.create('Ticketje'),
                prices: [ProductPrice.create({ name: TranslatedString.create('Volwassen'), price: 0 }), ProductPrice.create({ name: TranslatedString.create('Kind'), price: 0 })],
            })],
        });

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const form = page.locator('.modern-webshop').getByTestId('cart-item-view');
        await expect(form).toBeVisible({ timeout: 15000 });
        await form.getByTestId('save-button').click();

        await expect(page.getByTestId('customer-step')).toBeVisible({ timeout: 15000 });
        // Without a cart there is no cart step, and nothing to pay
        await expect(page.getByTestId('checkout-progress').locator('.titles .title')).toHaveText(['Contactgegevens', 'Nakijken']);
        const flow = new WebshopOrderFlow(page, { cartEnabled: false });
        await flow.fillCustomer();
        await flow.confirmPayment();
        await flow.expectOrderConfirmed();

        // A second order from the same page, without reloading
        await page.goBack();
        await expect(form).toBeVisible({ timeout: 15000 });
        await form.getByTestId('save-button').click();
        await expect(page.getByTestId('customer-step')).toBeVisible({ timeout: 15000 });
        await page.getByTestId('customer-step').getByTestId('save-button').click();
        await flow.confirmPayment();
        await flow.expectOrderConfirmed();
        await expect(page.locator('.error-box')).toHaveCount(0);
        expect(await fetchOrders(webshop.id)).toHaveLength(2);
    });

    test('Orders a single product without a cart', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern single ${WorkerData.id}`,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: 'Alle info over deze actie', html: '<p>Alle info over deze actie</p>' }));
        webshop.products[0].description = TranslatedRichText.create(RichText.create({ text: 'Info over het product' }));
        await webshop.save();

        const flow = new WebshopOrderFlow(page, { cartEnabled: false });
        // A link to the checkout that someone shared opens the webshop, without an error about an empty cart
        await page.goto(WorkerData.urls.webshopUri(webshop.uri) + '/checkout/customer');

        // One product, no cart and two descriptions: the page has a single order button instead of a product list
        const orderButton = page.getByTestId('single-order-button');
        await expect(orderButton).toBeVisible({ timeout: 15000 });
        await expect(page.locator('.toast-view')).toHaveCount(0);
        await orderButton.click();
        const cartItemView = page.getByTestId('cart-item-view');
        await expect(cartItemView).toBeVisible();

        // Changes are saved right away: closing does not ask to discard them, and reopening shows them again
        const amountInput = cartItemView.getByTestId('amount-number-input').locator('input');
        await amountInput.fill('3');
        await amountInput.press('Tab');
        await page.goBack();
        await expect(cartItemView).toBeHidden();
        await orderButton.click();
        await expect(amountInput).toHaveValue(/^3/);
        await cartItemView.getByTestId('save-button').click();

        await flow.goToCheckout();
        await flow.fillCustomer();
        await flow.confirmPayment();
        await flow.expectOrderConfirmed();

        const orders = await fetchOrders(webshop.id);
        expect(orders).toHaveLength(1);
        expect(orders[0].data.cart.items.map(i => i.amount)).toEqual([3]);
    });

    test('Closes the seat selection when continuing from a single seated product', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern single seats ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            productCount: 1,
            cartEnabled: false,
            withSeatingPlan: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: 'Alle info over deze voorstelling', html: '<p>Alle info over deze voorstelling</p>' }));
        webshop.products[0].description = TranslatedRichText.create(RichText.create({ text: 'Info over de voorstelling' }));
        await webshop.save();

        const flow = new WebshopOrderFlow(page, { cartEnabled: false });
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));

        const form = page.getByTestId('cart-item-view');
        await page.getByTestId('single-order-button').click();
        await form.getByTestId('save-button').click();

        const seatsView = page.getByTestId('choose-seats-view');
        await expect(seatsView).toBeVisible();
        await seatsView.getByTestId('seat-button').first().click();
        await seatsView.getByTestId('confirm-seats-button').click();
        await expect(seatsView).toBeHidden();
        await expect(page.getByTestId('customer-step')).toBeVisible({ timeout: 15000 });

        // Someone else takes the chosen seat during the checkout: back to the webshop, where the form still tells it
        await TestWebshops.takeFirstSeat(webshop);
        await flow.fillCustomer();
        const toast = page.locator('.toast-view').first();
        await expect(toast).toContainText('niet meer beschikbaar', { timeout: 15000 });
        await toast.click();
        await page.getByTestId('single-order-button').click();
        await expect(form.locator('.error-box')).toContainText('niet meer beschikbaar');
        await form.getByTestId('save-button').click();
        await seatsView.getByTestId('seat-button').nth(1).click();
        await seatsView.getByTestId('confirm-seats-button').click();
        await expect(seatsView).toBeHidden();

        await flow.fillCustomer();
        await flow.confirmPayment();
        await flow.expectOrderConfirmed();

        const orders = await fetchOrders(webshop.id);
        expect(orders).toHaveLength(1);
        expect(orders[0].data.cart.items[0].seats).toHaveLength(1);
    });

    test('Only shows a seat error in the form on the page when a chosen seat got taken', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern inline seats ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            productCount: 1,
            cartEnabled: false,
            withSeatingPlan: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        const flow = new WebshopOrderFlow(page, { cartEnabled: false });
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));

        // The seats are only chosen after the form: missing seats are not an error yet
        const form = page.locator('.modern-webshop-view').getByTestId('cart-item-view');
        await expect(form.getByTestId('save-button')).toContainText('Kies plaatsen', { timeout: 15000 });
        await expect(form.locator('.error-box')).toHaveCount(0);

        // Also not with a link to the checkout that someone shared
        await page.goto(WorkerData.urls.webshopUri(webshop.uri) + '/checkout/customer');
        await expect(form.getByTestId('save-button')).toBeVisible({ timeout: 15000 });
        await expect(form.locator('.error-box')).toHaveCount(0);
        await expect(page.locator('.toast-view')).toHaveCount(0);

        await form.getByTestId('save-button').click();
        const seatsView = page.getByTestId('choose-seats-view');
        // Continuing without a seat is not possible
        await expect(seatsView.getByTestId('confirm-seats-button')).toBeDisabled();
        await seatsView.getByTestId('seat-button').first().click();
        await seatsView.getByTestId('confirm-seats-button').click();
        await expect(page.getByTestId('customer-step')).toBeVisible({ timeout: 15000 });

        // With the seats chosen, the checkout continues after a reload
        await page.reload();
        await expect(page.getByTestId('customer-step')).toBeVisible({ timeout: 15000 });

        // Someone else takes the chosen seat
        await TestWebshops.takeFirstSeat(webshop);
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(form.locator('.error-box')).toContainText('niet meer beschikbaar', { timeout: 15000 });

        // With one more ticket, seats still have to be chosen: not an error
        const amountInput = form.getByTestId('amount-number-input').locator('input');
        await amountInput.fill('2');
        await amountInput.press('Tab');
        await page.reload();
        await expect(amountInput).toHaveValue(/^2/, { timeout: 15000 });
        await expect(form.locator('.error-box')).toHaveCount(0);

        // The taken seat is no longer selected, so two other seats can be chosen
        await form.getByTestId('save-button').click();
        await seatsView.getByTestId('seat-button').nth(1).click();
        await seatsView.getByTestId('seat-button').nth(2).click();
        await seatsView.getByTestId('confirm-seats-button').click();
        await flow.fillCustomer();
        await expect(page.getByTestId('payment-step')).toBeVisible({ timeout: 15000 });
        // The order view reloads the webshop after it cleared the cart
        const reloaded = page.waitForResponse(r => r.request().method() === 'GET' && r.url().endsWith('/webshop/' + webshop.id));
        await flow.confirmPayment();
        await flow.expectOrderConfirmed();
        await reloaded;

        const orders = await fetchOrders(webshop.id);
        expect(orders).toHaveLength(1);
        expect(orders[0].data.cart.items[0].seats.map(s => s.row + s.seat)).toEqual(['A2', 'A3']);

        // Back in the webshop, the next order starts without the seats of the previous one
        await page.goBack();
        await expect(form).toBeVisible({ timeout: 15000 });
        await expect(form.locator('.error-box')).toHaveCount(0);
        await form.getByTestId('save-button').click();
        await expect(seatsView.getByTestId('confirm-seats-button')).toBeDisabled();
    });

    test('Shows the products next to the content in the split layout @extra', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern split ${WorkerData.id}`,
            productCount: 2,
            cartEnabled: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.layout = WebshopLayout.Split;
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: 'Alle info over deze actie', html: '<p>Alle info over deze actie</p>' }));
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const column = page.locator('.preview-panel-column');
        await expect(column.getByTestId('product-box')).toHaveCount(2, { timeout: 15000 });
        await expect(page.locator('.modern-webshop-view').getByText('Alle info over deze actie')).toBeVisible();
        // Without a custom title: the default title for what the webshop sells
        await expect(column.getByRole('heading', { level: 2, name: 'Artikelen' })).toBeVisible();

        // On small screens the products move below the content
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(column).toBeHidden();
        await expect(page.locator('.modern-webshop-view').getByTestId('product-box')).toHaveCount(2);
        await expect(page.getByRole('heading', { level: 2, name: 'Artikelen' })).toHaveCount(0);
    });

    test('Shows the product form next to the description in the split layout @extra', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern split single ${WorkerData.id}`,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.layout = WebshopLayout.Split;
        webshop.meta.orderTitle = TranslatedString.create('Koop hier je ticket');
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: 'Alle info over deze actie', html: '<p>Alle info over deze actie</p>' }));
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(page.locator('.preview-panel-column').getByTestId('cart-item-view')).toBeVisible({ timeout: 15000 });
        await expect(page.getByTestId('single-order-button')).toHaveCount(0);
        await expect(page.locator('.modern-webshop-view').getByText('Alle info over deze actie')).toBeVisible();
        await expect(page.locator('.preview-panel-column').getByRole('heading', { level: 2, name: 'Koop hier je ticket' })).toBeVisible();

        // Below the content, the form follows the title of the webshop without a title of its own
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.getByTestId('cart-item-view')).toBeVisible();
        await expect(page.getByRole('heading', { level: 2, name: 'Koop hier je ticket' })).toHaveCount(0);
    });

    test('Keeps the order button below the description in the stacked layout @extra', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern stacked ${WorkerData.id}`,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: 'Alle info over deze actie', html: '<p>Alle info over deze actie</p>' }));
        webshop.products[0].description = TranslatedRichText.create(RichText.create({ text: 'Info over het product' }));
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(page.locator('.modern-webshop-view').getByTestId('single-order-button')).toBeVisible({ timeout: 15000 });
        await expect(page.getByTestId('cart-item-view')).toHaveCount(0);
        await expect(page.locator('.preview-panel-column')).toBeHidden();
    });

    test('Points to the order button of one product below a long description @extra', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern long description ${WorkerData.id}`,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.description = longDescription();
        webshop.products[0].description = TranslatedRichText.create(RichText.create({ text: 'Info over het product' }));
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const orderButton = page.locator('.modern-webshop-view').getByTestId('single-order-button');
        const hint = page.getByTestId('order-hint-button');

        // The order button is below the description: the hint has its text and scrolls to it
        await expect(hint).toBeInViewport({ ratio: 1, timeout: 15000 });
        await expect(hint).toContainText('Bestellen');
        await expect(orderButton).not.toBeInViewport();

        await hint.click();
        await expect(orderButton).toBeInViewport({ ratio: 1 });
        await expect(hint).toBeHidden();
    });

    test('Points to the button of the form on the page until it is on the screen @extra', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern seats hint ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            productCount: 1,
            cartEnabled: false,
            withSeatingPlan: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.description = longDescription(25);
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const hint = page.getByTestId('order-hint-button');
        const form = page.locator('.modern-webshop-view').getByTestId('cart-item-view');
        const saveButton = form.getByTestId('save-button');

        // The form starts on the screen, but its button (choosing seats) is below it: the hint has the same text
        await expect(hint).toBeInViewport({ ratio: 1, timeout: 15000 });
        await expect(hint).toContainText('Kies plaatsen');
        await expect(form).toBeInViewport();
        await expect(saveButton).not.toBeInViewport();

        // Scrolled until the button of the form is against the bottom of the screen: the hint still covers it, with space below it
        await saveButton.evaluate((button) => {
            let scroller = button.parentElement;
            while (scroller && !(scroller.scrollHeight > scroller.clientHeight && ['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY))) {
                scroller = scroller.parentElement;
            }
            (scroller ?? document.scrollingElement!).scrollTop += button.getBoundingClientRect().bottom - window.innerHeight + 1;
        });
        await expect(saveButton).toBeInViewport({ ratio: 1 });
        await expect(hint).toBeVisible();

        // At the place of the button of the hint, only the button of the form is shown
        await hint.click();
        await expect(hint).toBeHidden();
        await expect(saveButton).toBeInViewport({ ratio: 1 });
        const box = (await saveButton.boundingBox())!;
        expect(page.viewportSize()!.height - (box.y + box.height)).toBeGreaterThanOrEqual(10);
    });

    test('Points to the products below a long description', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern order hint ${WorkerData.id}`,
            orderMode: WebshopOrderMode.Single,
            paymentMethods: [PaymentMethod.PointOfSale],
            buildProducts: () => [
                Product.create({ name: TranslatedString.create('Kamp kapoenen'), prices: [ProductPrice.create({ price: 120_0000 })] }),
                Product.create({ name: TranslatedString.create('Kamp welpen'), prices: [ProductPrice.create({ price: 140_0000 })] }),
            ],
        });
        webshop.meta.description = longDescription();
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const hint = page.getByTestId('order-hint-button');
        const firstProduct = page.getByTestId('single-product-row').first();

        // The products are below the screen: the hint at the bottom of the screen scrolls to them
        await expect(hint).toBeInViewport({ ratio: 1, timeout: 15000 });
        await expect(firstProduct).not.toBeInViewport();
        await hint.click();
        await expect(firstProduct).toBeInViewport();
        await expect(hint).toBeHidden();
    });

    test('Does not point to the products when they are on the screen @extra', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern no order hint ${WorkerData.id}`,
            orderMode: WebshopOrderMode.Single,
            paymentMethods: [PaymentMethod.PointOfSale],
            buildProducts: () => [
                Product.create({ name: TranslatedString.create('Kamp kapoenen'), prices: [ProductPrice.create({ price: 120_0000 })] }),
                Product.create({ name: TranslatedString.create('Kamp welpen'), prices: [ProductPrice.create({ price: 140_0000 })] }),
            ],
        });
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: 'Alle info over deze actie', html: '<p>Alle info over deze actie</p>' }));
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(page.getByTestId('single-product-row').first()).toBeInViewport({ timeout: 15000 });
        await expect(page.getByTestId('order-hint-button')).toBeHidden();
    });

    test('Points to the form on the page with the text of its order button @extra', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern form hint ${WorkerData.id}`,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.description = longDescription();
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const hint = page.getByTestId('order-hint-button');
        const saveButton = page.locator('.modern-webshop-view').getByTestId('cart-item-view').getByTestId('save-button');
        await expect(hint).toBeInViewport({ ratio: 1, timeout: 15000 });
        await expect(hint).toContainText('Bestellen');
        await expect(saveButton).toContainText('Bestellen');

        // The keyboard skips the hint. Checked on the attribute: pressing Tab never reaches the hint anyway, because it
        // hides once the order button is on the screen
        await expect(hint).toHaveAttribute('tabindex', '-1');

        await hint.click();
        await expect(saveButton).toBeInViewport({ ratio: 1 });
        await expect(hint).toBeHidden();
    });

    test('Does not point to a form on the page that can not be ordered @extra', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern sold out hint ${WorkerData.id}`,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.description = longDescription();
        webshop.products[0].stock = 0;
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const form = page.locator('.modern-webshop-view').getByTestId('cart-item-view');
        // The form is below the description, but has no order button to point to
        await expect(form).toHaveCount(1, { timeout: 15000 });
        await expect(form.getByTestId('save-button')).toHaveCount(0);
        await expect(form).not.toBeInViewport();
        // The hint starts hidden: only check it once the position of the form was observed (delivered before the next frame)
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await expect(page.getByTestId('order-hint-button')).toBeHidden();
    });

    test('Only points to the products when they are below the content and the cart is empty', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern split hint ${WorkerData.id}`,
            productCount: 2,
            cartEnabled: true,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.layout = WebshopLayout.Split;
        webshop.meta.description = longDescription();
        await webshop.save();

        const flow = new WebshopOrderFlow(page, { cartEnabled: true });
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));

        // Next to the content, the products are always on the screen
        await expect(page.locator('.preview-panel-column').getByTestId('product-box')).toHaveCount(2, { timeout: 15000 });
        await expect(page.getByTestId('order-hint-button')).toHaveCount(0);

        // Below the content, they are below the long description
        await page.setViewportSize({ width: 390, height: 844 });
        const hint = page.getByTestId('order-hint-button');
        await expect(hint).toBeInViewport({ ratio: 1 });
        await expect(hint).toContainText('Bestellen');

        // With something in the cart, the cart button sticks to the bottom of the screen instead
        await flow.addProduct('Product 1');
        await expect(page.getByTestId('open-cart-button')).toBeVisible();
        await expect(hint).toHaveCount(0);

        // Closing the product restored the scroll position of the page: only scrolling by the user closes the toast
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await expect(page.getByTestId('cart-added-toast')).toBeVisible();
        await expect(page.locator('.toast-box .move-leave-active')).toHaveCount(0);

        await page.mouse.move(195, 300);
        await page.mouse.wheel(0, -100);
        await expect(page.getByTestId('cart-added-toast')).toHaveCount(0, { timeout: 3000 });
    });

    test('Does not point to the order button before the webshop opens @extra', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern opens later ${WorkerData.id}`,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.description = longDescription();
        webshop.meta.openAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        webshop.products[0].description = TranslatedRichText.create(RichText.create({ text: 'Info over het product' }));
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const view = page.locator('.modern-webshop-view');
        // The products can be viewed, but ordering is not pushed forward until it is possible
        await expect(view.getByTestId('single-order-button')).toHaveCount(1, { timeout: 15000 });
        await expect(view.getByTestId('single-order-button')).not.toBeInViewport();
        await expect(page.getByTestId('order-hint-button')).toHaveCount(0);
    });

    test('Shows the product form below the description when the product has no description or photo @extra', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern stacked inline ${WorkerData.id}`,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: 'Alle info over deze actie', html: '<p>Alle info over deze actie</p>' }));
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const view = page.locator('.modern-webshop-view');
        await expect(view.getByTestId('cart-item-view')).toBeVisible({ timeout: 15000 });
        await expect(view.getByText('Alle info over deze actie')).toBeVisible();
        await expect(page.getByTestId('single-order-button')).toHaveCount(0);

        // Below the content, the form has no title of its own
        await expect(view.getByTestId('cart-item-view').getByRole('heading', { level: 2, name: 'Product 1' })).toHaveCount(0);
    });

    test('Shows an order button when the single product has a photo @extra', async ({ page }) => {
        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern photo ${WorkerData.id}`,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        // Without a webshop description: the photo of the product alone is enough for a separate step
        webshop.products[0].images = [Image.create({
            source: new File({ id: 'product-photo', server: 'https://files.example.com', path: 'product-photo.jpg', size: 1000 }),
        })];
        await webshop.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await expect(page.locator('.modern-webshop-view').getByTestId('single-order-button')).toBeVisible({ timeout: 15000 });
        await expect(page.getByTestId('cart-item-view')).toHaveCount(0);
    });

    test('Shows the full tag of a ticket that can be ordered later in the product grid @extra', async ({ page }) => {
        const photo = new File({ id: 'product-photo', server: 'https://files.example.com', path: 'product-photo.svg', size: 1000 });
        await page.route(photo.getPublicPath(), route => route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#ccc"/></svg>',
        }));

        const organization = await createOrganization();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Modern tags ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            cartEnabled: true,
            paymentMethods: [PaymentMethod.PointOfSale],
            // A fixed date with a long month name, so the width of the tag does not depend on when the test runs
            buildProducts: () => ['Product 1', 'Product 2'].map(name => Product.create({
                name: TranslatedString.create(name),
                type: ProductType.Ticket,
                enableAfter: new Date('2099-09-30T10:00:00+02:00'),
                prices: [ProductPrice.create({ name: TranslatedString.create('Kind'), price: 12_0000 }), ProductPrice.create({ name: TranslatedString.create('Volwassen'), price: 20_0000 })],
                // A photo leaves less room for the tag
                images: name === 'Product 2' ? [Image.create({ source: photo, resolutions: [new Resolution({ file: photo, width: 100, height: 100 })] })] : [],
            })),
        });

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        const tags = page.locator('.modern-webshop-view').getByTestId('product-box').locator('.price .style-tag');
        await expect(tags).toHaveCount(2, { timeout: 15000 });
        await expect(page.getByTestId('product-box').locator('figure img')).toBeVisible();

        // The cards of the grid are the narrowest just above the width where the grid starts
        for (const width of [390, 700, 760, 820, 900, 1280]) {
            await page.setViewportSize({ width, height: 900 });
            for (const tag of await tags.all()) {
                await expect(tag).toBeVisible();
                const clipped = await tag.evaluate(el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
                expect(clipped, `tag clipped at a width of ${width}px`).toBe(false);
            }
        }
    });
});
