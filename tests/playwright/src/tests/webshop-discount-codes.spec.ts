// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { User, Webshop } from '@stamhoofd/models';
import { Order, OrderFactory, Organization, OrganizationFactory, Payment, UserFactory, WebshopDiscountCode } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Customer, Discount, OrderData, PaymentMethod, PaymentStatus, Permissions, Product, ProductPrice, ProductType, RichText, SeatingPlanCategory, STPackageBundle, Token as TokenStruct, Version, WebshopAuthType, WebshopOrderMode, WebshopTicketType } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { readFile } from 'node:fs/promises';
import XLSX from 'xlsx';
import { WebshopOrderFlow } from '../flows/WebshopOrderFlow.js';
import { DashboardPage, DashboardTab, TableHelper, WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

async function createWebshopOrganization(prefix: string): Promise<Organization> {
    const organization = await new OrganizationFactory({
        name: `${prefix}${WorkerData.id}`,
        packages: [STPackageBundle.Webshops],
    }).create();

    await STPackageService.updateOrganizationPackages(organization.id);

    const refreshed = await Organization.getByID(organization.id);
    if (!refreshed) {
        throw new Error('Organization not found after creation');
    }
    return refreshed;
}

async function createAdmin(organization: Organization): Promise<User> {
    const email = `admin-${WorkerData.id}-${Date.now()}@test.be`;
    return await new UserFactory({ email, organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
}

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    const organizationId = user.organizationId;

    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.setItem('token-' + organizationId, tokenString);
    }, { organizationId, tokenString });
}

async function createDiscountCode(webshop: Webshop, data: { code: string; email: string | null }) {
    const model = new WebshopDiscountCode();
    model.organizationId = webshop.organizationId;
    model.webshopId = webshop.id;
    model.code = data.code;
    model.email = data.email;
    model.discounts = [Discount.create({})];
    await model.save();
    return model;
}

/** Open the discount codes table of a webshop: webshop overview → Kortingen → Kortingscodes beheren. */
async function openDiscountCodes(page: Page, organization: Organization, webshopName: string) {
    const dashboard = new DashboardPage(page);
    await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
    await dashboard.openTab(DashboardTab.Webshops);
    await page.getByTestId('webshop-menu-item').filter({ hasText: webshopName }).click();
    await page.locator('.st-list-item').filter({ hasText: 'Kortingen' }).click();
    await expect(page.getByRole('link', { name: 'Meer info' })).toHaveAttribute('href', /\/persoonlijke-kortingscodes/);
    await page.locator('.st-list-item').filter({ hasText: 'Kortingscodes beheren' }).click();
    await page.getByTestId('table').waitFor();
}

test.describe('Webshop discount codes @webshop-discount-codes', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('creates a code, lists codes and saves an email address for a code', async ({ browser }) => {
        const organization = await createWebshopOrganization('DiscountCodes');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Discount codes ${WorkerData.id}`,
        });
        await createDiscountCode(webshop, { code: 'SPONSOR-2026', email: 'sponsor@test.be' });
        await createDiscountCode(webshop, { code: 'FRIENDS', email: null });

        const admin = await createAdmin(organization);
        const context = await browser.newContext();
        const page = await context.newPage();
        await loginAs({ page, user: admin });
        await openDiscountCodes(page, organization, webshop.meta.name);

        const table = new TableHelper(page);
        await table.waitForFirstRow();
        await expect(table.getRow('SPONSOR-2026')).toContainText('sponsor@test.be');
        await expect(table.getRow('FRIENDS')).toContainText('Geen e-mailadres');

        // Create a new code with an email address and one discount
        await table.clickAction('Nieuw');
        const newView = page.getByTestId('save-view').filter({ hasText: 'Kortingscode toevoegen' });
        await newView.getByPlaceholder('Bv. BLACK-FRIDAY').fill('welcome-10');
        await newView.getByTestId('email-input').fill('welcome@test.be');
        await newView.getByRole('button', { name: 'Korting toevoegen' }).click();
        // Filter on the heading: the code view itself also contains a "Korting toevoegen" button until the discount popup has loaded
        const discountView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Korting toevoegen', exact: true }) });
        await discountView.getByTestId('save-button').click();
        await newView.getByTestId('save-button').click();
        await expect(newView).not.toBeVisible();

        await expect(table.getRow('WELCOME-10')).toContainText('welcome@test.be');
        const created = await WebshopDiscountCode.where({ webshopId: webshop.id, code: 'WELCOME-10' });
        expect(created).toHaveLength(1);
        expect(created[0].email).toBe('welcome@test.be');
        expect(created[0].discounts).toHaveLength(1);

        // Open the code and add an email address
        await table.getRow('FRIENDS').click();
        const editView = page.getByTestId('save-view').filter({ hasText: 'Kortingscode bewerken' });
        await expect(editView.getByRole('heading', { name: 'Kortingscode bewerken' }).first()).toBeVisible();
        await editView.getByTestId('email-input').fill('friends@test.be');
        await editView.getByTestId('save-button').click();
        await expect(editView).not.toBeVisible();

        await expect(table.getRow('FRIENDS')).toContainText('friends@test.be');

        const saved = await WebshopDiscountCode.where({ webshopId: webshop.id, code: 'FRIENDS' });
        expect(saved[0].email).toBe('friends@test.be');

        // All three codes now have an email, so all are recipients
        await table.toggleSelectAllRows();
        await table.clickAction('E-mail versturen');
        await expect(page.getByRole('heading', { name: 'Nieuw bericht' }).first()).toBeVisible();
        await expect(page.locator('.st-list-item').filter({ hasText: 'Aan:' })).toContainText('3');

        await context.close();
    });

    test('keeps the new code open with an error when saving fails', async ({ browser }) => {
        const organization = await createWebshopOrganization('DiscountCodesError');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Discount codes error ${WorkerData.id}`,
        });
        await createDiscountCode(webshop, { code: 'FRIENDS', email: null });

        const admin = await createAdmin(organization);
        const context = await browser.newContext();
        const page = await context.newPage();
        await loginAs({ page, user: admin });
        await openDiscountCodes(page, organization, webshop.meta.name);

        const table = new TableHelper(page);
        await table.waitForFirstRow();

        await table.clickAction('Nieuw');
        const newView = page.getByTestId('save-view').filter({ hasText: 'Kortingscode toevoegen' });
        const codeInput = newView.getByPlaceholder('Bv. BLACK-FRIDAY');
        await codeInput.fill('friends');
        await newView.getByTestId('email-input').fill('friends@test.be');
        await newView.getByRole('button', { name: 'Korting toevoegen' }).click();
        const discountView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Korting toevoegen', exact: true }) });
        await discountView.getByTestId('save-button').click();
        await newView.getByTestId('save-button').click();

        // The server rejects the duplicate code: the view stays open with the entered data
        await expect(newView).toContainText('Er bestaat al een kortingscode met de code FRIENDS');
        await expect(codeInput).toHaveValue('FRIENDS');
        await expect(newView.getByTestId('email-input')).toHaveValue('friends@test.be');

        await codeInput.fill('friends-2');
        await newView.getByTestId('save-button').click();
        await expect(newView).not.toBeVisible();

        await expect(table.getRow('FRIENDS-2')).toContainText('friends@test.be');
        const created = await WebshopDiscountCode.where({ webshopId: webshop.id, code: 'FRIENDS-2' });
        expect(created).toHaveLength(1);
        expect(created[0].discounts).toHaveLength(1);

        // Renaming an existing code to a used code also keeps the view open
        await table.getRow('FRIENDS-2').click();
        const editView = page.getByTestId('save-view').filter({ hasText: 'Kortingscode bewerken' });
        const editCodeInput = editView.getByPlaceholder('Bv. BLACK-FRIDAY');
        await editCodeInput.fill('friends');
        await editView.getByTestId('save-button').click();
        await expect(editView).toContainText('Er bestaat al een kortingscode met de code FRIENDS');
        await expect(editCodeInput).toHaveValue('FRIENDS');

        const unchanged = await WebshopDiscountCode.getByID(created[0].id);
        expect(unchanged?.code).toBe('FRIENDS-2');

        await context.close();
    });

    test('imports codes from a CSV file and updates existing codes by email', async ({ browser }) => {
        const organization = await createWebshopOrganization('DiscountCodesImport');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Discount codes import ${WorkerData.id}`,
        });
        const existing = await createDiscountCode(webshop, { code: 'SPONSOR-2026', email: 'sponsor@test.be' });
        const friends = await createDiscountCode(webshop, { code: 'FRIENDS', email: null });

        const admin = await createAdmin(organization);
        const context = await browser.newContext();
        const page = await context.newPage();
        await loginAs({ page, user: admin });
        await openDiscountCodes(page, organization, webshop.meta.name);

        const table = new TableHelper(page);
        await table.waitForFirstRow();
        await table.clickAction('Importeren');

        const importView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Kortingscodes importeren' }) });
        await importView.locator('input[type="file"]').setInputFiles({
            name: 'codes.csv',
            mimeType: 'text/csv',
            buffer: Buffer.from('E-mailadres,Code,Omschrijving,Maximum\nsponsor@test.be,,Hoofdsponsor,5\nnew@test.be,NEW-CODE,Nieuwe sponsor,\n,friends,Vrienden,\n', 'utf-8'),
        });

        // The columns are matched on their header
        await expect(importView.getByRole('combobox').first()).toHaveValue('0');
        await importView.getByTestId('save-button').first().click();
        await expect(importView).not.toBeVisible();

        await expect(table.getRow('NEW-CODE')).toContainText('new@test.be');
        await expect(table.getRow('SPONSOR-2026')).toContainText('Hoofdsponsor');
        await expect(table.getRow('FRIENDS')).toContainText('Vrienden');

        const updated = await WebshopDiscountCode.getByID(existing.id);
        expect(updated?.code).toBe('SPONSOR-2026');
        expect(updated?.description).toBe('Hoofdsponsor');
        expect(updated?.maximumUsage).toBe(5);

        const created = await WebshopDiscountCode.where({ webshopId: webshop.id, code: 'NEW-CODE' });
        expect(created[0].email).toBe('new@test.be');
        expect(created[0].maximumUsage).toBeNull();

        // A row with an existing code updates that code instead of creating a duplicate
        const updatedFriends = await WebshopDiscountCode.where({ webshopId: webshop.id, code: 'FRIENDS' });
        expect(updatedFriends).toHaveLength(1);
        expect(updatedFriends[0].id).toBe(friends.id);
        expect(updatedFriends[0].description).toBe('Vrienden');

        // Export all codes with the same columns the import reads
        await table.toggleSelectAllRows();
        await table.clickAction('Exporteer naar Excel');
        const exportView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Exporteren naar Excel' }) });
        await exportView.getByTestId('save-button').click();

        // The file is prepared on the server and offered in a toast
        const downloadPromise = page.waitForEvent('download');
        await page.locator('.toast-view').filter({ hasText: 'Downloaden' }).click();
        const download = await downloadPromise;
        expect(await download.failure()).toBeNull();
        const exportPath = test.info().outputPath('discount-codes.xlsx');
        await download.saveAs(exportPath);

        const workbook = XLSX.read(await readFile(exportPath));
        const rows = XLSX.utils.sheet_to_json<(string | number | undefined)[]>(workbook.Sheets['Kortingscodes'], { header: 1 });
        const headerIndex = rows.findIndex(row => row.includes('Code'));
        const headers = rows[headerIndex];
        expect(headers).toEqual(['Code', 'E-mailadres', 'Beschrijving', 'Maximum aantal keer gebruikt']);
        const data = rows.slice(headerIndex + 1).filter(row => row.length > 0);
        expect(data).toHaveLength(3);
        const sponsorRow = data.find(row => row[0] === 'SPONSOR-2026')!;
        expect(sponsorRow).toEqual(['SPONSOR-2026', 'sponsor@test.be', 'Hoofdsponsor', 5]);
        const friendsRow = data.find(row => row[0] === 'FRIENDS')!;
        expect(friendsRow.slice(0, 3)).toEqual(['FRIENDS', '', 'Vrienden']);

        await context.close();
    });

    test('a code that is reserved for a customer shows and orders a hidden ticket', async ({ page, browser }) => {
        const organization = await createWebshopOrganization('UnlockProducts');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Unlock products ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            orderMode: WebshopOrderMode.Bulk,
            paymentMethods: [PaymentMethod.PointOfSale],
            buildProducts: () => [
                Product.create({ name: 'Openbaar', type: ProductType.Ticket, prices: [ProductPrice.create({ price: 5_0000 })] }),
                Product.create({ name: 'Eerste jaar', type: ProductType.Ticket, prices: [ProductPrice.create({ price: 5_0000 })], hidden: true }),
            ],
        });
        webshop.meta.authType = WebshopAuthType.Required;
        await webshop.save();
        const createCustomer = async (name: string) => await new UserFactory({ organization, email: `${name}-${WorkerData.id}-${Date.now()}@test.be` }).create();
        const student = await createCustomer('noor');
        const code = await createDiscountCode(webshop, { code: 'STUDENT', email: student.email });
        code.discounts = [];
        code.unlockedProductIds = [webshop.products[1].id];
        code.maximumUsage = 1;
        await code.save();

        // Someone else only sees the public ticket, also with the link of the code
        const url = WorkerData.urls.webshopUri(webshop.uri);
        const otherContext = await browser.newContext();
        const otherPage = await otherContext.newPage();
        await loginAs({ page: otherPage, user: await createCustomer('sam') });
        await otherPage.goto(url + '/code/STUDENT');
        await expect(otherPage.locator('.toast-view').filter({ hasText: $t('%Xe') + ' STUDENT' })).toBeVisible();
        // The only ticket is preselected
        await expect(otherPage.getByTestId('bulk-amount')).toHaveValue('1');
        await otherContext.close();

        // The student sees both, and nothing is preselected while the code is still loading
        await loginAs({ page, user: student });
        await page.route('**/customer', async (route) => {
            await new Promise(resolve => setTimeout(resolve, 500));
            await route.continue();
        }, { times: 1 });
        await page.goto(url);
        const row = (name: string) => page.getByTestId('bulk-product-row').filter({ hasText: name });
        const amount = (name: string) => row(name).getByTestId('bulk-amount');
        await expect(row('Eerste jaar')).toBeVisible();
        await expect(amount('Openbaar')).toHaveValue('');
        await amount('Eerste jaar').fill('1');
        await amount('Eerste jaar').blur();

        // The code is used by another order during the checkout: the customer goes back, without the hidden ticket
        const flow = new WebshopOrderFlow(page, { orderMode: WebshopOrderMode.Bulk });
        const openPayment = async () => {
            await flow.startBulkOrder();
            const payment = page.getByTestId('payment-step');
            const customer = page.getByTestId('customer-step');
            await expect(payment.or(customer).first()).toBeVisible({ timeout: 15000 });
            if (await customer.isVisible()) {
                // The email address is the one of the account
                await customer.locator('input[name="fname"]').fill('Noor');
                await customer.locator('input[name="lname"]').fill('Peeters');
                await customer.getByTestId('save-button').click();
            }
            await expect(payment).toBeVisible({ timeout: 15000 });
        };
        await openPayment();
        code.usageCount = 1;
        await code.save();
        await flow.confirmPayment();
        await expect(row('Openbaar')).toBeVisible({ timeout: 15000 });
        await expect(row('Eerste jaar')).toHaveCount(0);

        code.usageCount = 0;
        await code.save();
        await page.goto(url);
        await amount('Eerste jaar').fill('1');
        await amount('Eerste jaar').blur();
        await openPayment();
        await flow.confirmPayment();
        await flow.expectOrderConfirmed();
        const [order] = await Order.select().where('webshopId', webshop.id).fetch();
        expect(order.data.cart.items.map(i => i.product.name)).toEqual(['Eerste jaar']);
        expect(order.data.discountCodes.map(c => c.code)).toEqual(['STUDENT']);
        await code.refresh();
        expect(code.usageCount).toBe(1);

        // The code is used up
        await page.goto(url);
        await expect(row('Openbaar')).toBeVisible();
        await expect(row('Eerste jaar')).toHaveCount(0);
    });

    test('a chosen hidden ticket is never replaced by another one when its code is used up', async ({ page }) => {
        const organization = await createWebshopOrganization('UnlockSingle');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Unlock single ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            orderMode: WebshopOrderMode.Single,
            paymentMethods: [PaymentMethod.PointOfSale],
            buildProducts: () => [
                Product.create({ name: 'Openbaar', type: ProductType.Ticket, prices: [ProductPrice.create({ price: 5_0000 })] }),
                Product.create({ name: 'Eerste jaar', type: ProductType.Ticket, prices: [ProductPrice.create({ price: 5_0000 })], hidden: true }),
            ],
        });
        webshop.meta.authType = WebshopAuthType.Required;
        await webshop.save();
        const student = await new UserFactory({ organization, email: `noor-${WorkerData.id}-${Date.now()}@test.be` }).create();
        const code = await createDiscountCode(webshop, { code: 'STUDENT', email: student.email });
        code.discounts = [];
        code.unlockedProductIds = [webshop.products[1].id];
        await code.save();
        const setUsedUp = async (usedUp: boolean) => {
            code.maximumUsage = usedUp ? 0 : 1;
            await code.save();
        };
        const readCart = () => page.evaluate(id => (JSON.parse(localStorage.getItem(id + '-checkout')!).data.cart.items as { product: { name: string } }[]).map(i => i.product.name), webshop.id);

        await loginAs({ page, user: student });
        const url = WorkerData.urls.webshopUri(webshop.uri);
        const flow = new WebshopOrderFlow(page, { orderMode: WebshopOrderMode.Single });
        const payment = page.getByTestId('payment-step');
        const customer = page.getByTestId('customer-step');
        const toast = page.locator('.toast-view');
        const choose = async () => {
            await page.goto(url);
            await page.getByTestId('single-product-row').filter({ hasText: 'Eerste jaar' }).click();
        };
        const fillInCustomer = async () => {
            await customer.locator('input[name="fname"]').fill('Noor');
            await customer.locator('input[name="lname"]').fill('Peeters');
            await customer.getByTestId('save-button').click();
        };
        const openPayment = async () => {
            await choose();
            await page.getByTestId('single-order-button').click();
            await expect(payment.or(customer).first()).toBeVisible({ timeout: 15000 });
            if (await customer.isVisible()) {
                await fillInCustomer();
            }
            await expect(payment).toBeVisible({ timeout: 15000 });
        };

        // Used up after the page was loaded: no step opens for the public ticket
        await choose();
        await setUsedUp(true);
        await page.getByTestId('single-order-button').click();
        await expect(toast.first()).toBeVisible({ timeout: 15000 });
        await expect(customer.or(payment)).toHaveCount(0);

        // Used up before the page loads again: the page tells that the choice is gone
        const unavailable = toast.filter({ hasText: 'Wat je gekozen had, kan je niet meer bestellen.' });
        await setUsedUp(false);
        await choose();
        await page.getByTestId('single-order-button').click();
        await expect(customer).toBeVisible({ timeout: 15000 });
        await setUsedUp(true);
        await page.goto(url);
        await expect(unavailable).toBeVisible({ timeout: 15000 });

        // Used up on an earlier step: the payment step doesn't open for the public ticket
        await setUsedUp(false);
        await choose();
        await page.getByTestId('single-order-button').click();
        await expect(customer).toBeVisible({ timeout: 15000 });
        await setUsedUp(true);
        await fillInCustomer();
        await expect(toast.first()).toBeVisible({ timeout: 15000 });
        await expect(payment).toHaveCount(0);
        await setUsedUp(false);

        await openPayment();
        expect(await readCart()).toEqual(['Eerste jaar']);

        // Used up on the payment step: the order is refused, instead of ordering the public ticket
        await setUsedUp(true);
        await flow.confirmPayment();
        await expect(unavailable).toBeVisible({ timeout: 15000 });
        await expect(toast).toHaveCount(1);
        await expect(payment).toHaveCount(0);
        expect(await Order.select().where('webshopId', webshop.id).count()).toBe(0);

        // Used up while the payment step loads again, e.g. after going back from the page of the bank
        await setUsedUp(false);
        await openPayment();
        await expect(page).toHaveURL(/\/checkout\/payment$/);
        await setUsedUp(true);
        await page.reload();
        await expect(unavailable).toBeVisible({ timeout: 15000 });
        await expect(payment).toHaveCount(0);

        // Used up by the order of a payment that has no result yet, when trying again
        await setUsedUp(false);
        await openPayment();
        const order = await new OrderFactory({ webshop: webshop as any, data: OrderData.create({ customer: Customer.create({ firstName: 'Noor', lastName: 'Peeters', email: student.email }) }) }).create();
        const pendingPayment = new Payment();
        pendingPayment.organizationId = organization.id;
        // The only method with a button to try again
        pendingPayment.method = PaymentMethod.Payconiq;
        pendingPayment.status = PaymentStatus.Created;
        pendingPayment.price = 5_0000;
        await pendingPayment.save();
        order.paymentId = pendingPayment.id;
        await order.save();
        await setUsedUp(true);
        await page.goto(url + '/payment?id=' + pendingPayment.id);
        await page.locator('.st-toolbar').last().getByRole('button').click();
        await expect(unavailable).toHaveCount(0);
        await page.locator('.centered-message button').first().click();
        await expect(unavailable).toBeVisible({ timeout: 15000 });
    });

    test('a chosen hidden ticket is dropped with a message when the customer removes its code', async ({ page }) => {
        const organization = await createWebshopOrganization('UnlockRemove');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Unlock remove ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            orderMode: WebshopOrderMode.Single,
            paymentMethods: [PaymentMethod.PointOfSale],
            buildProducts: () => [
                Product.create({ name: 'Openbaar', description: RichText.create({ text: 'Voor iedereen' }), type: ProductType.Ticket, prices: [ProductPrice.create({ price: 5_0000 })] }),
                Product.create({ name: 'Eerste jaar', type: ProductType.Ticket, prices: [ProductPrice.create({ price: 5_0000 })], hidden: true }),
            ],
        });
        // With both descriptions, the public ticket gets an order button instead of a form on the page
        webshop.meta.description = TranslatedRichText.create(RichText.create({ text: 'Kom langs', html: '<p>Kom langs</p>' }));
        await webshop.save();
        const code = await createDiscountCode(webshop, { code: 'GOLD', email: null });
        code.unlockedProductIds = [webshop.products[1].id];
        await code.save();

        await page.goto(WorkerData.urls.webshopUri(webshop.uri) + '/code/GOLD');
        await page.getByTestId('single-product-row').filter({ hasText: 'Eerste jaar' }).click();
        await page.getByTestId('single-order-button').click();
        await new WebshopOrderFlow(page, { orderMode: WebshopOrderMode.Single }).fillCustomer();
        const payment = page.getByTestId('payment-step');
        await expect(payment).toBeVisible({ timeout: 15000 });

        await page.locator('.discount-box button').filter({ visible: true }).click();
        await page.goBack();
        await page.goBack();
        await expect(page.locator('.toast-view').filter({ hasText: 'Wat je gekozen had, kan je niet meer bestellen.' })).toHaveCount(1);
        expect(await page.evaluate(id => (JSON.parse(localStorage.getItem(id + '-checkout')!).data.cart.items as unknown[]).length, webshop.id)).toBe(0);
    });

    test('imports which hidden tickets and reserved seats a code unlocks', async ({ page }) => {
        const organization = await createWebshopOrganization('ImportUnlocks');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Import unlocks ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            withSeatingPlan: true,
            buildProducts: () => [
                Product.create({ name: 'Openbaar', type: ProductType.Ticket }),
                Product.create({ name: 'Rondleiding eerste jaar', type: ProductType.Ticket, hidden: true }),
                Product.create({ name: 'Stagebeurs derde jaar', type: ProductType.Ticket, hidden: true }),
            ],
        });
        const plan = webshop.meta.seatingPlans[0];
        plan.categories = [SeatingPlanCategory.create({ id: '1', name: 'Gewone plaatsen' }), SeatingPlanCategory.create({ id: '2', name: 'Rolstoelgebruikers', adminOnly: true })];
        await webshop.save();
        await loginAs({ page, user: await createAdmin(organization) });
        await openDiscountCodes(page, organization, webshop.meta.name);
        await new TableHelper(page).clickAction('Importeren');
        const importView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Kortingscodes importeren' }) });
        const upload = async (rows: string[]) => {
            await importView.locator('input[type="file"]').setInputFiles({ name: 'codes.csv', mimeType: 'text/csv', buffer: Buffer.from(['Code,Verborgen tickets,Voorbehouden zetels', ...rows].join('\n') + '\n', 'utf-8') });
            await importView.getByTestId('save-button').first().click();
        };
        await upload(['A,Rondleiding zesde jaar,Gewone plaatsen']);
        await expect(importView).toContainText('Er bestaat geen ticket met de naam Rondleiding zesde jaar');
        await expect(importView).toContainText('Er bestaat geen voorbehouden zetelcategorie met de naam Gewone plaatsen');
        expect(await WebshopDiscountCode.where({ webshopId: webshop.id })).toHaveLength(0);

        await upload(['A,"Rondleiding eerste jaar; stagebeurs derde jaar",', 'B,,Rolstoelgebruikers']);
        await expect(importView).not.toBeVisible();
        const codes = await WebshopDiscountCode.where({ webshopId: webshop.id });
        const imported = codes.map(c => [c.code, c.unlockedProductIds, c.unlockedSeatCategories?.map(r => r.categoryId)] as const).sort((a, b) => a[0].localeCompare(b[0]));
        expect(imported).toEqual([['A', [webshop.products[1].id, webshop.products[2].id], []], ['B', [], ['2']]]);
    });

    test('a code makes reserved seats available', async ({ page, browser }) => {
        const organization = await createWebshopOrganization('UnlockSeats');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Unlock seats ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            orderMode: WebshopOrderMode.Cart,
            withSeatingPlan: true,
        });
        const plan = webshop.meta.seatingPlans[0];
        plan.categories = [SeatingPlanCategory.create({ id: '1', name: 'Gewone plaatsen' }), SeatingPlanCategory.create({ id: '2', name: 'Rolstoelgebruikers', adminOnly: true })];
        for (const [index, seat] of plan.sections[0].rows.flatMap(r => r.seats).entries()) {
            seat.category = index < 3 ? '2' : '1';
        }
        await webshop.save();

        // An administrator creates the code
        const adminContext = await browser.newContext();
        const adminPage = await adminContext.newPage();
        await loginAs({ page: adminPage, user: await createAdmin(organization) });
        await openDiscountCodes(adminPage, organization, webshop.meta.name);
        await new TableHelper(adminPage).clickAction('Nieuw');
        const editor = adminPage.getByTestId('save-view').filter({ hasText: 'Kortingscode toevoegen' });
        await editor.getByPlaceholder('Bv. BLACK-FRIDAY').fill('ROLSTOEL');
        await adminPage.getByTestId('edit-unlocked-seats-button').click();
        await adminPage.getByTestId('choose-item').filter({ hasText: 'Rolstoelgebruikers' }).locator('label').last().click();
        await adminPage.getByTestId('save-button').last().click();
        await expect(adminPage.getByTestId('choose-item')).toHaveCount(0);
        await editor.getByTestId('save-button').click();
        await expect.poll(async () => (await WebshopDiscountCode.where({ webshopId: webshop.id })).map(c => c.unlockedSeatCategories?.map(r => [r.seatingPlanId, r.categoryId]))).toEqual([[[plan.id, '2']]]);
        await adminContext.close();

        const url = WorkerData.urls.webshopUri(webshop.uri);
        const openSeats = async () => {
            await page.getByText('Product 1').first().click();
            await page.getByTestId('cart-item-view').getByTestId('save-button').click();
            await expect(page.getByTestId('choose-seats-view')).toBeVisible();
            await expect(page.getByTestId('seat-button').first()).toBeVisible();
        };
        await page.goto(url);
        await openSeats();
        await expect(page.locator('.seat.occupied')).toHaveCount(3);

        // The link keeps the products on the screen: the cart is still empty
        await page.goto(url + '/code/ROLSTOEL');
        await expect(page.locator('.toast-view').filter({ hasText: $t('%Xd') })).toBeVisible();
        await openSeats();
        await expect(page.locator('.seat.occupied')).toHaveCount(0);
        await page.getByTestId('seat-button').first().click();
        await expect(page.locator('.seat.selected')).toHaveCount(1);
        await page.getByTestId('confirm-seats-button').click();
        await expect(page.getByTestId('cart-added-toast').first()).toBeVisible();
    });
});
