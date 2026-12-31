// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { Order, Organization, OrganizationFactory, UserFactory, Webshop } from '@stamhoofd/models';
import { Option, OptionMenu, PaymentMethod, Permissions, Product, ProductPrice, ProductType, STPackageBundle, SeatingPlanCategory, Token as TokenStruct, TranslatedString, Version, WebshopTicketType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WebshopOrderFlow } from '../flows/WebshopOrderFlow.js';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

/**
 * Creates a webshop with a ticket for a price the customer chooses, an option of € 3 and seats of € 5 extra.
 */
async function createWebshop() {
    const key = `${WorkerData.id}-${Date.now()}`;
    const created = await new OrganizationFactory({ name: `ExtraCosts${key}`, packages: [STPackageBundle.Webshops] }).create();
    await STPackageService.updateOrganizationPackages(created.id);
    const organization = (await Organization.getByID(created.id))!;
    const { webshop } = await TestWebshops.create({
        organization,
        name: `Theater ${key}`,
        ticketType: WebshopTicketType.Tickets,
        cartEnabled: true,
        withSeatingPlan: true,
        paymentMethods: [PaymentMethod.PointOfSale],
        buildProducts: ({ seatingPlanId }) => ['Vrijdag', 'Zaterdag'].map(name => Product.create({
            name: TranslatedString.create(name),
            type: ProductType.Ticket,
            seatingPlanId,
            prices: [ProductPrice.create({ price: 15_00_00, allowCustomPrice: true })],
            optionMenus: [OptionMenu.create({
                name: TranslatedString.create('Drankje'),
                options: [Option.create({ name: TranslatedString.create('Water'), price: 0 }), Option.create({ name: TranslatedString.create('Cocktail'), price: 3_00_00 })],
            })],
        })),
    });

    const seatingPlan = TestWebshops.seatingPlanOf(webshop);
    seatingPlan.categories = [SeatingPlanCategory.create({ id: 'vip', name: TranslatedString.create('VIP'), price: 5_00_00 })];
    for (const seat of seatingPlan.sections[0].rows.flatMap(row => row.seats)) {
        seat.category = 'vip';
    }
    await webshop.save();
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
 * Orders one ticket for € 20 with the option and a seat that both have an extra cost
 */
async function orderTicket(page: Page, webshop: Webshop, productName: string, { extraCosts }: { extraCosts: boolean }) {
    const flow = new WebshopOrderFlow(page, { cartEnabled: true });
    await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
    await page.getByTestId('product-box').filter({ hasText: productName }).click();

    const cartItemView = page.getByTestId('cart-item-view');
    await cartItemView.getByTestId('custom-price-input').locator('input').fill('20');
    const option = cartItemView.locator('label').filter({ hasText: 'Cocktail' });
    await option.click();
    await expect(option.getByText(/\+\s€\s3/)).toHaveCount(extraCosts ? 1 : 0);
    await cartItemView.getByTestId('save-button').click();

    const seatsView = page.getByTestId('choose-seats-view');
    await seatsView.getByTestId('seat-button').first().click();
    await expect(seatsView).toContainText('1 / 1');
    await expect(seatsView.getByTestId('seat-category-legend').getByText(/\+\s€\s5/)).toHaveCount(extraCosts ? 1 : 0);
    await expect(seatsView.getByTestId('confirm-seats-button')).toContainText(extraCosts ? /€\s28/ : /€\s20/);
    await seatsView.getByTestId('confirm-seats-button').click();
    await expect(page.getByTestId('cart-added-toast').first()).toBeVisible();

    await flow.goToCheckout();
    await flow.fillCustomer();
    await flow.confirmPayment();
    await flow.expectOrderConfirmed();

    const orders = await Order.where({ webshopId: webshop.id });
    return orders.find(order => order.data.cart.items[0].product.name.toString() === productName)!.data.totalPrice;
}

test.describe('Extra costs of a price the customer chooses @custom-price-extra-costs', () => {
    test.describe.configure({ timeout: 120_000 });

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('an admin can drop the extra costs, so the customer pays the chosen price', async ({ page, browser }) => {
        const { organization, webshop } = await createWebshop();
        await loginAsAdmin(page, organization);

        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
        await page.getByRole('heading', { name: 'Aanbod tickets en vouchers', exact: true }).click();

        // Only change the ticket for Friday
        const productList = page.getByTestId('save-view').filter({ has: page.getByTestId('add-product-button') });
        await productList.getByRole('heading', { name: 'Vrijdag', exact: true }).click();
        const productView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Vrijdag bewerken' }) });
        await productView.getByTestId('custom-price-menu-button').click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Extra kosten laten wegvallen' }).click();
        await expect(productView).toContainText('De meerprijs van opties en zetels valt weg');
        // The menu is inside the row of the checkbox, but does not switch it off
        await expect(productView.getByTestId('custom-price-menu-button')).toBeVisible();
        await productView.getByTestId('save-button').click();
        await expect(productView).toHaveCount(0);
        await productList.getByTestId('save-button').click();
        await expect(productList).toHaveCount(0, { timeout: 15_000 });

        const saved = (await Webshop.getByID(webshop.id))!;
        expect(Object.fromEntries(saved.products.map(p => [p.name, p.prices[0].customPriceIncludesExtraCosts]))).toEqual({
            Vrijdag: true,
            Zaterdag: false,
        });

        // A customer is not logged in
        const customerContext = await browser.newContext();
        const customerPage = await customerContext.newPage();
        expect(await orderTicket(customerPage, webshop, 'Vrijdag', { extraCosts: false })).toBe(20_00_00);
        expect(await orderTicket(customerPage, webshop, 'Zaterdag', { extraCosts: true })).toBe(28_00_00);
        await customerContext.close();
    });
});
