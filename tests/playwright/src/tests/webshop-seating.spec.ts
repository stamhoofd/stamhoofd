// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { User } from '@stamhoofd/models';
import { Organization, OrganizationFactory, Token, UserFactory, Webshop } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PaymentMethod, Permissions, Product, ProductPrice, ProductType, STPackageBundle, Token as TokenStruct, TranslatedString, Version, WebshopTicketType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { WebshopOrderFlow } from '../flows/WebshopOrderFlow.js';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { chooseViewAction } from '../helpers/page/chooseViewAction.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    const organizationId = user.organizationId;

    await page.addInitScript(({ organizationId, tokenString }) => {
        if (organizationId) {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        } else {
            window.localStorage.setItem('token-platform', tokenString);
        }
    }, { organizationId, tokenString });
}

test.describe('Webshop seating overview (organization mode) @webshop-seating', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('The seating overview keeps drawing the seats while the webshop is reloaded', async ({ page, browser }) => {
        const organization = await new OrganizationFactory({
            name: `SeatShop${WorkerData.id}`,
            packages: [STPackageBundle.Webshops],
        }).create();

        // Recalculate meta.packages so the public webshop is not rendered as "closed"
        await STPackageService.updateOrganizationPackages(organization.id);
        const refreshed = (await Organization.getByID(organization.id))!;

        const { webshop } = await TestWebshops.create({
            organization: refreshed,
            name: `Seat shop ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            productCount: 1,
            cartEnabled: false,
            withSeatingPlan: true,
            price: 0,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        const seatCount = webshop.meta.seatingPlans[0].sections[0].rows.flatMap(row => row.seats).length;

        // A customer orders two seats, so the seating overview also has an order to load
        const flow = new WebshopOrderFlow(page, { cartEnabled: false });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await flow.addProduct('Product 1', { seats: 2 });
        await flow.goToCheckout();
        await flow.fillCustomer();
        await flow.confirmPayment();
        await flow.expectTicketsDownloadable();

        // The admin opens the seating overview of the webshop
        const admin = await new UserFactory({
            email: `admin-${WorkerData.id}-${Date.now()}@test.be`,
            organization: refreshed,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const adminContext = await browser.newContext();
        const adminPage = await adminContext.newPage();
        await loginAs({ page: adminPage, user: admin });

        const dashboard = new DashboardPage(adminPage);
        await dashboard.openOrganizationDashboard({ organizationUri: refreshed.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await adminPage.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
        await adminPage.getByTestId('open-seating-button').click();

        const seats = adminPage.getByTestId('seat-button');
        await expect(seats.first()).toBeVisible();

        // Loading the orders reloads the webshop in the background, which replaces the rows and seats
        // of the seating plan with newly decoded ones. The seats should keep their size and position.
        await adminPage.waitForTimeout(3000);

        const boxes = await seats.evaluateAll(elements => elements.map((element) => {
            const { width, height, x, y } = element.getBoundingClientRect();
            return { width, height, x, y };
        }));

        expect(boxes.length).toBe(seatCount);

        for (const box of boxes) {
            expect(box.width).toBeGreaterThan(10);
            expect(box.height).toBeGreaterThan(10);
        }

        // No two seats are drawn on top of each other
        const positions = new Set(boxes.map(box => `${box.x}x${box.y}`));
        expect(positions.size).toBe(boxes.length);

        await adminContext.close();
    });

    test('Each ticket in the order overview only shows its own seat', async ({ page }) => {
        const organization = await new OrganizationFactory({
            name: `SeatTickets${WorkerData.id}`,
            packages: [STPackageBundle.Webshops],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        const refreshed = (await Organization.getByID(organization.id))!;

        const { webshop } = await TestWebshops.create({
            organization: refreshed,
            name: `Seat tickets ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            productCount: 1,
            cartEnabled: false,
            withSeatingPlan: true,
            price: 0,
            paymentMethods: [PaymentMethod.PointOfSale],
        });

        const flow = new WebshopOrderFlow(page, { cartEnabled: false });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await flow.addProduct('Product 1', { seats: 2 });
        await flow.goToCheckout();
        await flow.fillCustomer();
        await flow.confirmPayment();
        await flow.expectTicketsDownloadable();
        await flow.expectTicketCount(2);

        for (const ticket of await page.getByTestId('ticket-list-item').all()) {
            await expect(ticket).toContainText('Zetel');
            await expect(ticket).not.toContainText('Plaatsen');
        }
    });

    test.describe('Seating plans in the webshop settings', () => {
        /** A webshop with a ticket that uses the seating plan and a ticket without one, and another webshop to copy from */
        async function openWebshop(page: Page, name: string) {
            const organization = await new OrganizationFactory({
                name: `${name}${WorkerData.id}`,
                packages: [STPackageBundle.Webshops],
            }).create();
            await STPackageService.updateOrganizationPackages(organization.id);
            const refreshed = (await Organization.getByID(organization.id))!;

            const { webshop } = await TestWebshops.create({
                organization: refreshed,
                name: `Seat plans ${WorkerData.id}`,
                ticketType: WebshopTicketType.Tickets,
                withSeatingPlan: true,
                buildProducts: ({ seatingPlanId }) => [
                    Product.create({ name: TranslatedString.create('Friday'), type: ProductType.Ticket, seatingPlanId, prices: [ProductPrice.create({ price: 0 })] }),
                    Product.create({ name: TranslatedString.create('Saturday'), type: ProductType.Ticket, prices: [ProductPrice.create({ price: 0 })] }),
                ],
            });

            const { webshop: otherWebshop } = await TestWebshops.create({
                organization: refreshed,
                name: `Other shop ${WorkerData.id}`,
                ticketType: WebshopTicketType.Tickets,
                withSeatingPlan: true,
            });
            otherWebshop.meta.seatingPlans[0].name = 'Other hall';
            await otherWebshop.save();

            const admin = await new UserFactory({
                email: `admin-${WorkerData.id}-${Date.now()}@test.be`,
                organization: refreshed,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            await loginAs({ page, user: admin });

            const dashboard = new DashboardPage(page);
            await dashboard.openOrganizationDashboard({ organizationUri: refreshed.uri });
            await dashboard.openTab(DashboardTab.Webshops);
            await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();

            return { webshop, otherWebshop };
        }

        async function openSeatingPlans(page: Page, name: string) {
            const webshops = await openWebshop(page, name);
            await page.getByTestId('edit-seating-plans-button').click();
            await expect(page.getByTestId('seating-plan-row')).toHaveCount(1);
            return webshops;
        }

        /** The name of the seating plan of every ticket, as saved in the database */
        async function getSavedPlans(webshop: Webshop) {
            const { meta, products } = (await Webshop.getByID(webshop.id))!;
            return Object.fromEntries(products.map(p => [p.name, meta.seatingPlans.find(plan => plan.id === p.seatingPlanId)?.name ?? null]));
        }

        const editor = (page: Page) => page.locator('.edit-seating-plan-view');
        const nameInput = (page: Page) => editor(page).locator('input[type="text"]').first();
        const invalidFile = { name: 'invalid.plan', mimeType: 'application/octet-stream', buffer: Buffer.from('Not a seating plan') };
        const importError = 'Er is iets misgelopen bij het importeren van het zaalplan';

        test('The occupancy of a seating plan opens the same editor', async ({ page, browser }) => {
            const { webshop } = await openWebshop(page, 'SeatPlansOccupancy');
            const customer = await browser.newContext();
            const flow = new WebshopOrderFlow(await customer.newPage(), { cartEnabled: true });
            await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
            await flow.addProduct('Friday', { seats: 2 });
            await flow.goToCheckout();
            await flow.fillCustomer();
            await flow.confirmPayment();
            await flow.expectTicketsDownloadable();
            await customer.close();

            const ticket = (name: string) => page.getByTestId('seating-plan-ticket').filter({ hasText: name }).locator('label.text');
            const save = () => editor(page).getByTestId('save-button').filter({ visible: true }).click();
            await page.getByTestId('open-seating-button').click();
            const selectedSeats = page.locator('.webshop-seating-view .seat.selected');
            await page.locator('.webshop-seating-view .seat.occupied').first().hover();
            await expect(selectedSeats).toHaveCount(2);

            // Unlinking the ticket that is shown continues with the other ticket, without the highlighted seats
            await page.getByTestId('edit-seating-plan-button').click();
            await ticket('Friday').click();
            await ticket('Saturday').click();
            await save();
            await expect(editor(page)).toHaveCount(0);
            await expect(page.getByTestId('seat-button').first()).toBeVisible();
            await expect(selectedSeats).toHaveCount(0);
            const plans = await getSavedPlans(webshop);
            expect(plans.Friday).toBeNull();
            expect(plans.Saturday).not.toBeNull();

            await page.getByTestId('edit-seating-plan-button').click();
            await ticket('Saturday').click();
            await save();
            await expect(page.getByText('Geen enkel ticket gebruikt een zaalplan')).toBeVisible();
            await expect(page.getByTestId('edit-seating-plan-button')).toHaveCount(0);
        });

        test('Renaming a seating plan and linking a ticket is saved at once', async ({ page }) => {
            const { webshop } = await openSeatingPlans(page, 'SeatPlanLink');

            await page.getByTestId('seating-plan-row').click();
            await nameInput(page).fill('Main hall');
            await page.getByRole('checkbox', { name: 'Saturday' }).click();
            await page.getByTestId('save-button').click();

            await expect(page.getByTestId('seating-plan-row')).toContainText('Main hall');
            await expect(page.getByTestId('seating-plan-row')).toContainText('Friday, Saturday');
            expect(await getSavedPlans(webshop)).toEqual({ Friday: 'Main hall', Saturday: 'Main hall' });
        });

        test('A seating plan copied from another webshop is linked to a ticket in the same save', async ({ page }) => {
            const { webshop, otherWebshop } = await openSeatingPlans(page, 'SeatPlanCopy');

            await chooseViewAction(page, 'Kopieer van andere webshop');
            await page.getByTestId('context-menu-item-title').filter({ hasText: 'Other hall' }).click();
            await page.getByRole('checkbox', { name: 'Saturday' }).click();
            await page.getByTestId('save-button').click();

            await expect(page.getByTestId('seating-plan-row')).toHaveCount(2);
            expect(await getSavedPlans(webshop)).toEqual({ Friday: 'plan1', Saturday: 'Other hall' });

            // It is a copy: changing it does not change the other webshop
            const copy = (await Webshop.getByID(webshop.id))!.meta.seatingPlans.find(plan => plan.name === 'Other hall')!;
            expect(copy.id).not.toBe(otherWebshop.meta.seatingPlans[0].id);
            expect(copy.seatCount).toBe(otherWebshop.meta.seatingPlans[0].seatCount);
        });

        test('The color of a seat category can be chosen and reset', async ({ page }) => {
            const { webshop } = await openSeatingPlans(page, 'SeatPlanColor');
            const getColors = async () => (await Webshop.getByID(webshop.id))!.meta.seatingPlans[0].categories.map(c => c.color);
            const categoryView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: /^(Zetelcategorie toevoegen|Categorie bewerken)$/ }) });
            const colorInput = categoryView.getByRole('textbox', { name: 'Kleur op het zaalplan' });
            const chooseColor = async (color: string) => {
                await colorInput.fill(color);
                // The color is only used after leaving the field
                await colorInput.blur();
                await categoryView.getByTestId('save-button').click();
            };
            const savePlan = async () => {
                await expect(categoryView).toHaveCount(0);
                await editor(page).getByTestId('save-button').click();
                await expect(editor(page)).toHaveCount(0);
            };

            await page.getByTestId('seating-plan-row').click();
            await editor(page).getByRole('heading', { name: 'Nieuwe categorie' }).click();
            await categoryView.locator('input[type="text"]').first().fill('Comfort');
            await chooseColor('#12abcd');
            await savePlan();
            expect(await getColors()).toEqual(['#12ABCD']);

            await page.getByTestId('seating-plan-row').click();
            await editor(page).getByRole('heading', { name: 'Comfort' }).click();
            await expect(colorInput).toHaveValue('12ABCD');
            await chooseColor('');
            await savePlan();
            expect(await getColors()).toEqual([null]);
        });

        test('A new seating plan with an extra zone is linked to a ticket in the same save', async ({ page }) => {
            const { webshop } = await openSeatingPlans(page, 'SeatPlanNew');

            await page.getByTestId('add-seating-plan-button').click();
            await nameInput(page).fill('New hall');
            await page.getByRole('checkbox', { name: 'Saturday' }).click();
            await editor(page).getByRole('button', { name: 'Zone toevoegen' }).click();
            const zoneNames = editor(page).getByPlaceholder('bv. Middenplein');
            await zoneNames.nth(0).fill('Stalls');
            await zoneNames.nth(1).fill('Balcony');
            await page.getByTestId('save-button').click();

            await expect(page.getByTestId('seating-plan-row')).toHaveCount(2);
            expect(await getSavedPlans(webshop)).toEqual({ Friday: 'plan1', Saturday: 'New hall' });
            const created = (await Webshop.getByID(webshop.id))!.meta.seatingPlans.find(plan => plan.name === 'New hall')!;
            expect(created.sections.map(section => section.name.toString())).toEqual(['Stalls', 'Balcony']);
        });

        test('A zone that is removed after saving failed is not saved', async ({ page }) => {
            const { webshop } = await openSeatingPlans(page, 'SeatPlanRetry');

            await page.getByTestId('seating-plan-row').click();
            await editor(page).getByRole('button', { name: 'Zone toevoegen' }).click();
            const zoneNames = editor(page).getByPlaceholder('bv. Middenplein');
            await zoneNames.nth(0).fill('Stalls');
            await zoneNames.nth(1).fill('Balcony');

            const isPatch = (request: { method(): string }) => request.method() === 'PATCH';
            await page.route(`**/webshop/${webshop.id}`, route => isPatch(route.request()) ? route.fulfill({ status: 500, body: '' }) : route.fallback());
            await page.getByTestId('save-button').click();
            await expect(editor(page).locator('.error-box')).toBeVisible();
            await page.unrouteAll();

            await editor(page).locator('h2 button.trash').nth(1).click();
            await page.getByTestId('centered-message').getByRole('button', { name: 'Verwijderen' }).click();
            await expect(zoneNames).toHaveCount(0);
            await page.getByTestId('save-button').click();

            await expect(editor(page)).toHaveCount(0);
            expect((await Webshop.getByID(webshop.id))!.meta.seatingPlans[0].sections).toHaveLength(1);
        });

        test('An exported seating plan can be imported', async ({ page }, testInfo) => {
            const { webshop } = await openSeatingPlans(page, 'SeatPlanImport');
            const input = page.getByTestId('seating-plan-file-input');

            await input.setInputFiles(invalidFile);
            await expect(page.getByText(importError)).toBeVisible();

            await page.getByTestId('seating-plan-row').click();
            // The page below the editor has a menu too
            await expect(nameInput(page)).toBeVisible();
            const downloading = page.waitForEvent('download');
            await chooseViewAction(page, 'Exporteer zaalplan');
            const file = testInfo.outputPath('hall.plan');
            await (await downloading).saveAs(file);
            await editor(page).getByTestId('close-button').click();
            await expect(editor(page)).toHaveCount(0);

            await input.setInputFiles(file);
            await nameInput(page).fill('Imported hall');
            await page.getByRole('checkbox', { name: 'Saturday' }).click();
            await page.getByTestId('save-button').click();

            await expect(page.getByTestId('seating-plan-row')).toHaveCount(2);
            expect(await getSavedPlans(webshop)).toEqual({ Friday: 'plan1', Saturday: 'Imported hall' });
            const plans = (await Webshop.getByID(webshop.id))!.meta.seatingPlans;
            expect(plans[1].seatCount).toBe(plans[0].seatCount);
        });

        test('A ticket can use a seating plan of another webshop, and shows when an import fails', async ({ page }) => {
            const { webshop } = await openWebshop(page, 'SeatPlanTicket');
            const save = () => page.getByTestId('save-button').filter({ visible: true }).last().click();

            await page.getByRole('heading', { name: 'Aanbod tickets en vouchers' }).click();
            await page.getByRole('heading', { name: 'Saturday' }).click();
            await page.getByRole('heading', { name: 'Zetelselectie instellen' }).click();
            await expect(page.getByRole('heading', { name: 'Kies een zaalplan' })).toBeVisible();

            await page.locator('input[type="file"][accept=".plan"]').setInputFiles(invalidFile);
            await expect(page.getByText(importError)).toBeVisible();

            // The toast covers the save button
            await page.getByText(importError).click();
            await expect(page.getByText(importError)).toHaveCount(0);

            await page.getByRole('heading', { name: 'Other hall' }).click();
            await save();
            await expect(page.getByRole('heading', { name: 'Kies een zaalplan' })).toHaveCount(0);
            await save();
            await expect(page.getByTestId('save-view')).toHaveCount(1);
            await save();

            await expect.poll(() => getSavedPlans(webshop)).toEqual({ Friday: 'plan1', Saturday: 'Other hall' });
        });

        test('A seating plan can only be deleted when no ticket uses it', async ({ page }) => {
            const { webshop } = await openSeatingPlans(page, 'SeatPlanDelete');
            const deleteButton = editor(page).locator('.st-navigation-bar button.trash');

            await page.getByTestId('seating-plan-row').click();
            await deleteButton.click();
            await expect(page.getByText('Dit zaalplan wordt nog gebruikt')).toBeVisible();
            expect((await Webshop.getByID(webshop.id))!.meta.seatingPlans).toHaveLength(1);

            await page.getByRole('checkbox', { name: 'Friday' }).click();
            await page.getByTestId('save-button').click();
            await expect(editor(page)).toHaveCount(0);
            expect(await getSavedPlans(webshop)).toEqual({ Friday: null, Saturday: null });

            await page.getByTestId('seating-plan-row').click();
            await deleteButton.click();
            await page.getByTestId('centered-message').getByRole('button', { name: 'Verwijderen' }).click();
            await expect(page.getByTestId('seating-plan-row')).toHaveCount(0);
            expect((await Webshop.getByID(webshop.id))!.meta.seatingPlans).toHaveLength(0);
        });
    });
});
