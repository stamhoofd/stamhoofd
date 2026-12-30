// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { User } from '@stamhoofd/models';
import { Order, OrderFactory, Organization, OrganizationFactory, Payment, UserFactory, Webshop } from '@stamhoofd/models';
import { Cart, CartItem, Customer, OrderData, OrderStatus, PaymentMethod, PaymentStatus, Permissions, Product, ProductPrice, ProductType, STPackageBundle, Token as TokenStruct, Version, WebshopAuthType, WebshopOrderMode, WebshopTicketType } from '@stamhoofd/structures';
import { OrderLimit, OrderLimitSelection } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TestUtils } from '@stamhoofd/test-utils';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { chooseViewAction } from '../helpers/page/chooseViewAction.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

async function loginAs(page: Page, user: User) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.setItem('token-' + organizationId, tokenString);
    }, { organizationId: user.organizationId, tokenString });
}

async function createWebshop() {
    const created = await new OrganizationFactory({ name: `Limits${WorkerData.id}-${Date.now()}`, packages: [STPackageBundle.Webshops] }).create();
    await STPackageService.updateOrganizationPackages(created.id);
    const organization = (await Organization.getByID(created.id))!;
    const { webshop } = await TestWebshops.create({
        organization,
        name: `Limits ${WorkerData.id}`,
        ticketType: WebshopTicketType.Tickets,
        orderMode: WebshopOrderMode.Bulk,
        paymentMethods: [PaymentMethod.PointOfSale],
        buildProducts: () => ['Debat', 'Concert', 'Rondleiding'].map(name => Product.create({ name, type: ProductType.Ticket, prices: [ProductPrice.create({ price: 5_0000 })] })),
    });
    webshop.meta.authType = WebshopAuthType.Required;
    await webshop.save();
    return { organization, webshop };
}

async function createOrder(webshop: Webshop, user: User, product: Product) {
    const customer = Customer.create({ firstName: 'Noor', lastName: 'Peeters', email: user.email });
    const cart = Cart.create({ items: [CartItem.create({ product, productPrice: product.prices[0], amount: 1 })] });
    const order = await new OrderFactory({ webshop: webshop as any, data: OrderData.create({ customer, cart }) }).create();
    order.userId = user.id;
    await order.save();
    return order;
}

test.describe('Webshop order limits @webshop-order-limits', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('an administrator adds and changes maximums', async ({ page }) => {
        const { organization, webshop } = await createWebshop();
        const [debate, concert] = webshop.products;
        const admin = await new UserFactory({ email: `admin-${WorkerData.id}-${Date.now()}@test.be`, organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        await loginAs(page, admin);

        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name }).click();
        const products = page.locator('.st-list-item').filter({ hasText: /Tickets|Aanbod/ }).first();
        const limits = page.getByTestId('order-limit');
        const save = page.getByTestId('save-button').last();
        const readLimits = async () => (await Webshop.getByID(webshop.id))!.meta.orderLimits.map(l => [l.maximum, l.selection?.productIds ?? null]);

        // A new maximum for certain tickets needs at least one ticket
        await products.click();
        await chooseViewAction(page, 'Maximum over tickets heen');
        await page.getByTestId('order-limit-selection').click();
        await save.click();
        await expect(page.getByText('Duid minstens één ticket aan')).toBeVisible();
        for (const { name } of [debate, concert]) {
            await page.getByTestId('order-limit-product').filter({ hasText: name }).locator('label').last().click();
        }
        await save.click();
        await expect(limits).toHaveCount(1);
        await expect(limits).toContainText('Maximaal 1');
        await save.click();
        await expect.poll(readLimits).toEqual([[1, [debate.id, concert.id]]]);

        // Change the saved maximum
        await products.click();
        await limits.click();
        await page.getByTestId('order-limit-maximum').locator('input').or(page.locator('input[data-testid=order-limit-maximum]')).first().fill('3');
        await page.getByTestId('order-limit-all').click();
        await save.click();
        await expect(limits).toContainText('Maximaal 3');
        await save.click();
        await expect.poll(readLimits).toEqual([[3, null]]);
    });

    test('earlier orders of a customer count, until their payment fails', async ({ page }) => {
        const { organization, webshop } = await createWebshop();
        const [debate, concert] = webshop.products;
        webshop.meta.orderLimits = [OrderLimit.create({ maximum: 1, selection: OrderLimitSelection.create({ productIds: [debate.id, concert.id] }) })];
        await webshop.save();
        const customer = await new UserFactory({ organization, email: `noor-${WorkerData.id}-${Date.now()}@test.be` }).create();

        await loginAs(page, customer);
        const url = WorkerData.urls.webshopUri(webshop.uri);
        const row = (name: string) => page.getByTestId('bulk-product-row').filter({ has: page.getByText(name, { exact: true }) });
        const amount = (name: string) => row(name).getByTestId('bulk-amount');
        const readCart = () => page.evaluate(id => (JSON.parse(localStorage.getItem(id + '-checkout')!).data.cart.items as unknown[]).length, webshop.id);

        // Both tickets count towards the same maximum
        // The amount that is typed while the earlier orders are loading is kept
        let respond!: () => void;
        const typed = new Promise<void>(resolve => (respond = resolve));
        await page.route('**/customer', async (route) => {
            await typed;
            await route.continue();
        }, { times: 1 });
        const loaded = page.waitForResponse('**/customer');
        await page.goto(url);
        await amount('Debat').click();
        await page.keyboard.type('1');
        respond();
        await loaded;
        await expect(amount('Debat')).toHaveValue('1');
        await amount('Debat').blur();
        await expect(row('Concert')).toContainText('Maximum bereikt');
        await expect(row('Rondleiding')).not.toContainText('Maximum bereikt');

        // While the payment has no result, the cart is not checked against the order that is being paid
        const order = await createOrder(webshop, customer, debate);
        const payment = new Payment();
        payment.organizationId = organization.id;
        // The only method with a button to try again
        payment.method = PaymentMethod.Payconiq;
        payment.status = PaymentStatus.Created;
        payment.price = 10_0000;
        await payment.save();
        order.paymentId = payment.id;
        await order.save();
        const customerRequests: string[] = [];
        page.on('request', (request) => {
            if (request.url().endsWith('/customer')) {
                customerRequests.push(request.url());
            }
        });
        const polled = page.waitForResponse(response => response.url().includes('/payments/' + payment.id));
        await page.goto(url + '/payment?id=' + payment.id);
        await polled;
        expect(customerRequests).toHaveLength(0);
        expect(await readCart()).toBe(1);

        // Trying again does check it
        await page.locator('.st-toolbar').last().getByRole('button').click();
        await page.locator('.centered-message button').first().click();
        await expect.poll(() => customerRequests.length).toBeGreaterThan(0);
        await expect(row('Concert')).toContainText('Maximum bereikt');
        await expect(row('Debat')).toContainText('Maximum bereikt');

        // The order is canceled: ordering works again, without loading the page again
        await page.getByTestId('bulk-order-button').click();
        await expect(page.locator('.toast-view').filter({ hasText: 'Je bestelde er eerder al 1' })).toBeVisible();
        order.status = OrderStatus.Deleted;
        await order.save();
        // A second click opens it only once
        await page.getByTestId('bulk-order-button').dblclick();
        const step = page.getByTestId('customer-step').or(page.getByTestId('payment-step'));
        await expect(step.first()).toBeVisible();
        await page.goBack();
        await expect(step).toHaveCount(0);

        // The payment failed: the cart is still there
        payment.status = PaymentStatus.Failed;
        await payment.save();
        await page.goto(url + '/payment?id=' + payment.id);
        await page.locator('.centered-message button').last().click();
        expect(await readCart()).toBe(1);
        await page.goto(url);
        await expect(amount('Debat')).toHaveValue('1');
        await amount('Debat').fill('0');
        await amount('Debat').blur();
        await expect(row('Debat')).not.toContainText('Maximum bereikt');
        await expect(row('Concert')).not.toContainText('Maximum bereikt');

        // An order that is placed keeps counting on the next visit
        expect(await Order.select().where('webshopId', webshop.id).count()).toBe(1);
        await createOrder(webshop, customer, concert);
        await page.evaluate(id => localStorage.removeItem(id + '-checkout'), webshop.id);
        await page.goto(url);
        await expect(row('Debat')).toContainText('Maximum bereikt');
        await expect(row('Concert')).toContainText('Maximum bereikt');
        await expect(row('Rondleiding')).not.toContainText('Maximum bereikt');
    });

    test('an administrator chooses which tickets cannot be combined', async ({ page, browser }) => {
        const { organization, webshop } = await createWebshop();
        const concert = webshop.products[1];
        const admin = await new UserFactory({ email: `admin-${WorkerData.id}-${Date.now()}@test.be`, organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const adminContext = await browser.newContext();
        const adminPage = await adminContext.newPage();
        await loginAs(adminPage, admin);

        const dashboard = new DashboardPage(adminPage);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await adminPage.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name }).click();
        const save = adminPage.getByTestId('save-button').last();
        const items = adminPage.locator('.st-list-item');
        const openProduct = async (name: string) => {
            await items.filter({ hasText: /Tickets|Aanbod/ }).first().click();
            await items.filter({ hasText: name }).first().click();
        };
        const choose = async (name: string) => {
            await adminPage.getByTestId('choose-item').filter({ hasText: name }).locator('label').last().click();
            await save.click();
            await expect(adminPage.getByTestId('choose-item')).toHaveCount(0);
        };
        const saveProduct = async () => {
            const title = adminPage.getByTestId('add-incompatible-products-button').or(adminPage.getByTestId('edit-incompatible-products-button'));
            await save.click();
            await expect(title).toHaveCount(0);
            await save.click();
        };
        const readIncompatible = async () => {
            const saved = (await Webshop.getByID(webshop.id))!;
            return saved.products.map(p => p.incompatibleProductIds);
        };

        await openProduct('Debat');
        await adminPage.getByTestId('add-incompatible-products-button').click();
        await choose('Concert');
        await saveProduct();
        await expect.poll(readIncompatible).toEqual([[concert.id], [], []]);

        // The customer sees why the other ticket can't be ordered
        const saved = (await Webshop.getByID(webshop.id))!;
        saved.meta.authType = WebshopAuthType.Disabled;
        saved.meta.orderMode = WebshopOrderMode.Cart;
        await saved.save();
        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await page.getByText('Debat').first().click();
        await page.getByTestId('cart-item-view').getByTestId('save-button').click();
        await expect(page.getByTestId('cart-added-toast').first()).toBeVisible();
        await expect(page.getByText('Niet te combineren met Debat')).toBeVisible();
        await page.getByText('Concert').first().click();
        await expect(page.getByTestId('cart-item-view')).toContainText('Je kan Concert niet combineren met Debat in dezelfde bestelling');

        // The other ticket shows the setting too, and can remove it
        await openProduct('Concert');
        await adminPage.getByTestId('edit-incompatible-products-button').click();
        await choose('Debat');
        await saveProduct();
        await expect.poll(readIncompatible).toEqual([[], [], []]);
        await adminContext.close();
    });
});
