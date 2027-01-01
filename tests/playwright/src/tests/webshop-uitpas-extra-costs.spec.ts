// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Browser, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService, UitpasMocker } from '@stamhoofd/backend/tests/helpers';
import { Order, Organization, OrganizationFactory, UitpasClientCredential, UserFactory, Webshop } from '@stamhoofd/models';
import { Option, OptionMenu, PaymentMethod, Permissions, Product, ProductPrice, ProductType, STPackageBundle, SeatingPlanCategory, Token as TokenStruct, TranslatedString, UitpasEventResponse, Version, WebshopOrderMode, WebshopTicketType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WebshopOrderFlow } from '../flows/WebshopOrderFlow.js';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

/**
 * Creates a webshop with a ticket of € 20, a UiTPAS social tariff of € 4, an option of € 3 and optionally seats of € 5
 * extra.
 */
async function createWebshop({ linked, seats, orderMode }: { linked: boolean; seats: boolean; orderMode?: WebshopOrderMode }) {
    const key = `${WorkerData.id}-${Date.now()}`;
    const created = await new OrganizationFactory({ name: `Uitpas${key}`, packages: [STPackageBundle.Webshops] }).create();
    await STPackageService.updateOrganizationPackages(created.id);
    const organization = (await Organization.getByID(created.id))!;

    const credential = new UitpasClientCredential();
    credential.organizationId = organization.id;
    credential.clientId = 'test-client';
    credential.clientSecret = 'sk_test_client';
    await credential.save();

    const basePrice = ProductPrice.create({ name: TranslatedString.create('Basistarief'), price: 20_00_00 });
    const { webshop } = await TestWebshops.create({
        organization,
        name: `Theater ${key}`,
        ticketType: WebshopTicketType.Tickets,
        orderMode,
        withSeatingPlan: seats,
        paymentMethods: [PaymentMethod.PointOfSale],
        buildProducts: ({ seatingPlanId }) => [Product.create({
            name: TranslatedString.create('Voorstelling'),
            type: ProductType.Ticket,
            seatingPlanId,
            prices: [basePrice, ProductPrice.create({ name: TranslatedString.create('Kansentarief'), price: 4_00_00, uitpasBaseProductPriceId: basePrice.id })],
            optionMenus: [OptionMenu.create({
                name: TranslatedString.create('Drankje'),
                options: [Option.create({ name: TranslatedString.create('Water'), price: 0 }), Option.create({ name: TranslatedString.create('Cocktail'), price: 3_00_00 })],
            })],
            uitpasEvent: linked ? UitpasEventResponse.create({ url: 'https://io-test.uitdatabank.be/event/test-event', name: 'Voorstelling' }) : null,
        })],
    });

    if (seats) {
        const seatingPlan = TestWebshops.seatingPlanOf(webshop);
        seatingPlan.categories = [SeatingPlanCategory.create({ id: 'vip', name: TranslatedString.create('VIP'), price: 5_00_00 })];
        for (const seat of seatingPlan.sections[0].rows.flatMap(row => row.seats)) {
            seat.category = 'vip';
        }
        await webshop.save();
    }
    return { organization, webshop };
}

async function loginAsAdmin(page: Page, organization: Organization) {
    const user = await new UserFactory({
        email: `admin-${WorkerData.id}-${Date.now()}@test.be`,
        organization,
        permissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
    await page.addInitScript(({ organizationId, token }) => {
        window.localStorage.setItem('token-' + organizationId, token);
    }, { organizationId: organization.id, token });
}

/**
 * Turns on the setting for the social tariff in the dashboard. Only without a linked event, the discount can be chosen.
 */
async function enableReducedExtraCosts(page: Page, webshop: Webshop, { discount }: { discount: string | null }) {
    await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
    await page.getByRole('heading', { name: 'Aanbod tickets en vouchers', exact: true }).click();

    const productList = page.getByTestId('save-view').filter({ has: page.getByTestId('add-product-button') });
    await productList.getByRole('heading', { name: 'Voorstelling', exact: true }).click();
    const productView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Voorstelling bewerken' }) });
    await productView.getByRole('heading', { name: 'Kansentarief', exact: true }).click();

    const setting = page.getByTestId('uitpas-extra-costs-checkbox');
    const priceView = page.getByTestId('save-view').filter({ has: setting });
    await setting.locator('label').first().click();
    const discountInput = setting.locator('input:not([type="checkbox"])');
    if (discount === null) {
        await expect(setting.locator('input[type="checkbox"]')).toBeChecked();
        await expect(discountInput).toHaveCount(0);
    } else {
        await expect(discountInput).toHaveValue(/80/);
        await discountInput.fill(discount);
    }
    await priceView.getByTestId('save-button').click();
    await expect(setting).toHaveCount(0);
    await productView.getByTestId('save-button').click();
    await expect(productView).toHaveCount(0);
    await productList.getByTestId('save-button').click();
    await expect(productList).toHaveCount(0, { timeout: 15_000 });
}

/**
 * A visitor orders one ticket with the social tariff
 */
async function orderSocialTariff(browser: Browser, webshop: Webshop, uitpasNumber = '0900011354819') {
    const visitorContext = await browser.newContext();
    const visitorPage = await visitorContext.newPage();
    const flow = new WebshopOrderFlow(visitorPage, { cartEnabled: true });
    await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
    await visitorPage.getByTestId('product-box').filter({ hasText: 'Voorstelling' }).click();
    const cartItemView = visitorPage.getByTestId('cart-item-view');
    await cartItemView.locator('label').filter({ hasText: 'Kansentarief' }).click();
    await cartItemView.getByTestId('uitpas-input').fill(uitpasNumber);
    await cartItemView.getByTestId('save-button').click();
    await expect(visitorPage.getByTestId('cart-added-toast').first()).toBeVisible();
    await flow.goToCheckout();
    await flow.fillCustomer();
    await flow.confirmPayment();
    await flow.expectOrderConfirmed();
    await visitorContext.close();
}

test.describe('UiTPAS social tariff on options and seats @uitpas-extra-costs', () => {
    test.describe.configure({ timeout: 120_000 });

    const uitpasMocker = new UitpasMocker();

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        uitpasMocker.start();
    });

    test.beforeEach(() => {
        uitpasMocker.reset();
    });

    test.afterAll(() => {
        uitpasMocker.stop();
    });

    for (const { name, linked, discount, optionPrice, seatPrice, seatsButton, total, regularPrices } of [
        // € 4 + 25% of € 8
        { name: 'the chosen discount without a linked event', linked: false, discount: '75', optionPrice: '0,75', seatPrice: '1,25', seatsButton: '6', total: 6_00_00, regularPrices: [] },
        // An estimate of 20% at first, the tariff of the mocked UiTPAS API is 25%, which is known when choosing seats
        { name: 'the tariff of UiTPAS with a linked event', linked: true, discount: null, optionPrice: '0,60', seatPrice: '1,25', seatsButton: '7', total: 7_00_00, regularPrices: ['28.00'] },
    ]) {
        test(`a visitor pays ${name}`, async ({ page, browser }) => {
            const { organization, webshop } = await createWebshop({ linked, seats: true });
            await loginAsAdmin(page, organization);
            const dashboard = new DashboardPage(page);
            await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
            await dashboard.openTab(DashboardTab.Webshops);
            await enableReducedExtraCosts(page, webshop, { discount });

            // A visitor is not logged in
            const visitorContext = await browser.newContext();
            const visitorPage = await visitorContext.newPage();
            const flow = new WebshopOrderFlow(visitorPage, { cartEnabled: true });
            await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
            await visitorPage.getByTestId('product-box').filter({ hasText: 'Voorstelling' }).click();

            const cartItemView = visitorPage.getByTestId('cart-item-view');
            const option = cartItemView.locator('label').filter({ hasText: 'Cocktail' });
            await option.click();
            await expect(option).toContainText(/\+\s€\s3$/);
            await cartItemView.locator('label').filter({ hasText: 'Kansentarief' }).click();
            await expect(option).toContainText(new RegExp(`\\+\\s€\\s${optionPrice}`));
            await cartItemView.getByTestId('uitpas-input').fill('0900011354819');
            await cartItemView.getByTestId('save-button').click();

            const seatsView = visitorPage.getByTestId('choose-seats-view');
            await seatsView.getByTestId('seat-button').first().click();
            await expect(seatsView.getByTestId('seat-category-legend')).toContainText(new RegExp(`\\+\\s€\\s${seatPrice}`));
            await expect(seatsView.getByTestId('confirm-seats-button')).toContainText(new RegExp(`€\\s${seatsButton}`));
            await seatsView.getByTestId('confirm-seats-button').click();
            await expect(visitorPage.getByTestId('cart-added-toast').first()).toBeVisible();

            await flow.goToCheckout();
            await flow.fillCustomer();
            await flow.confirmPayment();
            await flow.expectOrderConfirmed();
            await visitorContext.close();

            const [order] = await Order.where({ webshopId: webshop.id });
            expect(order.data.totalPrice).toBe(total);
            expect(uitpasMocker.ticketSales.map(s => s.regularPrice)).toEqual(regularPrices);
        });
    }

    for (const orderMode of [WebshopOrderMode.Cart, WebshopOrderMode.Single, WebshopOrderMode.Bulk]) {
        test(`without seats, a visitor first sees a different tariff of UiTPAS in order mode ${orderMode}`, async ({ page }) => {
            const { webshop } = await createWebshop({ linked: true, seats: false, orderMode });
            webshop.products[0].prices[1].uitpasReducesExtraCosts = true;
            await webshop.save();

            const flow = new WebshopOrderFlow(page, { orderMode });
            await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
            if (orderMode === WebshopOrderMode.Bulk) {
                await flow.setBulkAmount('Voorstelling', 1, 'Kansentarief');
                await flow.startBulkOrder();
            } else if (orderMode === WebshopOrderMode.Cart) {
                await page.getByTestId('product-box').filter({ hasText: 'Voorstelling' }).click();
            }

            const view = orderMode === WebshopOrderMode.Bulk ? flow.detailsStep() : page.getByTestId('cart-item-view');
            if (orderMode !== WebshopOrderMode.Bulk) {
                await view.locator('label').filter({ hasText: 'Kansentarief' }).click();
            }
            const option = view.locator('label').filter({ hasText: 'Cocktail' });
            await option.click();
            await view.getByTestId('uitpas-input').fill('0900011354819');
            await expect(option).toContainText(/€\s0,60/);
            await view.getByTestId('save-button').click();

            // 25% of € 23 instead of 20%
            await expect(view.getByTestId('input-error')).toContainText(/€\s5,75.*€\s4,60/);
            await expect(option).toContainText(/€\s0,75/);
            await view.getByTestId('save-button').click();

            // The tariff changes before the visitor pays: back to the ticket, which has the new price
            const goToCheckout = async () => {
                if (orderMode === WebshopOrderMode.Cart) {
                    await flow.goToCheckout();
                }
                await flow.fillCustomer();
            };
            await goToCheckout();
            uitpasMocker.tariffShare = 0.5;
            await flow.confirmPayment();
            if (orderMode === WebshopOrderMode.Cart) {
                await expect(page.getByTestId('cart-checkout-button')).toBeVisible();
                await expect(page.getByText(/€\s11,50/).first()).toBeVisible();
            } else {
                await expect(option).toContainText(/€\s1,50/);
                await view.getByTestId('save-button').click();
            }

            await goToCheckout();
            await flow.confirmPayment();
            await flow.expectOrderConfirmed();
            const [order] = await Order.where({ webshopId: webshop.id });
            expect(order.data.totalPrice).toBe(11_50_00);
        });
    }

    test('a new base price is only saved with the social tariff of UiTPAS', async ({ page }) => {
        const { organization, webshop } = await createWebshop({ linked: true, seats: false });
        uitpasMocker.staticTariffUnavailable = true;
        await loginAsAdmin(page, organization);
        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
        await page.getByRole('heading', { name: 'Aanbod tickets en vouchers', exact: true }).click();
        const productList = page.getByTestId('save-view').filter({ has: page.getByTestId('add-product-button') });
        await productList.getByRole('heading', { name: 'Voorstelling', exact: true }).click();
        const productView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Voorstelling bewerken' }) });
        const priceView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Tarief bewerken' }) });
        const openBasePrice = async () => await productView.getByRole('heading', { name: 'Basistarief', exact: true }).click();

        // Other changes don't need UiTPAS
        await openBasePrice();
        await priceView.getByRole('textbox').first().fill('Gewoon tarief');
        await priceView.getByTestId('save-button').click();
        await expect(priceView).toHaveCount(0);

        await productView.getByRole('heading', { name: 'Gewoon tarief', exact: true }).click();
        await priceView.getByRole('textbox').nth(1).fill('30');
        await priceView.getByTestId('save-button').click();
        await expect(page.getByTestId('toast-box')).toContainText('UiTPAS');
        await expect(priceView).toHaveCount(1);

        uitpasMocker.staticTariffUnavailable = false;
        await priceView.getByTestId('save-button').click();
        await expect(priceView).toHaveCount(0);
        await productView.getByTestId('save-button').click();
        await expect(productView).toHaveCount(0);
        await productList.getByTestId('save-button').click();
        await expect(productList).toHaveCount(0, { timeout: 15_000 });

        const saved = await Webshop.getByID(webshop.id);
        expect(saved!.products[0].prices.map(p => p.price)).toEqual([30_00_00, 6_00_00]);
    });

    test('an administrator registers orders from before the UiTPAS event was linked', async ({ page, browser }) => {
        const { organization, webshop } = await createWebshop({ linked: false, seats: false });
        uitpasMocker.tariffShare = 0.1;
        await orderSocialTariff(browser, webshop);
        await orderSocialTariff(browser, webshop, '0900011354829');

        await loginAsAdmin(page, organization);
        const dashboard = new DashboardPage(page);
        const openRegistrations = async () => {
            await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
            await dashboard.openTab(DashboardTab.Webshops);
            await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
            await page.getByTestId('open-uitpas-registrations-button').click();
        };
        const registration = page.getByTestId('table-row').filter({ hasText: '0900 011 354 819', visible: true });
        const message = page.getByTestId('uitpas-not-registered-message');
        await openRegistrations();
        await expect(registration).toContainText('Niet gekoppeld');
        await expect(message).toHaveCount(0);

        const model = (await Webshop.getByID(webshop.id))!;
        model.products[0].uitpasEvent = UitpasEventResponse.create({ url: 'https://io-test.uitdatabank.be/event/test-event', name: 'Voorstelling' });
        await model.save();
        await openRegistrations();
        await expect(registration).toContainText('Nog niet geregistreerd');
        await expect(message).toContainText('2 kansentarieven');

        // The order has the same button. UiTPAS asks € 2 instead of € 4
        await registration.click();
        const orderView = page.getByTestId('order-view');
        await expect(orderView.getByTestId('order-item-uitpas-status')).toHaveText('Nog niet geregistreerd bij UiTPAS');
        await expect(orderView).toContainText('€ 4');
        await orderView.getByTestId('uitpas-not-registered-message').getByRole('button').click();
        await page.getByTestId('centered-message').getByRole('button', { name: 'Registreren' }).click();
        await expect(page.getByTestId('toast-box')).toContainText('Gelukt');
        await expect(orderView.getByTestId('order-item-uitpas-status')).toHaveText('Geregistreerd bij UiTPAS');
        await expect(orderView).toContainText('€ 2');
        await expect(orderView).not.toContainText('€ 4');
        await page.keyboard.press('Escape');
        await expect(registration).toContainText('Geregistreerd');

        // All other orders at once
        const other = page.getByTestId('table-row').filter({ hasText: '0900 011 354 829', visible: true });
        await expect(other).toContainText('Nog niet geregistreerd');
        await expect(message).toContainText('1 kansentarief');
        await message.getByRole('button').click();
        await page.getByTestId('centered-message').getByRole('button', { name: 'Registreren' }).click();
        await expect(message).toHaveCount(0);
        await expect(other).not.toContainText('Nog niet');
        await expect(other).toContainText('Geregistreerd');
        expect(uitpasMocker.ticketSales).toEqual([
            { uitpasNumber: '0900011354819', regularPrice: '20.00' },
            { uitpasNumber: '0900011354829', regularPrice: '20.00' },
        ]);
    });

    test('an administrator registers a social tariff again after UiTPAS was unavailable', async ({ page, browser }) => {
        const { organization, webshop } = await createWebshop({ linked: true, seats: false });
        uitpasMocker.ticketSalesUnavailable = true;
        uitpasMocker.tariffShare = 0.2;

        await orderSocialTariff(browser, webshop);

        await loginAsAdmin(page, organization);
        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
        await page.getByTestId('open-uitpas-registrations-button').click();

        const registration = page.getByTestId('table-row').filter({ hasText: '0900 011 354 819', visible: true });
        const retry = async () => {
            await registration.click({ button: 'right' });
            await page.getByTestId('context-menu-item-title').filter({ hasText: 'Opnieuw proberen' }).click();
        };
        await expect(registration).toContainText('Registreren mislukt');
        await retry();
        await expect(page.getByTestId('toast-box')).toContainText('Er is een fout opgetreden');
        await expect(registration).toContainText('Registreren mislukt');

        // The order shows the same, and can also try again
        await registration.click();
        const orderView = page.getByTestId('order-view');
        await expect(orderView.getByTestId('order-item-uitpas-status')).toHaveText('Registreren bij UiTPAS mislukt');
        uitpasMocker.ticketSalesUnavailable = false;
        await orderView.getByTestId('uitpas-failed-message').getByRole('button').click();
        await expect(page.getByTestId('toast-box')).toContainText('Gelukt');
        await expect(orderView.getByTestId('order-item-uitpas-status')).toHaveText('Geregistreerd bij UiTPAS');
        await expect(orderView.getByTestId('uitpas-failed-message')).toHaveCount(0);
        await expect(registration).toHaveCount(1);
        await expect(registration).not.toContainText('mislukt');
        expect(uitpasMocker.ticketSales).toEqual([{ uitpasNumber: '0900011354819', regularPrice: '20.00' }]);
    });
});
