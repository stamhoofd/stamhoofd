// test should always be imported first
import { test, setup } from '../test-fixtures/platform.js';
setup();

// other imports
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Organization } from '@stamhoofd/models';
import { OrderFactory, OrganizationFactory, WebshopFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Permissions, SeatingPlan, TranslatedString, UserPermissions, WebshopMetaData, WebshopStatus } from '@stamhoofd/structures';
import { TableHelper, WorkerData } from '../helpers/index.js';

/**
 * Navigate to a sub-tab that lives inside the 'Meer' tab group.
 * Steps: click 'Meer' → wait for dropdown → click item by name.
 */
async function navigateToMoreSubTab(page: Page, tabName: string) {
    // Click the 'Meer' group button (the one with arrow-down-small icon)
    const meerButton = page.getByTestId('tab-button').filter({ hasText: 'Meer' });
    await meerButton.waitFor({ timeout: 15000 });
    await meerButton.click();

    // The dropdown opens — click the item with the matching name
    const dropdownItem = page.locator('.st-view').last().getByRole('button', { name: tabName });
    await dropdownItem.waitFor({ timeout: 5000 });
    await dropdownItem.click();
}

test.describe('Webshops admin', () => {
    let organization: Organization;
    let webshopName: string;

    test.beforeAll(async () => {
        // Grant the worker user full platform access so the Webshops tab is visible
        const user = WorkerData.user;
        user.permissions = UserPermissions.create({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        });
        await user.save();

        organization = await new OrganizationFactory({
            name: `TestOrg${WorkerData.id}`,
        }).create();

        webshopName = `Testwebshop ${WorkerData.id}`;

        await new WebshopFactory({
            organizationId: organization.id,
            name: webshopName,
        }).create();
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('zoek webshop op naam', async ({ page }) => {
        // Navigate directly to the platform admin panel
        await page.goto(WorkerData.urls.dashboard + '/platform');

        await navigateToMoreSubTab(page, 'Webshops');

        // type in the search box
        const searchInput = page.locator('input[name="search"]');
        await searchInput.waitFor();
        await searchInput.fill(webshopName);

        // the row should appear in the table
        const table = new TableHelper(page);
        await table.getRow(webshopName).waitFor({ timeout: 10000 });
        await expect(table.getRow(webshopName)).toBeVisible();
    });

    test('open webshop detail view', async ({ page }) => {
        // Navigate directly to the platform admin panel
        await page.goto(WorkerData.urls.dashboard + '/platform');

        await navigateToMoreSubTab(page, 'Webshops');

        // search for the webshop
        const searchInput = page.locator('input[name="search"]');
        await searchInput.waitFor();
        await searchInput.fill(webshopName);

        // click the row to open the detail view
        const table = new TableHelper(page);
        await table.getRow(webshopName).waitFor({ timeout: 10000 });
        await table.getRow(webshopName).click();

        // the detail pane should show the webshop name as h1
        await expect(page.locator('h1.larger').filter({ hasText: webshopName })).toBeVisible({ timeout: 5000 });
    });

    test('@extra webshop url link heeft https:// protocol', async ({ page }) => {
        await page.goto(WorkerData.urls.dashboard + '/platform');
        await navigateToMoreSubTab(page, 'Webshops');

        const searchInput = page.locator('input[name="search"]');
        await searchInput.waitFor();
        await searchInput.fill(webshopName);

        const table = new TableHelper(page);
        await table.getRow(webshopName).waitFor({ timeout: 10000 });
        await table.getRow(webshopName).click();

        await page.locator('h1.larger').filter({ hasText: webshopName }).waitFor({ timeout: 5000 });

        // The 'Webshop openen' link must start with https://
        const webshopLink = page.getByRole('link', { name: 'Webshop openen' });
        await webshopLink.waitFor({ timeout: 5000 });
        const href = await webshopLink.getAttribute('href');
        expect(href).toMatch(/^https:\/\//);
    });

    test('@extra gearchiveerde webshop linkt naar webshops lijst in dashboard', async ({ page }) => {
        // Create an archived webshop
        const archivedWebshopName = `Gearchiveerde webshop ${WorkerData.id}`;
        const archivedWebshop = await new WebshopFactory({
            organizationId: organization.id,
            name: archivedWebshopName,
            meta: WebshopMetaData.patch({ status: WebshopStatus.Archived }),
        }).create();

        // Navigate directly to the archived webshop via URL (deep link).
        // The default filter hides archived webshops from the table, so we
        // use the route system (/{id}) to open it directly.
        await page.goto(WorkerData.urls.dashboard + '/platform/webshops/' + archivedWebshop.id);

        await page.locator('h1.larger').filter({ hasText: archivedWebshopName }).waitFor({ timeout: 10000 });

        // For an archived webshop, 'Bestellingen beheren' must point to /webshops/archief
        // (not to the specific webshop id, which would throw "Webshop not found").
        const ordersLink = page.getByRole('link', { name: 'Bestellingen beheren' });
        await ordersLink.waitFor({ timeout: 5000 });
        const href = await ordersLink.getAttribute('href');
        expect(href).toMatch(/\/webshops\/archief\//);

        // The 'Webshop openen' link must NOT be present for archived webshops
        await expect(page.getByRole('link', { name: 'Webshop openen' })).toHaveCount(0);
    });

    test('@extra standaard filter toont alleen open webshops', async ({ page }) => {
        // Webshops where nobody can order right now, alongside the default open webshop
        const closedName = `Gesloten webshop ${WorkerData.id}`;
        const archivedName = `Gearchiveerd ${WorkerData.id}`;
        const notYetOpenName = `Opent morgen ${WorkerData.id}`;
        const alreadyClosedName = `Sloot gisteren ${WorkerData.id}`;
        const day = 24 * 60 * 60 * 1000;

        await new WebshopFactory({
            organizationId: organization.id,
            name: notYetOpenName,
            meta: WebshopMetaData.patch({ openAt: new Date(Date.now() + day) }),
        }).create();
        await new WebshopFactory({
            organizationId: organization.id,
            name: alreadyClosedName,
            meta: WebshopMetaData.patch({ availableUntil: new Date(Date.now() - day) }),
        }).create();

        await new WebshopFactory({
            organizationId: organization.id,
            name: closedName,
            meta: WebshopMetaData.patch({ status: WebshopStatus.Closed }),
        }).create();
        await new WebshopFactory({
            organizationId: organization.id,
            name: archivedName,
            meta: WebshopMetaData.patch({ status: WebshopStatus.Archived }),
        }).create();

        await page.goto(WorkerData.urls.dashboard + '/platform');
        await navigateToMoreSubTab(page, 'Webshops');

        // Wait for table to load
        const table = new TableHelper(page);
        await table.getRow(webshopName).waitFor({ timeout: 10000 });

        // The open webshop is visible
        await expect(table.getRow(webshopName)).toBeVisible();

        // The other webshops must NOT appear
        await expect(table.getRow(closedName)).toHaveCount(0);
        await expect(table.getRow(archivedName)).toHaveCount(0);
        await expect(table.getRow(notYetOpenName)).toHaveCount(0);
        await expect(table.getRow(alreadyClosedName)).toHaveCount(0);
    });

    test('@extra filter op nu open toont gesloten webshops', async ({ page }) => {
        const closedName = `Gesloten filter test ${WorkerData.id}`;
        const notYetOpenName = `Opent later ${WorkerData.id}`;
        const expiredName = `Verlopen ${WorkerData.id}`;
        await new WebshopFactory({
            organizationId: organization.id,
            name: notYetOpenName,
            meta: WebshopMetaData.patch({ openAt: new Date('2099-03-01T12:00:00Z') }),
        }).create();
        await new WebshopFactory({
            organizationId: organization.id,
            name: expiredName,
            meta: WebshopMetaData.patch({ availableUntil: new Date('2020-03-01T12:00:00Z') }),
        }).create();

        await new WebshopFactory({
            organizationId: organization.id,
            name: closedName,
            meta: WebshopMetaData.patch({ status: WebshopStatus.Closed }),
        }).create();

        await page.goto(WorkerData.urls.dashboard + '/platform');
        await navigateToMoreSubTab(page, 'Webshops');

        // Wait for table to load
        const table = new TableHelper(page);
        await table.getRow(webshopName).waitFor({ timeout: 10000 });

        // Open the filter panel by clicking the 'Filter' button
        await page.locator('button.button.text').filter({ hasText: 'Filter' }).click();

        // Choosing 'Nu open' opens the existing 'Nu open is Ja' filter instead of adding a second one
        await page.locator('.positionable-sheet').getByRole('option', { name: 'Nu open', exact: true }).click();

        // The options appear – deselect 'Ja' and select 'Nee', which changes the filter right away
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name: /Ja$/ }).click();
        await sheet.getByRole('option', { name: /Nee$/ }).click();

        // Escape goes back to the list of filters, a second Escape closes the sheet
        await page.keyboard.press('Escape');
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);

        // The closed webshop should appear
        await table.getRow(closedName).waitFor({ timeout: 10000 });
        await expect(table.getRow(closedName)).toBeVisible();

        // The status column says why a webshop is not open
        await expect(table.getRow(notYetOpenName)).toContainText(/Opent op 1 \S+ 2099/);
        await expect(table.getRow(expiredName)).toContainText(/Gesloten sinds 1 \S+ 2020/);

        // The open webshop should NOT appear (only the webshops that are not open are left)
        await expect(table.getRow(webshopName)).toHaveCount(0);
    });

    test('@extra filter op zaalplan en aantal bestellingen', async ({ page }) => {
        const seatingPlans = [SeatingPlan.create({ name: 'Grote zaal' })];
        const soldName = `Concert ${WorkerData.id}`;
        const unsoldName = `Toneel ${WorkerData.id}`;
        const sold = await new WebshopFactory({
            organizationId: organization.id,
            name: soldName,
            meta: WebshopMetaData.create({ name: TranslatedString.create(soldName), seatingPlans }),
        }).create();
        await new WebshopFactory({
            organizationId: organization.id,
            name: unsoldName,
            meta: WebshopMetaData.create({ name: TranslatedString.create(unsoldName), seatingPlans }),
        }).create();
        await new OrderFactory({ webshop: sold }).create();

        await page.goto(WorkerData.urls.dashboard + '/platform');
        await navigateToMoreSubTab(page, 'Webshops');

        const table = new TableHelper(page);
        await expect(table.getRow(webshopName)).toBeVisible({ timeout: 10000 });

        await page.locator('button.button.text').filter({ hasText: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name: 'Zaalplan', exact: true }).click();
        await sheet.getByRole('option', { name: /Ja$/ }).click();
        await page.keyboard.press('Escape');

        await expect(table.getRow(webshopName)).toHaveCount(0);
        await expect(table.getRow(soldName)).toBeVisible();
        await expect(table.getRow(unsoldName)).toBeVisible();

        await sheet.getByRole('option', { name: 'Aantal bestellingen', exact: true }).click();
        await sheet.getByRole('textbox', { name: 'Aantal bestellingen' }).fill('1');
        await sheet.getByRole('textbox', { name: 'Aantal bestellingen' }).press('Enter');

        await expect(table.getRow(unsoldName)).toHaveCount(0);
        await expect(table.getRow(soldName)).toBeVisible();
    });
});
