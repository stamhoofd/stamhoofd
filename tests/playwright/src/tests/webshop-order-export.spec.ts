// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Download, Locator, Page } from '@playwright/test';
import { devices, expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { User } from '@stamhoofd/models';
import { Order, OrderFactory, Organization, OrganizationFactory, Ticket, Token, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    OrderStatus,
    PaymentMethod,
    Permissions,
    STPackageBundle,
    Token as TokenStruct,
    Version,
    WebshopTicketType,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Formatter } from '@stamhoofd/utility';
import { readFile } from 'node:fs/promises';
import XLSX from 'xlsx';
import { WebshopOrderFlow } from '../flows/WebshopOrderFlow.js';
import { DashboardPage, DashboardTab, TableHelper, waitForAnimationEnd, WorkerData } from '../helpers/index.js';
import { OrdersTable } from '../helpers/page/webshop/OrdersTable.js';
import { getTicketUrl, TicketScannerDevice } from '../helpers/page/webshop/TicketScannerDevice.js';
import { WebshopOrdersView } from '../helpers/page/webshop/WebshopOrdersView.js';
import { TestOrders } from '../helpers/test-data/TestOrders.js';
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

/** Enable the feature flag that shows the sheet and column selection UI for the orders Excel export. */
async function enableExcelExportUi(organization: Organization) {
    organization.privateMeta.featureFlags = [...organization.privateMeta.featureFlags, 'webshop-orders-excel-export-ui'];
    await organization.save();
}

async function createAdmin(organization: Organization): Promise<User> {
    const email = `admin-${WorkerData.id}-${Date.now()}@test.be`;
    const fullPermissions = Permissions.create({ level: PermissionLevel.Full });

    if (STAMHOOFD.userMode === 'platform') {
        return await new UserFactory({ email, globalPermissions: fullPermissions }).create();
    }
    return await new UserFactory({ email, organization, permissions: fullPermissions }).create();
}

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));

    if (STAMHOOFD.userMode === 'platform') {
        await page.addInitScript(({ tokenString }) => {
            window.localStorage.setItem('token-platform', tokenString);
        }, { tokenString });
    } else {
        const organizationId = user.organizationId;
        await page.addInitScript(({ organizationId, tokenString }) => {
            if (organizationId) {
                window.localStorage.setItem('token-' + organizationId, tokenString);
            } else {
                window.localStorage.setItem('token-platform', tokenString);
            }
        }, { organizationId, tokenString });
    }
}

/** Navigate the admin dashboard to a webshop's orders table (works even when there are no orders yet). */
async function openWebshopOrders(adminPage: Page, organization: Organization, webshopName: string) {
    const dashboard = new DashboardPage(adminPage);
    await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
    await dashboard.openTab(DashboardTab.Webshops);
    await adminPage.getByTestId('webshop-menu-item').filter({ hasText: webshopName }).click();
    await adminPage.getByTestId('open-orders-button').click();
    await adminPage.getByTestId('table').waitFor();
}

/** Read a Playwright download into a SheetJS workbook. */
async function readWorkbook(download: Download, saveAsPath: string): Promise<XLSX.WorkBook> {
    expect(await download.failure()).toBeNull();
    await download.saveAs(saveAsPath);

    // The ESM build of SheetJS has no filesystem access by default: read the file manually
    const buffer = await readFile(saveAsPath);
    return XLSX.read(buffer, { cellDates: true });
}

type Row = (string | number | Date | undefined)[];

function getSheetRows(workbook: XLSX.WorkBook, sheetName: string): Row[] {
    const sheet = workbook.Sheets[sheetName];
    expect(sheet, `Expected sheet ${sheetName} to exist`).toBeDefined();
    return XLSX.utils.sheet_to_json<Row>(sheet, { header: 1 });
}

/**
 * A sheet starts with a category row above the header row, unless the category row is turned off
 * (which is the case for the export without the settings UI).
 */
function getSheet(workbook: XLSX.WorkBook, sheetName: string, options?: { withCategoryRow?: boolean }): { categories: Row; headers: Row; data: Row[] } {
    const rows = getSheetRows(workbook, sheetName);
    const withCategoryRow = options?.withCategoryRow ?? true;

    return {
        categories: withCategoryRow ? rows[0] : [],
        headers: rows[withCategoryRow ? 1 : 0],
        data: rows.slice(withCategoryRow ? 2 : 1),
    };
}

function getCell(headers: Row, row: Row, header: string): string | number | Date | undefined {
    const index = headers.indexOf(header);
    expect(index, `Expected column ${header} to exist`).toBeGreaterThanOrEqual(0);
    return row[index];
}

/** The columns are grouped per category, so every category has its own 'select all' checkbox. */
async function deselectAllColumns(exportView: Locator) {
    for (const selectAll of await exportView.locator('label.st-list-item').filter({ hasText: 'Alles selecteren' }).all()) {
        await selectAll.getByTestId('checkbox').click();
    }
}

async function selectTab(page: Page, tabId: string) {
    const directTab = page.locator(`[data-testid="tab-button"][data-tab-id="${tabId}"]:visible`).first();
    if (await directTab.count() > 0) {
        await directTab.click();
        return;
    }

    const moreTab = page.locator('[data-testid="tab-button"][data-tab-id="more"]:visible').first();
    await moreTab.click();
    await page.locator(`[data-testid="tab-dropdown-item"][data-tab-id="${tabId}"]:visible`).first().click();
}

async function denyOrdersWithoutStorage(second: Page, organization: Organization, webshopName: string) {
    await second.addInitScript(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
            const request = put.apply(this, args);
            const key = args[1];
            if (this.name === 'settings' && typeof key === 'string' && key.startsWith('orderAccessDenied:')) {
                request.addEventListener('success', () => {
                    this.transaction.abort();
                    document.documentElement.dataset.denialWrite = 'failed';
                });
            }
            return request;
        };
    });
    await second.route(/\/webshop\/orders(\?|$)/, route => route.fulfill({
        status: 403,
        json: { errors: [{ code: 'permission_denied', message: 'Access denied' }] },
    }));
    await openWebshopOrders(second, organization, webshopName);
    await expect(second.locator('html')).toHaveAttribute('data-denial-write', 'failed');
}

test.describe('Webshop order Excel export @webshop-order-export', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('blocks a direct offline scanner when another tab cannot persist a refusal', async ({ browser }) => {
        const organization = await createWebshopOrganization('ScannerAccess');
        const { webshop } = await TestWebshops.create({ organization, ticketType: WebshopTicketType.SingleTicket });
        const [order] = await TestOrders.create(webshop, [{ number: 1, firstName: 'Anne', lastName: 'Peeters', tickets: [{}] }]);
        const admin = await createAdmin(organization);
        const scanner = await TicketScannerDevice.createForUser({ browser, user: admin, organization, webshop });
        try {
            await scanner.openScanner();
            await scanner.waitUntilReady();
            expect(await scanner.countOffline('tickets')).toBe(1);
            await scanner.goOffline();
            const second = await scanner.page.context().newPage();
            await denyOrdersWithoutStorage(second, organization, webshop.meta.name);
            await scanner.showToCamera(getTicketUrl(order.tickets[0]));
            await expect(scanner.page.getByText('Je hebt geen toegang tot de bestellingen van deze webshop.')).toBeVisible();
            await expect(scanner.page.getByTestId('valid-ticket-view')).toHaveCount(0);
            expect(await scanner.countOffline('ticketPatches')).toBe(0);
        } finally {
            await scanner.close();
        }
    });

    test('blocks an open Excel dialog when another tab cannot persist a refusal', async ({ page }) => {
        const organization = await createWebshopOrganization('ExcelAccess');
        await enableExcelExportUi(organization);
        const { webshop } = await TestWebshops.create({ organization });
        await TestOrders.create(webshop, [{ number: 1, firstName: 'Anne', lastName: 'Peeters' }]);
        const admin = await createAdmin(organization);
        await loginAs({ page, user: admin });
        await openWebshopOrders(page, organization, webshop.meta.name);
        const table = new TableHelper(page);
        await table.waitForFirstRow();
        const order = page.getByTestId('table-row').filter({ hasText: 'Anne Peeters' });
        await expect(order).toBeVisible();
        await table.toggleSelectAllRows();
        await table.clickAction('Exporteer naar Excel');
        const dialog = page.getByTestId('save-view');
        await expect(dialog.getByTestId('save-button')).toBeVisible();

        const second = await page.context().newPage();
        try {
            await denyOrdersWithoutStorage(second, organization, webshop.meta.name);
            await expect(order).toHaveCount(0);
            const downloads: Download[] = [];
            page.on('download', file => downloads.push(file));
            await dialog.getByTestId('save-button').click();
            await expect(dialog).toContainText('Je hebt geen toegang tot de bestellingen van deze webshop.');
            expect(downloads).toHaveLength(0);
        } finally {
            await second.close();
        }
    });

    test('exports the selected orders with the selected sheets and columns', async ({ browser }) => {
        const organization = await createWebshopOrganization('ExcelExport');
        await enableExcelExportUi(organization);
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Excel export ${WorkerData.id}`,
            productCount: 2,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        const admin = await createAdmin(organization);

        const adminContext = await browser.newContext();
        const adminPage = await adminContext.newPage();
        await loginAs({ page: adminPage, user: admin });
        await openWebshopOrders(adminPage, organization, webshop.meta.name);

        // Create two orders via the dashboard
        const ordersView = new WebshopOrdersView(adminPage);
        await ordersView.addOrder({
            firstName: 'Jane',
            lastName: 'Janssens',
            email: 'jane@test.be',
            product: webshop.products[0],
            amount: 2,
            paymentMethod: PaymentMethod.PointOfSale,
        });
        await ordersView.addOrder({
            firstName: 'Bob',
            lastName: 'Peeters',
            email: 'bob@test.be',
            product: webshop.products[1],
            amount: 1,
            paymentMethod: PaymentMethod.PointOfSale,
        });

        const table = new TableHelper(adminPage);
        await table.waitForFirstRow();
        await table.toggleSelectAllRows();
        await table.clickAction('Exporteer naar Excel');

        // The export settings view is shown, with a tab per sheet
        const exportView = adminPage.getByTestId('save-view');
        await expect(exportView.getByRole('main').getByRole('heading', { name: 'Exporteren naar Excel' })).toBeVisible();
        await expect(exportView.getByRole('tab', { name: 'Artikel per lijn' })).toBeVisible();
        await expect(exportView.getByRole('tab', { name: 'Bestelling per lijn' })).toBeVisible();
        await expect(exportView.getByRole('tab', { name: 'Totalen' })).toBeVisible();

        // The columns are grouped per category (a heading per category), and explained with a description where needed
        await expect(exportView.getByRole('heading', { name: 'Klant', exact: true, level: 2 })).toBeVisible();
        await expect(exportView.getByRole('heading', { name: 'Artikel', exact: true, level: 2 })).toBeVisible();
        await expect(exportView.getByText('De prijs voor één stuk, inclusief de gekozen opties, maar zonder kortingen.')).toBeVisible();

        // Export with the default settings
        let downloadPromise = adminPage.waitForEvent('download');
        await exportView.getByTestId('save-button').click();
        let download = await downloadPromise;
        expect(download.suggestedFilename()).toBe(Formatter.fileSlug(webshop.meta.name) + '.xlsx');

        let workbook = await readWorkbook(download, test.info().outputPath('export-default.xlsx'));

        // The sheet with totals per product combination is not included: there are no combinations
        expect(workbook.SheetNames).toEqual(['Artikel per lijn', 'Bestelling per lijn', 'Totalen']);

        // Sheet with one row per ordered article
        const orderLines = getSheet(workbook, 'Artikel per lijn');
        expect(orderLines.headers).toEqual(expect.arrayContaining(['Bestelnummer', 'Besteldatum', 'Voornaam', 'Achternaam', 'E-mail', 'Aantal', 'Stukprijs', 'Artikel', 'Betaalmethode', 'Betaald', 'Status']));
        expect(orderLines.data).toHaveLength(2); // 2 order lines

        // The category row is written above the headers, and only above the first column of each category
        expect(orderLines.categories[orderLines.headers.indexOf('Bestelnummer')]).toBe('Bestelling');
        expect(orderLines.categories[orderLines.headers.indexOf('Voornaam')]).toBe('Klant');
        expect(orderLines.categories[orderLines.headers.indexOf('Achternaam')]).toBeUndefined();
        expect(orderLines.categories[orderLines.headers.indexOf('Artikel')]).toBe('Artikel');
        expect(orderLines.categories[orderLines.headers.indexOf('Betaalmethode')]).toBe('Betaling en status');

        // The empty columns of the customer (phone, birth day, ...) are removed, and the category is
        // merged over the columns that are left
        expect(orderLines.headers).not.toContain('GSM-nummer');
        const customerMerge = (workbook.Sheets['Artikel per lijn']['!merges'] ?? []).find(merge => merge.s.r === 0 && merge.s.c === orderLines.headers.indexOf('Voornaam'));
        expect(customerMerge, 'Expected the customer category to be merged').toBeDefined();
        expect(customerMerge!.e.c).toBe(orderLines.headers.indexOf('E-mail'));

        const janeLine = orderLines.data.find(row => row.includes('Jane'))!;
        expect(janeLine).toBeDefined();
        expect(getCell(orderLines.headers, janeLine, 'Artikel')).toBe('Product 1');
        expect(getCell(orderLines.headers, janeLine, 'Aantal')).toBe(2);
        expect(getCell(orderLines.headers, janeLine, 'Stukprijs')).toBe(15);
        expect(getCell(orderLines.headers, janeLine, 'E-mail')).toBe('jane@test.be');

        // Sheet with one row per order, with an amount column per product combination
        const orders = getSheet(workbook, 'Bestelling per lijn');
        expect(orders.headers).toEqual(expect.arrayContaining(['Bestelnummer', 'Voornaam', 'Achternaam', 'E-mail', 'Totaal', 'Betaalmethode', 'Betaald', 'Status', 'Product 1', 'Product 2']));
        expect(orders.data).toHaveLength(2); // 2 orders

        // The amount per product combination is grouped in its own category
        expect(orders.categories[orders.headers.indexOf('Product 1')]).toBe('Bestelde artikels');

        // Columns without any data are not included in the file
        expect(orders.headers).not.toContain('GSM-nummer');
        expect(orders.headers).not.toContain('Notities');
        expect(orders.headers).not.toContain('Kortingscode');

        const janeOrder = orders.data.find(row => row.includes('Jane'))!;
        expect(janeOrder).toBeDefined();
        expect(getCell(orders.headers, janeOrder, 'Totaal')).toBe(30);
        expect(getCell(orders.headers, janeOrder, 'Product 1')).toBe(2);
        const bobOrder = orders.data.find(row => row.includes('Bob'))!;
        expect(bobOrder).toBeDefined();
        expect(getCell(orders.headers, bobOrder, 'Product 2')).toBe(1);

        // Sheet with the totals per product
        const totals = getSheet(workbook, 'Totalen');
        expect(totals.headers).toEqual(expect.arrayContaining(['Artikel', 'Totaal']));
        const productOneTotal = totals.data.find(row => row.includes('Product 1'))!;
        expect(productOneTotal).toBeDefined();
        expect(getCell(totals.headers, productOneTotal, 'Totaal')).toBe(2);

        // Export again, but exclude the 'Artikel per lijn' sheet and the last name column
        await table.toggleSelectAllRows();
        await table.clickAction('Exporteer naar Excel');
        await expect(exportView.getByRole('main').getByRole('heading', { name: 'Exporteren naar Excel' })).toBeVisible();

        // Deselect all columns of the first sheet ('Artikel per lijn' is selected by default)
        await deselectAllColumns(exportView);

        // Deselect the last name column on the orders sheet, and turn off the category row
        await exportView.getByRole('tab', { name: 'Bestelling per lijn' }).click();
        await exportView.locator('label.st-list-item').filter({ hasText: 'Achternaam' }).getByTestId('checkbox').click();
        await exportView.locator('label.st-list-item').filter({ hasText: 'Rij toevoegen met categorienaam' }).getByTestId('checkbox').click();

        downloadPromise = adminPage.waitForEvent('download');
        await exportView.getByTestId('save-button').click();
        download = await downloadPromise;
        workbook = await readWorkbook(download, test.info().outputPath('export-filtered.xlsx'));

        expect(workbook.SheetNames).toEqual(['Bestelling per lijn', 'Totalen']);

        // Without the category row, the headers are on the first row
        const filtered = getSheet(workbook, 'Bestelling per lijn', { withCategoryRow: false });
        expect(filtered.headers).toContain('Voornaam');
        expect(filtered.headers).not.toContain('Achternaam');
        expect(filtered.headers).not.toContain('Klant');

        await adminContext.close();
    });

    test('exports a tickets sheet with the ticket secrets for ticket webshops', async ({ page, browser }) => {
        const organization = await createWebshopOrganization('TicketExport');
        await enableExcelExportUi(organization);
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Ticket export ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        // A customer orders two tickets via the webshop, which generates the tickets
        const flow = new WebshopOrderFlow(page, { cartEnabled: false });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await flow.addProduct('Product 1', { count: 2 });
        await flow.goToCheckout();
        await flow.fillCustomer({ firstName: 'Ann', lastName: 'Ticketholder', email: 'ann@test.be' });
        await flow.selectPaymentMethod('plaatse');
        await flow.confirmPayment();
        await flow.expectTicketsDownloadable();

        const tickets = await Ticket.select().where('webshopId', webshop.id).fetch();
        expect(tickets).toHaveLength(2);

        // The admin exports the orders
        const admin = await createAdmin(organization);
        const adminContext = await browser.newContext();
        const adminPage = await adminContext.newPage();
        await loginAs({ page: adminPage, user: admin });
        await openWebshopOrders(adminPage, organization, webshop.meta.name);

        const table = new TableHelper(adminPage);
        await table.waitForFirstRow();
        await table.toggleSelectAllRows();
        await table.clickAction('Exporteer naar Excel');

        const exportView = adminPage.getByTestId('save-view');
        await expect(exportView.getByRole('tab', { name: 'Tickets' })).toBeVisible();

        // Warn that a self made QR-code has to contain the exact link of the export, or it cannot be scanned
        await exportView.getByRole('tab', { name: 'Tickets' }).click();
        await expect(exportView.locator('.warning-box')).toContainText('exact de link uit de kolom Link');

        const downloadPromise = adminPage.waitForEvent('download');
        await exportView.getByTestId('save-button').click();
        const download = await downloadPromise;
        const workbook = await readWorkbook(download, test.info().outputPath('export-tickets.xlsx'));

        expect(workbook.SheetNames).toContain('Tickets');
        const ticketSheet = getSheet(workbook, 'Tickets');
        expect(ticketSheet.headers).toEqual(expect.arrayContaining(['Bestelnummer', 'Artikel', 'Voornaam', 'Achternaam', 'E-mail', 'Nummer', 'Prijs', 'Geheime code', 'Link']));
        expect(ticketSheet.data).toHaveLength(2); // 2 tickets

        // The secret and the link are grouped in a QR-code category
        expect(ticketSheet.categories[ticketSheet.headers.indexOf('Geheime code')]).toBe('QR-code');
        expect(ticketSheet.categories[ticketSheet.headers.indexOf('Artikel')]).toBe('Ticket');

        for (const ticket of tickets) {
            const row = ticketSheet.data.find(r => r.includes(ticket.secret))!;
            expect(row, `Expected a row for ticket ${ticket.secret}`).toBeDefined();
            expect(getCell(ticketSheet.headers, row, 'Artikel')).toBe('Product 1');
            expect(getCell(ticketSheet.headers, row, 'Voornaam')).toBe('Ann');
            expect(getCell(ticketSheet.headers, row, 'Achternaam')).toBe('Ticketholder');
            expect(getCell(ticketSheet.headers, row, 'E-mail')).toBe('ann@test.be');
            expect(getCell(ticketSheet.headers, row, 'Prijs')).toBe(15);
            expect(getCell(ticketSheet.headers, row, 'Link')).toContain('/tickets/' + ticket.secret);
        }

        await adminContext.close();
    });

    test('exports immediately without settings UI and without tickets sheet when the feature flag is off', async ({ page, browser }) => {
        const organization = await createWebshopOrganization('LegacyExport');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Legacy export ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            productCount: 1,
            cartEnabled: false,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        // A customer orders a ticket via the webshop, so the webshop has tickets
        const flow = new WebshopOrderFlow(page, { cartEnabled: false });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await flow.addProduct('Product 1');
        await flow.goToCheckout();
        await flow.fillCustomer({ firstName: 'Ann', lastName: 'Ticketholder', email: 'ann@test.be' });
        await flow.selectPaymentMethod('plaatse');
        await flow.confirmPayment();
        await flow.expectTicketsDownloadable();

        const admin = await createAdmin(organization);
        const adminContext = await browser.newContext();
        const adminPage = await adminContext.newPage();
        await loginAs({ page: adminPage, user: admin });
        await openWebshopOrders(adminPage, organization, webshop.meta.name);

        const table = new TableHelper(adminPage);
        await table.waitForFirstRow();
        await table.toggleSelectAllRows();

        // The download starts immediately after clicking the action: no settings view is shown
        const downloadPromise = adminPage.waitForEvent('download');
        await table.clickAction('Exporteer naar Excel');
        const download = await downloadPromise;
        await expect(adminPage.getByTestId('save-view')).toHaveCount(0);

        const workbook = await readWorkbook(download, test.info().outputPath('export-legacy.xlsx'));

        // All sheets are included, except the tickets sheet
        expect(workbook.SheetNames).toEqual(['Artikel per lijn', 'Bestelling per lijn', 'Totalen']);

        // All columns are included, without a category row: the headers are on the first row
        const legacyOrders = getSheet(workbook, 'Bestelling per lijn', { withCategoryRow: false });
        expect(legacyOrders.headers).toEqual(expect.arrayContaining(['Bestelnummer', 'Voornaam', 'Achternaam', 'E-mail', 'Totaal', 'Betaalmethode', 'Betaald', 'Status', 'Product 1']));
        expect(legacyOrders.headers).not.toContain('Klant');
        expect(legacyOrders.data).toHaveLength(1); // 1 order

        const annOrder = legacyOrders.data.find(row => row.includes('Ann'))!;
        expect(annOrder).toBeDefined();
        expect(getCell(legacyOrders.headers, annOrder, 'Totaal')).toBe(15);

        // The organization enables the feature flag via the checkbox in the Labs settings
        await selectTab(adminPage, 'settings');
        await adminPage.getByText('Experimenten', { exact: true }).first().click();

        const labsView = adminPage.locator('div.popup.focused').last().getByTestId('save-view');
        await expect(labsView).toBeVisible();
        await expect(labsView.getByTestId('table-list-view-checkbox')).toHaveCount(0);
        await labsView.getByTestId('webshop-orders-excel-export-ui-checkbox').getByTestId('checkbox').click();
        await labsView.getByTestId('save-button').click();
        await expect(adminPage.getByTestId('save-view')).toHaveCount(0);

        // The export now shows the settings UI, with the tickets sheet
        await openWebshopOrders(adminPage, organization, webshop.meta.name);
        await table.waitForFirstRow();
        await table.toggleSelectAllRows();
        await table.clickAction('Exporteer naar Excel');

        const exportView = adminPage.getByTestId('save-view');
        await expect(exportView.getByRole('main').getByRole('heading', { name: 'Exporteren naar Excel' })).toBeVisible();
        await expect(exportView.getByRole('tab', { name: 'Tickets' })).toBeVisible();

        await adminContext.close();
    });
});

async function expectSelectedOrdersExport(page: Page, table: TableHelper, filename: string) {
    const download = page.waitForEvent('download');
    await table.clickAction('Exporteer naar Excel');
    const workbook = await readWorkbook(await download, test.info().outputPath(filename));
    const orders = getSheet(workbook, 'Bestelling per lijn', { withCategoryRow: false });
    expect(orders.data.map(row => getCell(orders.headers, row, 'Voornaam'))).toEqual(['Bob', 'Jane']);
}

test.describe('Webshop order list @table-list-view', () => {
    async function expectListAlignment(list: Locator) {
        const search = list.page().getByTestId('table').filter({ has: list }).getByTestId('search-input');
        const first = list.getByTestId('table-row').first();
        await expect(first.getByRole('checkbox')).toBeVisible();
        await waitForAnimationEnd(first);
        const input = (await search.boundingBox())!;
        expect((await first.getByRole('checkbox').boundingBox())!.x).toBeCloseTo(input.x);
        const indicator = first.getByTestId('checkbox').locator('input + div > div:first-child');
        expect((await indicator.boundingBox())!.x).toBeCloseTo(input.x);
        expect((await first.boundingBox())!.y - input.y - input.height).toBeGreaterThanOrEqual(10);
    }

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('a Stamhoofd admin enables list view in Experiments and switches back to the existing columns', async ({ page }) => {
        test.slow();
        // Leave enough space below the third order to test pointer placement without viewport clamping.
        await page.setViewportSize({ width: 1280, height: 900 });
        const organization = await createWebshopOrganization('OrderList');
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Order list ${WorkerData.id}`,
            productCount: 1,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        await new OrderFactory({ webshop, firstName: 'Bob', lastName: 'Peeters', status: OrderStatus.Completed }).create();
        await new OrderFactory({ webshop, firstName: 'Anne', lastName: 'Peeters' }).create();
        await new OrderFactory({ webshop, firstName: 'Jane', lastName: 'Janssens' }).create();
        const admin = await new UserFactory({
            organization,
            isStamhoofd: true,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        await loginAs({ page, user: admin });
        await openWebshopOrders(page, organization, webshop.meta.name);
        await expect(page.getByTestId('table-head')).toBeVisible();
        await expect(page.getByTestId('table-list')).toHaveCount(0);
        await selectTab(page, 'settings');
        await page.getByText('Experimenten', { exact: true }).first().click();
        const labs = page.locator('div.popup.focused').last().getByTestId('save-view');
        await labs.getByTestId('table-list-view-checkbox').getByText('Lijstweergave voor tabellen').click();
        await labs.getByTestId('save-button').click();
        await expect(labs).toHaveCount(0);

        await openWebshopOrders(page, organization, webshop.meta.name);
        const list = page.getByTestId('table-list');
        await expect(list).toContainText('Jane Janssens');
        await expect(page.getByTestId('table-head')).toBeHidden();
        await expectListAlignment(list);
        await page.getByRole('button', { name: 'Weergave', exact: true }).click();
        await page.getByRole('radio', { name: 'Kolommen' }).click();
        await expect(page.getByRole('button', { name: 'Klaar' })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(list).toHaveCount(0);
        await expect(page.getByTestId('table-head')).toBeVisible();
        await expect(page.getByTestId('table-row').filter({ hasText: 'Jane Janssens' })).toBeVisible();

        await page.getByRole('button', { name: 'Weergave', exact: true }).click();
        await page.getByRole('radio', { name: 'Lijst' }).click();
        await page.getByRole('combobox', { name: 'Groeperen op' }).selectOption('status');
        await page.mouse.click(10, 10);
        const headers = list.locator('button[aria-expanded]');
        await expect(headers).toHaveText([/^Nieuw\s*2$/, /^Voltooid\s*1$/]);
        const table = new TableHelper(page);
        await table.search('Peeters');
        await expect(headers).toHaveText([/^Nieuw\s*1$/, /^Voltooid\s*1$/]);
        await expect(list.getByTestId('table-row')).toHaveText([/Anne Peeters/, /Bob Peeters/]);
        await table.search('');
        await expect(headers).toHaveText([/^Nieuw\s*2$/, /^Voltooid\s*1$/]);
        await page.getByRole('button', { name: 'Weergave', exact: true }).click();
        await page.getByRole('combobox', { name: 'Volgorde groepen' }).selectOption('DESC');
        await page.keyboard.press('Escape');
        await expect(headers).toHaveText([/^Voltooid\s*1$/, /^Nieuw\s*2$/]);
        await expect(list.getByTestId('table-row')).toContainText(['Bob Peeters', 'Jane Janssens']);
        const orderCheckbox = (name: string) => list.getByTestId('table-row').filter({ hasText: name }).getByRole('checkbox');
        const anne = orderCheckbox('Anne Peeters');
        await orderCheckbox('Jane Janssens').click();
        await anne.click();
        await anne.click();
        await orderCheckbox('Bob Peeters').click();
        await expect(anne).not.toBeChecked();
        await expectSelectedOrdersExport(page, table, 'selected-orders.xlsx');
        await orderCheckbox('Jane Janssens').click();
        await orderCheckbox('Bob Peeters').click();
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
        const completed = list.getByRole('button', { name: /^Voltooid/ });
        await completed.click();
        await expect(completed).toHaveAttribute('aria-expanded', 'false');
        await expect(completed).toHaveText(/^Voltooid\s*1$/);
        await expect(list.getByTestId('table-row')).toHaveCount(2);
        await expect(list).not.toContainText('Bob Peeters');
        await page.getByTestId('more-button').click();
        await page.getByText('Selecteer alles', { exact: true }).click();
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(2);
        await anne.click();
        await expect(anne).not.toBeChecked();
        const jane = orderCheckbox('Jane Janssens');
        await jane.click();
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
        await page.getByTestId('more-button').click();
        await page.getByTestId('context-menu-item-title').filter({ hasText: /^Openen$/ }).click();
        const hiddenOrder = page.getByTestId('order-view');
        await expect(hiddenOrder).toContainText('Bob Peeters');
        await expect(hiddenOrder.locator('button.arrow-down, button.arrow-up')).toHaveCount(0);
        // A menu that is still closing would handle Escape itself.
        await expect(page.locator('.context-menu')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(hiddenOrder).toHaveCount(0);
        await expect(completed).toHaveAttribute('aria-expanded', 'false');

        // Change the selection in the same task, before IndexedDB can return the hidden order.
        await jane.evaluate((checkbox) => {
            document.querySelector<HTMLElement>('[data-testid="more-button"]')!.click();
            (checkbox as HTMLElement).click();
        });
        await expect(jane).toBeChecked();
        await expectSelectedOrdersExport(page, table, 'collapsed-orders.xlsx');
        await expect(completed).toHaveAttribute('aria-expanded', 'false');
        await anne.click();
        await completed.click();
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(3);
        await page.getByTestId('more-button').click();
        await page.getByText('Deselecteer alles', { exact: true }).click();
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
        const row = list.getByTestId('table-row').filter({ hasText: 'Jane Janssens' });
        await expect(row).toBeVisible();
        await row.scrollIntoViewIfNeeded();
        const bounds = await row.boundingBox();
        const point = { x: 90, y: 18 };
        await row.click({ button: 'right', position: point });
        const menu = page.locator('.context-menu').filter({ hasText: 'Openen' });
        await expect(menu).toBeVisible();
        await expect.poll(async () => {
            const rect = await menu.boundingBox();
            if (!rect || !bounds) {
                return Infinity;
            }
            const dx = bounds.x + point.x - rect.x;
            const dy = bounds.y + point.y - rect.y;
            return Math.max(Math.min(Math.abs(dx), Math.abs(dx - rect.width)), Math.min(Math.abs(dy), Math.abs(dy - rect.height)));
        }).toBeLessThan(3);
        await menu.getByText('Openen', { exact: true }).click();
        await expect(page.getByTestId('order-view')).toContainText('Jane Janssens');
    });

    test('restores an unpaid order in its group after reversing a payment and reloading', async ({ page }) => {
        test.slow();
        const organization = await createWebshopOrganization('OrderListPayment');
        organization.privateMeta.featureFlags = [...organization.privateMeta.featureFlags, 'table-list-view'];
        await organization.save();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Grouped payments ${WorkerData.id}`,
            price: 15_0000,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        await loginAs({ page, user: await createAdmin(organization) });
        await openWebshopOrders(page, organization, webshop.meta.name);
        const orders = new WebshopOrdersView(page);
        await orders.addOrder({
            firstName: 'Anne',
            lastName: 'Janssens',
            email: 'anne@test.be',
            product: webshop.products[0],
            amount: 2,
            paymentMethod: PaymentMethod.PointOfSale,
        });
        await orders.addOrder({
            firstName: 'Bob',
            lastName: 'Peeters',
            email: 'bob@test.be',
            product: webshop.products[0],
            paymentMethod: PaymentMethod.PointOfSale,
        });

        const table = new TableHelper(page);
        const list = page.getByTestId('table-list');
        const rows = list.getByTestId('table-row');
        const headings = list.locator('button[aria-expanded]');
        const anne = rows.filter({ hasText: 'Anne Janssens' });

        async function showUnpaidOrdersByStatus() {
            await expect(rows).toHaveCount(2);
            await page.getByRole('button', { name: 'Weergave', exact: true }).click();
            await page.getByRole('combobox', { name: 'Groeperen op' }).selectOption('status');
            await page.keyboard.press('Escape');
            await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
            const sheet = page.locator('.positionable-sheet');
            await sheet.getByRole('option', { name: 'Betaalstatus', exact: true }).click();
            await sheet.getByRole('option', { name: /Nog te betalen/ }).click();
            await expect(page.getByTestId('filter-pill')).toContainText('Nog te betalen');
            await page.mouse.click(10, 10);
            await expect(sheet).toHaveCount(0);
        }

        await showUnpaidOrdersByStatus();
        await expect(headings).toHaveText([/^Nieuw\s*2$/]);
        await expect(anne).toContainText('Niet betaald');
        await anne.getByRole('checkbox').check();
        await table.clickActions(['Wijzig betaalstatus', 'Betaald']);
        await expect(table.getResultCount()).toHaveText('1 van 2');
        await expect(rows).toHaveText([/Bob Peeters/]);
        await expect(headings).toHaveText([/^Nieuw\s*1$/]);

        await page.getByRole('button', { name: 'Betaalstatus verwijderen' }).click();
        await expect(anne).toBeVisible();
        await expect(anne).not.toContainText('Niet betaald');
        await anne.getByRole('checkbox').check();
        await table.clickActions(['Wijzig betaalstatus', 'Niet betaald']);
        await expect(anne).toContainText('Niet betaald');

        await openWebshopOrders(page, organization, webshop.meta.name);
        await showUnpaidOrdersByStatus();
        await expect(headings).toHaveText([/^Nieuw\s*2$/]);
        await expect(rows).toHaveCount(2);
        await expect(anne).toContainText('Niet betaald');
        await expect(anne).toContainText(Formatter.price(30_0000));
    });

    test('keeps both orders when a second tab scans a ticket during deletion', async ({ page }) => {
        const organization = await createWebshopOrganization('OrderDelete');
        organization.privateMeta.featureFlags.push('table-list-view');
        await organization.save();
        const { webshop } = await TestWebshops.create({ organization, ticketType: WebshopTicketType.SingleTicket });
        const [anne, bob] = await TestOrders.create(webshop, [
            { number: 1, firstName: 'Anne', lastName: 'Janssens', tickets: [{}] },
            { number: 2, firstName: 'Bob', lastName: 'Peeters', tickets: [{}] },
        ]);
        const second = await page.context().newPage();
        await loginAs({ page: second, user: await createAdmin(organization) });
        await openWebshopOrders(second, organization, webshop.meta.name);
        await openWebshopOrders(page, organization, webshop.meta.name);
        const table = new OrdersTable(page);
        const rows = page.getByTestId('table-list').getByTestId('table-row');
        await expect(rows).toHaveCount(2);
        await table.addChoiceFilter('Ticket scanstatus', ['Niet gescand']);
        await table.clickAction('Selecteer alles');
        await table.clickAction('Verwijderen');
        const dialog = page.getByTestId('centered-message');
        await expect(dialog).toBeVisible();

        const otherRows = second.getByTestId('table-list').getByTestId('table-row');
        await otherRows.filter({ hasText: anne.name }).getByRole('checkbox').click();
        await new TableHelper(second).clickActions(['Wijzig ticketstatus', 'Gescand']);
        await expect.poll(async () => (await Ticket.getByID(anne.tickets[0].id))?.scannedAt ?? null).not.toBeNull();
        const writes: string[] = [];
        page.on('request', (request) => {
            if (request.method() === 'PATCH' && request.url().includes('/webshop/' + webshop.id + '/orders')) {
                writes.push(request.url());
            }
        });
        await dialog.locator('label').filter({ hasText: 'Ja, ik begrijp het' }).click();
        await dialog.getByRole('button', { name: 'Verwijderen', exact: true }).click();
        await expect(dialog).toBeHidden();
        await expect(rows).toHaveText([/Bob Peeters/]);
        expect(writes).toEqual([]);
        for (const { order } of [anne, bob]) {
            expect((await Order.getByID(order.id))?.status).toBe(OrderStatus.Created);
        }
    });

    test('refreshes ticket-filtered rows and totals when scrolling reconnects an uncounted order group', async ({ page, browser }) => {
        test.slow();
        await page.clock.install();
        await page.setViewportSize({ width: 1280, height: 540 });
        const organization = await createWebshopOrganization('OrderListReconnect');
        organization.privateMeta.featureFlags = [...organization.privateMeta.featureFlags, 'table-list-view'];
        await organization.save();
        const { webshop } = await TestWebshops.create({ organization, ticketType: WebshopTicketType.SingleTicket });
        // Keep the second group below the viewport, but within the first page of orders.
        await TestOrders.create(webshop, Array.from({ length: 7 }, (_, i) => ({
            number: i + 1, firstName: 'Klant', lastName: String(i + 1), tickets: [{}],
        })));
        const [anne, bob, jane] = await TestOrders.create(webshop, [
            { number: 8, firstName: 'Anne', lastName: 'Janssens', status: OrderStatus.Completed, tickets: [{ scannedAt: new Date() }] },
            { number: 9, firstName: 'Bob', lastName: 'Peeters', status: OrderStatus.Completed, tickets: [{}] },
            { number: 10, firstName: 'Jane', lastName: 'Peeters', status: OrderStatus.Completed, tickets: [{}] },
        ]);
        const admin = await createAdmin(organization);
        await loginAs({ page, user: admin });
        await openWebshopOrders(page, organization, webshop.meta.name);
        const table = new OrdersTable(page);
        const list = page.getByTestId('table-list');
        const rows = list.getByTestId('table-row');
        await table.expectCount(10);
        await expect(rows.filter({ hasText: anne.name })).toBeVisible();

        // Reopen from the local database while only the order and ticket downloads are offline.
        await page.goBack();
        await expect(list).toBeHidden();
        const downloads = /\/webshop\/(orders|tickets\/private)(\?|$)/;
        await page.route(downloads, route => route.abort('internetdisconnected'));
        await page.getByTestId('open-orders-button').click();
        await expect(page.getByTestId('offline-icon')).toBeVisible();
        await table.addChoiceFilter('Ticket scanstatus', ['Niet gescand']);
        await table.expectCount(9, 10);
        await expect(rows.filter({ hasText: jane.name })).toBeVisible();
        await expect(rows.filter({ hasText: bob.name })).toBeVisible();
        await page.getByRole('button', { name: 'Weergave', exact: true }).click();
        await page.getByRole('combobox', { name: 'Groeperen op' }).selectOption('status');
        await page.keyboard.press('Escape');
        const headings = list.locator('button[aria-expanded]');
        const firstGroup = headings.filter({ hasText: 'Nieuw' });
        const completed = headings.filter({ hasText: 'Voltooid' });
        await expect(firstGroup).toHaveText(/^Nieuw\s*7$/);

        const scanner = await TicketScannerDevice.createForUser({ browser, user: admin, organization, webshop });
        try {
            await scanner.openScanner();
            await scanner.waitUntilReady();
            const ticket = jane.tickets[0];
            await scanner.scan(ticket);
            await expect.poll(async () => (await Ticket.getByID(ticket.id))?.scannedAt ?? null, { timeout: 30_000 }).not.toBeNull();
        } finally {
            await scanner.close();
        }

        await firstGroup.hover();
        await expect(completed.locator('.count')).toHaveCount(0);
        await table.expectCount(9, 10);
        await page.clock.fastForward(5_001);
        await page.unroute(downloads);
        const synced = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/webshop/tickets/private') && response.ok());
        await page.mouse.wheel(0, 1500);
        await synced;
        await expect(completed).toHaveText(/^Voltooid\s*1$/);
        await expect(rows.filter({ hasText: bob.name })).toBeInViewport();
        await expect(rows.filter({ hasText: jane.name })).toHaveCount(0);
        await expect(rows.filter({ hasText: anne.name })).toHaveCount(0);
        await table.expectCount(8, 10);
        await expect(page.getByTestId('offline-icon')).toBeHidden();
    });

    async function prepareHiddenTicket(page: Page, filter: boolean) {
        const organization = await createWebshopOrganization(filter ? 'OrderListChanged' : 'OrderListScan');
        organization.privateMeta.featureFlags = [...organization.privateMeta.featureFlags, 'table-list-view'];
        await enableExcelExportUi(organization);
        const { webshop } = await TestWebshops.create({ organization, ticketType: WebshopTicketType.SingleTicket });
        const [visible, hidden] = await TestOrders.create(webshop, [
            { number: 1, firstName: 'Anne', lastName: 'Janssens', tickets: [{}] },
            { number: 2, firstName: 'Bob', lastName: 'Peeters', status: OrderStatus.Completed, tickets: [{}] },
        ]);
        const admin = await createAdmin(organization);
        admin.firstName = 'Sam';
        await admin.save();
        const second = await page.context().newPage();
        await loginAs({ page: second, user: admin });
        await openWebshopOrders(second, organization, webshop.meta.name);
        const otherRows = second.getByTestId('table-list').getByTestId('table-row');
        await expect(otherRows).toHaveCount(2);
        await otherRows.filter({ hasText: hidden.name }).getByRole('checkbox').click();

        await openWebshopOrders(page, organization, webshop.meta.name);
        const table = new OrdersTable(page);
        const list = page.getByTestId('table-list');
        const rows = list.getByTestId('table-row');
        await expect(rows).toHaveCount(2);
        if (filter) {
            await table.addChoiceFilter('Ticket scanstatus', ['Niet gescand']);
        }
        await page.getByRole('button', { name: 'Weergave', exact: true }).click();
        await page.getByRole('combobox', { name: 'Groeperen op' }).selectOption('status');
        await page.keyboard.press('Escape');
        const completed = list.getByRole('button', { name: /^Voltooid/ });
        await expect(completed).toHaveText(/^Voltooid\s*1$/);
        await completed.click();
        await expect(rows).toHaveText([/Anne Janssens/]);
        await table.clickAction('Selecteer alles');
        const checkbox = rows.getByRole('checkbox');
        await expect(checkbox).toBeChecked();
        if (filter) {
            await checkbox.click();
            await expect(checkbox).not.toBeChecked();
        }
        async function scan() {
            await new TableHelper(second).clickActions(['Wijzig ticketstatus', 'Gescand']);
            await expect.poll(async () => (await Ticket.getByID(hidden.tickets[0].id))?.scannedAt ?? null, { timeout: 30_000 }).not.toBeNull();
            await second.close();
        }
        return { table, hidden, visible, scan, completed, checkbox };
    }

    test('exports a hidden ticket after a scan in a second tab during column selection', async ({ page }) => {
        test.slow();
        const { table, hidden, visible, scan } = await prepareHiddenTicket(page, false);
        await table.clickAction('Exporteer naar Excel');
        const dialog = page.getByTestId('save-view');
        await dialog.getByRole('tab', { name: 'Tickets' }).click();
        await scan();
        const download = page.waitForEvent('download');
        await dialog.getByTestId('save-button').click();
        const workbook = await readWorkbook(await download, test.info().outputPath('scanned-hidden-ticket.xlsx'));
        const { data, headers } = getSheet(workbook, 'Tickets');
        expect(data).toHaveLength(2);
        const scanned = data.find(row => row.includes(hidden.tickets[0].secret))!;
        const untouched = data.find(row => row.includes(visible.tickets[0].secret))!;
        expect(getCell(headers, scanned, 'Gescand op')).toBeInstanceOf(Date);
        expect(getCell(headers, scanned, 'Gescand door')).toBe('Sam');
        expect(getCell(headers, untouched, 'Gescand op')).toBeFalsy();
        expect(getCell(headers, untouched, 'Gescand door')).toBeFalsy();
    });

    test('changes nothing when a scan in a second tab removes the hidden order of the open menu', async ({ page }) => {
        test.slow();
        const { table, hidden, visible, scan, completed, checkbox } = await prepareHiddenTicket(page, true);
        await page.getByTestId('more-button').click();
        const item = (name: string) => page.getByTestId('context-menu-item').filter({ has: page.getByText(name, { exact: true }) });
        await expect(item('Wijzig status')).not.toHaveClass(/\bdisabled\b/);
        await scan();
        await item('Wijzig status').hover();
        await item('Geannuleerd').click();
        await expect(page.getByText('De selectie is ondertussen gewijzigd.')).toBeVisible();
        await table.expectCount(1, 2);
        await expect(completed).toHaveCount(0);
        await expect(checkbox).not.toBeChecked();
        expect((await Order.getByID(visible.order.id))?.status).toBe(OrderStatus.Created);
        expect((await Order.getByID(hidden.order.id))?.status).toBe(OrderStatus.Completed);

        // The only remaining order was excluded.
        await page.getByTestId('more-button').click();
        await expect(item('Wijzig status')).toHaveClass(/\bdisabled\b/);
        await page.keyboard.press('Escape');
        await table.clickAction('Selecteer alles');
        await expect(checkbox).toBeChecked();
    });

    test('keeps the last heading in place across pages while collapsing and expanding', async ({ page }) => {
        test.slow();
        await page.setViewportSize({ width: 1100, height: 680 });
        const organization = await createWebshopOrganization('OrderListPages');
        organization.privateMeta.featureFlags = [...organization.privateMeta.featureFlags, 'table-list-view'];
        await organization.save();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Paged orders ${WorkerData.id}`,
            productCount: 1,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        // The table loads at most 100 records per request.
        for (let number = 1; number <= 109; number++) {
            await new OrderFactory({
                webshop,
                number,
                status: number <= 104 ? OrderStatus.Created : OrderStatus.Completed,
            }).create();
        }
        await loginAs({ page, user: await createAdmin(organization) });
        await openWebshopOrders(page, organization, webshop.meta.name);
        const list = page.getByTestId('table-list');
        await expect(list.getByTestId('table-row').first()).toBeVisible();
        await page.getByRole('button', { name: 'Weergave', exact: true }).click();
        await page.getByRole('combobox', { name: 'Groeperen op' }).selectOption('status');
        await page.keyboard.press('Escape');
        await expect(list.getByRole('button', { name: /^Nieuw/ })).toHaveText(/^Nieuw\s*104$/);
        await list.evaluate((element) => {
            const viewport = element.parentElement!;
            viewport.scrollTop = viewport.scrollHeight;
        });
        const heading = list.getByRole('button', { name: /^Voltooid/ });
        await expect(list).toHaveAttribute('aria-busy', 'false');
        await heading.evaluate(element => element.scrollIntoView({ block: 'center' }));
        await expect(heading).toHaveText(/^Voltooid\s*5$/);
        const position = () => heading.evaluate(element => element.getBoundingClientRect().top);
        const before = await position();
        for (const expanded of ['false', 'true']) {
            await heading.click();
            await expect(heading).toHaveAttribute('aria-expanded', expanded);
            await expect(list).toHaveAttribute('aria-busy', 'false');
            await expect(heading).toHaveText(/^Voltooid\s*5$/);
            await expect.poll(async () => Math.abs(await position() - before)).toBeLessThanOrEqual(1);
        }
    });

    test('exports all filtered orders after unchecking every grouped order but keeps status changes disabled', async ({ page }) => {
        test.slow();
        const organization = await createWebshopOrganization('OrderListExport');
        organization.privateMeta.featureFlags = [...organization.privateMeta.featureFlags, 'table-list-view'];
        await organization.save();
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Grouped export ${WorkerData.id}`,
            productCount: 1,
            paymentMethods: [PaymentMethod.PointOfSale],
        });
        await new OrderFactory({ webshop, firstName: 'Bob', lastName: 'Peeters' }).create();
        await new OrderFactory({ webshop, firstName: 'Jane', lastName: 'Peeters', status: OrderStatus.Completed }).create();
        await new OrderFactory({ webshop, firstName: 'Anne', lastName: 'Janssens' }).create();
        await loginAs({ page, user: await createAdmin(organization) });
        await openWebshopOrders(page, organization, webshop.meta.name);

        const table = new TableHelper(page);
        const list = page.getByTestId('table-list');
        const rows = list.getByTestId('table-row');
        await expect(rows).toHaveCount(3);
        await page.getByRole('button', { name: 'Weergave', exact: true }).click();
        await page.getByRole('combobox', { name: 'Groeperen op' }).selectOption('status');
        await page.keyboard.press('Escape');
        await table.search('Peeters');
        await expect(rows).toHaveText([/Bob Peeters/, /Jane Peeters/]);
        await table.clickAction('Selecteer alles');
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(2);
        const bob = rows.filter({ hasText: 'Bob Peeters' }).getByRole('checkbox');
        await bob.click();
        await rows.filter({ hasText: 'Jane Peeters' }).getByRole('checkbox').click();
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);

        async function expectChangesDisabled() {
            await page.getByTestId('more-button').click();
            const menu = page.locator('.context-menu');
            for (const name of ['Wijzig status', 'Verwijderen']) {
                await expect(menu.getByTestId('context-menu-item').filter({ has: page.getByText(name, { exact: true }) })).toHaveClass(/\bdisabled\b/);
            }
            await page.keyboard.press('Escape');
            await expect(menu).toBeHidden();
        }
        await expectChangesDisabled();
        await expectSelectedOrdersExport(page, table, 'unchecked-orders.xlsx');

        await bob.click();
        await table.search('Jane');
        await expect(rows).toHaveText([/Jane Peeters/]);
        await expectChangesDisabled();
        await table.search('Peeters');
        await expect(bob).toBeChecked();

        await bob.click();
        await table.search('');
        await expect(rows).toHaveCount(3);
        await table.clickAction('Selecteer alles');
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(3);
        await rows.filter({ hasText: 'Anne Janssens' }).getByRole('checkbox').click();
        await table.search('Peeters');
        await expect(rows).toHaveText([/Bob Peeters/, /Jane Peeters/]);
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(2);
        await bob.click();
        await rows.filter({ hasText: 'Jane Peeters' }).getByRole('checkbox').click();
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
        await expectChangesDisabled();
        await expectSelectedOrdersExport(page, table, 'unchecked-orders-hidden-exclusion.xlsx');

        await table.clickAction('Selecteer alles');
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(2);
        await rows.filter({ hasText: 'Jane Peeters' }).getByRole('checkbox').click();
        const completed = list.getByRole('button', { name: /^Voltooid/ });
        await completed.click();
        await expect(completed).toHaveAttribute('aria-expanded', 'false');
        await expect(rows).toHaveText([/Bob Peeters/]);
        await bob.click();
        await expect(bob).not.toBeChecked();
        await expectChangesDisabled();
        await expectSelectedOrdersExport(page, table, 'unchecked-orders-collapsed-exclusion.xlsx');
        await completed.click();
        await expect(rows).toHaveCount(2);
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);

        await table.search('');
        await expect(rows).toHaveCount(3);
        await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
        await expectChangesDisabled();
    });

    test.describe('iPhone', () => {
        const { viewport, userAgent, isMobile, hasTouch } = devices['iPhone 13'];
        test.use({ viewport, userAgent, isMobile, hasTouch });

        test('selects one order through long press and then selects all orders', async ({ page }) => {
            test.slow();
            const organization = await createWebshopOrganization('OrderListPhone');
            organization.privateMeta.featureFlags = [...organization.privateMeta.featureFlags, 'table-list-view'];
            await organization.save();
            const { webshop } = await TestWebshops.create({
                organization,
                name: `Mobile orders ${WorkerData.id}`,
                productCount: 1,
                paymentMethods: [PaymentMethod.PointOfSale],
            });
            await new OrderFactory({ webshop, firstName: 'Bob', lastName: 'Peeters' }).create();
            await new OrderFactory({ webshop, firstName: 'Jane', lastName: 'Janssens' }).create();
            await loginAs({ page, user: await createAdmin(organization) });
            await openWebshopOrders(page, organization, webshop.meta.name);

            const list = page.getByTestId('table-list');
            const rows = list.getByTestId('table-row');
            const jane = rows.filter({ hasText: 'Jane Janssens' });
            const bob = rows.filter({ hasText: 'Bob Peeters' });
            await expect(bob).toBeVisible();
            await expect(jane).toContainText(/#\d+/);
            await page.getByRole('button', { name: 'Weergave', exact: true }).tap();
            const display = page.getByRole('dialog');
            await expect(display.getByRole('heading', { name: 'Weergave' })).toBeVisible();
            await expect(display.getByRole('button', { name: 'Terug' })).toHaveCount(0);
            const number = display.getByRole('listbox').getByRole('option', { name: 'Nummer', exact: true });
            await number.tap();
            await expect(number).toHaveAttribute('aria-checked', 'false');
            await expect(display.getByRole('button', { name: 'Klaar' })).toHaveCount(0);
            await page.touchscreen.tap(10, 10);
            await expect(display).toHaveCount(0);
            await expect(jane).not.toContainText(/#\d+/);
            await expect(page.getByTestId('order-view')).toHaveCount(0);

            await jane.scrollIntoViewIfNeeded();
            await jane.evaluate((target) => {
                const rect = target.getBoundingClientRect();
                const touch = new Touch({ identifier: 1, target, clientX: rect.x + 80, clientY: rect.y + 20 });
                target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch], changedTouches: [touch] }));
            });
            const select = page.locator('.context-menu').getByText('Selecteer', { exact: true });
            await expect(select).toBeVisible();
            await jane.dispatchEvent('touchend');
            await select.tap();
            await expect(jane.getByRole('checkbox')).toBeChecked();
            await expect(bob.getByRole('checkbox')).not.toBeChecked();
            await expectListAlignment(list);
            await page.getByRole('button', { name: 'Selecteer alles', exact: true }).tap();
            await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(2);
            await expect(page.getByTestId('order-view')).toHaveCount(0);
        });
    });
});
