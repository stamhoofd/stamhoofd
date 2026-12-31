// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Webshop } from '@stamhoofd/models';
import { Organization, OrderFactory, OrganizationFactory, TicketFactory } from '@stamhoofd/models';
import { Cart, CartItem, Customer, OrderData, RecordCategory, RecordSettings, RecordTextAnswer, RecordType, STPackageBundle, TranslatedString, WebshopTicketType } from '@stamhoofd/structures';
import { CustomerSettings } from '@stamhoofd/structures/webshops/CustomerSettings.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

/**
 * The link in the ticket e-mail (/tickets/<secret>) opens the ticket on top of the webshop.
 */
test.describe('Webshop ticket link @webshop-ticket-link', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    async function createWebshop(name: string) {
        const organization = await new OrganizationFactory({
            name: `${name}${WorkerData.id}`,
            packages: [STPackageBundle.Webshops],
        }).create();

        // Recalculate meta.packages so the public webshop is not rendered as "closed"
        await STPackageService.updateOrganizationPackages(organization.id);
        const refreshed = (await Organization.getByID(organization.id))!;

        const { webshop } = await TestWebshops.create({
            organization: refreshed,
            name: `${name} ${WorkerData.id}`,
            ticketType: WebshopTicketType.SingleTicket,
            cartEnabled: false,
        });
        return webshop;
    }

    /** The error can be closed and the customer ends up in the webshop, not on an empty ticket view. */
    async function expectErrorAndWebshop(page: Page, webshop: Webshop, message: string) {
        const error = page.getByTestId('centered-message');
        await expect(error).toContainText(message);
        await error.getByRole('button', { name: 'Sluiten' }).click();
        await expect(error).toHaveCount(0);

        await expect(page.locator('.ticket-view')).toHaveCount(0);
        await expect(page.getByTestId('detailed-ticket-view')).toHaveCount(0);
        await expect(page.getByRole('heading', { name: webshop.meta.name, level: 1 })).toBeVisible();
    }

    test('A link to a ticket that does not exist shows an error and returns to the webshop', async ({ page }) => {
        const webshop = await createWebshop('TicketLinkMissing');
        await page.setViewportSize({ width: 390, height: 660 });

        await page.goto(WorkerData.urls.webshopUri(webshop.uri) + '/tickets/does-not-exist');

        await expectErrorAndWebshop(page, webshop, 'Dit ticket bestaat niet');
    });

    test('An empty ticket response shows an error and returns to the webshop', async ({ page }) => {
        const webshop = await createWebshop('TicketLinkEmpty');
        await page.setViewportSize({ width: 390, height: 660 });

        const pageErrors: Error[] = [];
        page.on('pageerror', error => pageErrors.push(error));

        await page.route(url => url.pathname.endsWith('/tickets') && url.searchParams.has('secret'), async (route) => {
            await route.fulfill({ json: [] });
        });
        await page.goto(WorkerData.urls.webshopUri(webshop.uri) + '/tickets/empty-response');

        await expectErrorAndWebshop(page, webshop, 'Dit ticket bestaat niet');
        expect(pageErrors).toEqual([]);
    });

    async function createTicket(webshop: Webshop, recordAnswers: CartItem['recordAnswers'] = new Map()) {
        const product = webshop.products[0];
        const order = await new OrderFactory({
            webshop,
            data: OrderData.create({
                customer: Customer.create({ firstName: 'Ticket', lastName: 'Holder', email: 'ticket.holder@example.com' }),
                cart: Cart.create({ items: [CartItem.create({ product, productPrice: product.prices[0], amount: 1, recordAnswers })] }),
            }),
        }).create();
        return await new TicketFactory({ order }).create();
    }

    test('A ticket that fails to load can be retried without losing the link', async ({ page }) => {
        const webshop = await createWebshop('TicketLinkRetry');
        const ticket = await createTicket(webshop);
        await page.setViewportSize({ width: 390, height: 660 });

        let requests = 0;
        await page.route(url => url.pathname.endsWith('/tickets') && url.searchParams.has('secret'), async (route) => {
            requests++;
            if (requests === 1) {
                await route.fulfill({
                    status: 500,
                    json: { errors: [{ id: 'mocked-error', code: 'internal_error', message: 'Internal error', human: 'Er ging iets mis' }] },
                });
                return;
            }
            await route.continue();
        });
        await page.goto(WorkerData.urls.webshopUri(webshop.uri) + '/tickets/' + ticket.secret);

        const error = page.getByTestId('centered-message');
        await expect(error).toContainText('Er ging iets mis');
        await expect(error.getByRole('button', { name: 'Sluiten' })).toBeVisible();
        await expect(page.locator('.ticket-view')).toHaveCount(1);
        await expect(page).toHaveURL(new RegExp('/tickets/' + ticket.secret + '$'));

        await error.getByRole('button', { name: 'Opnieuw proberen' }).click();

        await expect(page.getByTestId('detailed-ticket-view')).toBeVisible();
        await expect(error).toHaveCount(0);
        expect(requests).toBe(2);
    });

    test('A link to an existing ticket opens the ticket', async ({ page }) => {
        const webshop = await createWebshop('TicketLinkValid');
        const record = RecordSettings.create({ name: TranslatedString.create('Studentennummer'), type: RecordType.Text });
        webshop.products[0].enableCustomer = true;
        webshop.products[0].customerSettings = CustomerSettings.create({ recordCategory: RecordCategory.create({ records: [record] }) });
        await webshop.save();
        const ticket = await createTicket(webshop, new Map([[record.id, RecordTextAnswer.create({ settings: record, value: 'r0912345' })]]));

        const pageErrors: Error[] = [];
        page.on('pageerror', error => pageErrors.push(error));

        await page.goto(WorkerData.urls.webshopUri(webshop.uri) + '/tickets/' + ticket.secret);

        await expect(page.getByTestId('detailed-ticket-view')).toBeVisible();
        // The answers of the participant, to check them at the entrance
        await expect(page.getByTestId('ticket-answer')).toContainText('Studentennummer');
        await expect(page.getByTestId('ticket-answer')).toContainText('r0912345');
        await expect(page.getByTestId('centered-message')).toHaveCount(0);
        expect(pageErrors).toEqual([]);
    });
});
