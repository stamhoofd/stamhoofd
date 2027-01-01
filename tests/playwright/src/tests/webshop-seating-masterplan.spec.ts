// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, Ticket, UserFactory, Webshop } from '@stamhoofd/models';
import type { SeatingPlan } from '@stamhoofd/structures';
import { PaymentMethod, Permissions, Product, ProductPrice, ProductType, STPackageBundle, SeatMarkings, SeatingMasterplanElementType, Token as TokenStruct, TranslatedString, Version, WebshopTicketType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WebshopOrderFlow } from '../flows/WebshopOrderFlow.js';
import { FakeFileStorage } from '../helpers/FakeFileStorage.js';
import { createPhoto } from '../helpers/imageEditor.js';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

test.describe('Seating plans with a masterplan @webshop-seating', () => {
    const storage = new FakeFileStorage();
    let organization: Organization;

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        await storage.start();
        organization = await new OrganizationFactory({ packages: [STPackageBundle.Webshops] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        organization.privateMeta.featureFlags = ['seating-masterplan'];
        await organization.save();
    });

    test.afterAll(async () => {
        storage.stop();
        await WorkerData.resetDatabase();
    });

    test.beforeEach(async ({ page }) => {
        await storage.route(page);
        // The panels of the editor need room
        await page.setViewportSize({ width: 1440, height: 900 });
        await logIn(page, organization);
    });

    async function logIn(page: Page, organization: Organization) {
        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), { id: organization.id, token });
    }

    async function openSeatingPlans(page: Page, webshop: Webshop, { uri } = organization) {
        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
        await page.getByTestId('edit-seating-plans-button').click();
    }

    async function getSavedPlan(webshop: Webshop, name: string) {
        return (await Webshop.getByID(webshop.id))!.meta.seatingPlans.find(p => p.name === name)!;
    }

    const planEditor = (page: Page) => page.locator('.edit-seating-plan-view');
    const seatsView = (page: Page) => page.getByTestId('edit-zone-seats-view');
    const seatInputs = (page: Page) => seatsView(page).locator('input[data-seat]');
    const field = (page: Page, testId: string) => page.getByTestId(testId).locator('input').first();

    async function drag(page: Page, from: [number, number], to: [number, number]) {
        const box = (await page.getByTestId('masterplan-stage').boundingBox())!;
        await page.mouse.move(box.x + from[0], box.y + from[1]);
        await page.mouse.down();
        await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 5 });
        await page.mouse.up();
    }

    test('A hall that is built on a masterplan is saved, can be opened again and customers can choose their seats on it', async ({ page, browser }) => {
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Masterplan ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            cartEnabled: false,
            withSeatingPlan: true,
            paymentMethods: [PaymentMethod.PointOfSale],
            buildProducts: () => [Product.create({ name: TranslatedString.create('Friday'), type: ProductType.Ticket, prices: [ProductPrice.create({ price: 0 })] })],
        });
        const nextStep = () => seatsView(page).getByTestId('save-button').click();
        let pictureWidth = 0;

        await openSeatingPlans(page, webshop);
        await page.getByTestId('add-seating-plan-button').click();
        await planEditor(page).locator('input[type="text"]').first().fill('Town hall');
        await page.getByRole('checkbox', { name: 'Friday' }).click();
        await page.getByTestId('open-masterplan-button').click();
        await expect(page.getByTestId('masterplan-stage')).toBeVisible();

        await test.step('A picture to trace', async () => {
            await page.getByTestId('masterplan-image-input').setInputFiles(await createPhoto(page));
            const picture = page.getByTestId('masterplan-stage').locator('image');
            await expect(picture).toHaveCount(1);
            pictureWidth = (await picture.boundingBox())!.width;
        });

        await test.step('Draw a zone and place its seats with the steps', async () => {
            await page.getByTestId('add-zone').click();
            await drag(page, [250, 560], [650, 760]);
            // The name is selected, so it can be typed at once
            await expect(field(page, 'zone-name-input')).toBeFocused();
            await page.keyboard.type('Stalls');
            await page.getByTestId('edit-seats-button').click();
            await page.getByTestId('figure-wider').click();
            await nextStep();

            for (const [testId, value] of [['rows-input', '3'], ['first-count-input', '4'], ['last-count-input', '6']]) {
                await field(page, testId).fill(value);
                await field(page, testId).press('Tab');
            }
            await expect(page.getByTestId('seat-count')).toContainText('15');
            await nextStep();

            await page.getByTestId('separate-starts-checkbox').locator('input').first().click();
            const starts = page.getByTestId('row-starts').locator('input');
            for (const [index, start] of ['11', '20', '30'].entries()) {
                await starts.nth(index).fill(start);
                await starts.nth(index).press('Tab');
            }
            await nextStep();
            await expect(seatInputs(page)).toHaveCount(15);

            // Going back and placing them again starts from the zone as it was drawn
            await seatsView(page).getByRole('button', { name: 'Terug' }).click();
            await starts.nth(0).fill('10');
            await starts.nth(0).press('Tab');
            await nextStep();
            await expect(seatInputs(page).nth(0)).toHaveValue('10');
        });

        await test.step('Select seats with a rectangle that follows the mouse', async () => {
            const [from, to] = await Promise.all([0, 5].map(async (index) => {
                const box = (await seatInputs(page).nth(index).boundingBox())!;
                return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            }));
            await page.mouse.move(from.x, from.y);
            await page.mouse.down();
            await page.mouse.move(to.x, to.y, { steps: 5 });
            const rectangle = (await page.getByTestId('seat-selection-rectangle').boundingBox())!;
            expect(Math.abs(rectangle.x - Math.min(from.x, to.x))).toBeLessThan(2);
            expect(Math.abs(rectangle.y - Math.min(from.y, to.y))).toBeLessThan(2);
            expect(Math.abs(rectangle.width - Math.abs(to.x - from.x))).toBeLessThan(3);
            expect(Math.abs(rectangle.height - Math.abs(to.y - from.y))).toBeLessThan(3);
            await page.mouse.up();
            await expect(page.getByTestId('seat-selection-rectangle')).toHaveCount(0);
            await expect(seatInputs(page).nth(0)).toContainClass('selected');
            await expect(seatInputs(page).nth(5)).toContainClass('selected');
        });

        await test.step('Change single seats', async () => {
            // Tab goes to the next seat, and skips the letters of the rows
            await seatInputs(page).nth(3).dblclick();
            await page.keyboard.type('99');
            await page.keyboard.press('Tab');
            await expect(seatInputs(page).nth(4)).toBeFocused();

            await seatInputs(page).nth(0).click({ button: 'right' });
            await page.getByTestId('context-menu-item-title').filter({ hasText: 'Toegankelijkheid' }).hover();
            await page.getByTestId('context-menu-item-title').filter({ hasText: 'Rolstoelplaats' }).click();
            await nextStep();
            await expect(seatsView(page)).toHaveCount(0);
            await expect(page.getByTestId('zone-seats-summary')).toContainText('15');
        });

        await test.step('An icon and a text that are a part of the drawing', async () => {
            const stage = (await page.getByTestId('masterplan-stage').boundingBox())!;
            await page.getByTestId('add-icon').click();
            await page.getByRole('option', { name: 'Nooduitgang' }).click();
            await expect(page.getByRole('option', { name: 'Nooduitgang' })).toHaveCount(0);
            await page.mouse.click(stage.x + 750, stage.y + 600);
            await expect(page.getByTestId('icon-picker')).toBeVisible();
            await page.getByTestId('scales-checkbox').locator('input').click();
            await page.getByTestId('add-label').click();
            await page.mouse.click(stage.x + 750, stage.y + 700);
            await page.keyboard.type('Bar');
            await page.keyboard.press('Tab');
        });

        await test.step('Show lights', async () => {
            await page.getByTestId('add-show-lights').click();
            await drag(page, [250, 100], [650, 400]);
            await expect(page.getByTestId('masterplan-selection')).toBeVisible();
            // They have no name
            await expect(page.getByTestId('element-label-input')).toHaveCount(0);

            // Dragging from the middle moves the lights, not the picture below them
            const selection = page.getByTestId('masterplan-selection').locator('polygon');
            const picture = page.getByTestId('masterplan-stage').locator('image');
            const getPlaces = async () => ({ lights: (await selection.boundingBox())!.x, picture: (await picture.boundingBox())!.x });
            const before = await getPlaces();
            await drag(page, [450, 300], [510, 330]);
            const after = await getPlaces();
            expect(after.lights - before.lights).toBeGreaterThan(30);
            expect(after.picture).toBeCloseTo(before.picture, 0);
        });

        await test.step('Save', async () => {
            await page.getByTestId('masterplan-done-button').click();
            await expect(page.getByTestId('masterplan-stage')).toHaveCount(0);
            await page.getByTestId('accessibility-policy-dp').locator('textarea').fill('Only for wheelchair users');
            await planEditor(page).getByTestId('save-button').click();
            await expect(planEditor(page)).toHaveCount(0);

            const plan = await getSavedPlan(webshop, 'Town hall');
            expect(plan.sections.map(s => s.name.toString())).toEqual(['Stalls']);
            expect(plan.sections[0].rows.map(r => r.label + ' ' + r.seats.map(s => s.label).join(' '))).toEqual(['A 10 11 12 99', 'B 20 21 22 23 24', 'C 30 31 32 33 34 35']);
            expect(plan.sections[0].rows[0].seats[0].markings).toEqual([SeatMarkings.DisabledPerson]);
            expect(plan.completeMasterplan?.zones.map(z => z.sectionId)).toEqual([plan.sections[0].id]);
            expect(plan.masterplan!.elements.find(e => e.type === SeatingMasterplanElementType.Icon)).toMatchObject({ icon: 'emergency-exit', svg: expect.stringContaining('<path'), scales: true, showDirection: true });
            expect(plan.masterplan!.elements.find(e => e.type === SeatingMasterplanElementType.Text)).toMatchObject({ label: TranslatedString.create('Bar'), fixed: true });
            const lights = plan.masterplan!.elements.find(e => e.type === SeatingMasterplanElementType.ShowLights)!;
            expect(lights).toMatchObject({ color: '#ffc94d', label: TranslatedString.create('') });
            // Drawn as wide as the zone, and 300 pixels high
            expect(lights.width / plan.masterplan!.zones[0].width).toBeCloseTo(1, 1);
            expect(lights.height / lights.width).toBeCloseTo(300 / 400, 1);
            const picture = plan.masterplan!.elements.find(e => e.type === SeatingMasterplanElementType.Image)!;
            expect(picture).toMatchObject({ onlyInEditor: true, image: { source: { server: expect.any(String) } } });
            // The zone was 400 pixels wide, and the picture became larger or smaller together with it
            expect(picture.width / plan.masterplan!.zones[0].width).toBeCloseTo(pictureWidth / 400, 1);
        });

        await test.step('Open it again after a reload', async () => {
            await openSeatingPlans(page, webshop);
            await page.getByTestId('seating-plan-row').filter({ hasText: 'Town hall' }).click();
            await page.getByTestId('open-zone-button').click();
            await expect(page.getByTestId('masterplan-zone-row')).toHaveText(/Stalls\s*15/);
            await expect(page.getByTestId('masterplan-stage').locator('image')).toHaveCount(1);
            await page.getByTestId('edit-seats-button').click();
            await expect(seatInputs(page).nth(3)).toHaveValue('99');
            await nextStep();

            // Opening and closing changes nothing
            await page.getByTestId('masterplan-done-button').click();
            await expect(page.getByTestId('masterplan-stage')).toHaveCount(0);
            await expect(planEditor(page).getByTestId('save-button')).toBeDisabled();
        });

        await test.step('Export it, and import it in another webshop', async () => {
            const { webshop: other } = await TestWebshops.create({ organization, name: `Import ${WorkerData.id}`, ticketType: WebshopTicketType.Tickets, withSeatingPlan: true });
            const download = page.waitForEvent('download');
            await planEditor(page).getByTestId('view-actions-more').click();
            await page.getByText('Exporteer zaalplan', { exact: true }).click();
            const file = await (await download).path();

            await openSeatingPlans(page, other);
            await page.getByTestId('seating-plan-file-input').setInputFiles({ name: 'town-hall.plan', mimeType: 'application/zip', buffer: readFileSync(file) });
            await expect(page.getByTestId('open-zone-button')).toBeVisible();
            await planEditor(page).getByTestId('save-button').click();
            await expect(planEditor(page)).toHaveCount(0);

            const original = await getSavedPlan(webshop, 'Town hall');
            const imported = await getSavedPlan(other, 'Town hall');
            expect(imported.id).not.toBe(original.id);
            const encode = (plan: SeatingPlan) => ({ ...(plan.encode({ version: Version }) as Record<string, unknown>), id: '' });
            expect(encode(imported)).toEqual(encode(original));
        });

        await test.step('A customer chooses the wheelchair seat', async () => {
            const context = await browser.newContext();
            const shop = await context.newPage();
            const flow = new WebshopOrderFlow(shop, { cartEnabled: false });
            await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
            await shop.getByRole('button', { name: 'Kies plaatsen' }).click();
            const view = shop.getByTestId('choose-seats-view');
            await expect(view.getByTestId('seating-masterplan')).toBeVisible();

            const getLight = () => view.getByTestId('show-lights').evaluate((canvas: HTMLCanvasElement) => {
                const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
                return data.reduce((sum, value) => sum + value, 0);
            });
            await expect.poll(getLight).toBeGreaterThan(0);

            // The list is the way in for people that use the keyboard or a screen reader
            await view.getByTestId('seat-list-button').focus();
            await shop.keyboard.press('Enter');
            await view.getByRole('button', { name: 'Rij A, zetel 10' }).click();
            await expect(shop.getByTestId('centered-message')).toContainText('Only for wheelchair users');
            await shop.getByTestId('centered-message-button').first().click();
            await view.getByTestId('seat-list-button').click();
            await expect(view.getByTestId('chosen-seats')).toContainText('10');

            // The optimal occupancy does not move somebody that needs this seat
            await view.getByTestId('confirm-seats-button').click();
            await flow.fillCustomer();
            await flow.confirmPayment();
            await flow.expectTicketsDownloadable();
            const [ticket] = await Ticket.where({ webshopId: webshop.id });
            expect(ticket.seat).toMatchObject({ row: 'A', seat: '10' });

            await flow.openFirstTicketQR();
            await shop.getByRole('button', { name: 'Toon op zaalplan' }).click();
            await expect(shop.getByTestId('seating-masterplan')).toBeVisible();
            await context.close();
        });

        await test.step('The occupancy shows the hall, and a seat opens its order', async () => {
            const dashboard = new DashboardPage(page);
            await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
            await dashboard.openTab(DashboardTab.Webshops);
            await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
            await page.getByTestId('open-seating-button').click();
            const view = page.locator('.webshop-seating-view');
            await expect(view.getByTestId('seating-masterplan')).toBeVisible();
            await expect(view.getByTestId('occupied-legend')).toBeVisible();

            await view.getByTestId('seat-list-button').focus();
            await page.keyboard.press('Enter');
            // The orders can still be loading
            await expect(async () => {
                await view.getByRole('button', { name: 'Rij A, zetel 10' }).click();
                await expect(page.getByTestId('order-view')).toBeVisible({ timeout: 2000 });
            }).toPass();
        });
    });

    test('A hall with tables and without a stage or rows is built, and a customer gets a ticket with only the table and the number', async ({ page, browser }) => {
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Tables ${WorkerData.id}`,
            ticketType: WebshopTicketType.Tickets,
            cartEnabled: false,
            withSeatingPlan: true,
            paymentMethods: [PaymentMethod.PointOfSale],
            buildProducts: () => [Product.create({ name: TranslatedString.create('Dinner'), type: ProductType.Ticket, prices: [ProductPrice.create({ price: 0 })] })],
        });
        const nextStep = () => seatsView(page).getByTestId('save-button').click();
        const addTable = async (name: string, figure: string, count: number, from: [number, number], to: [number, number]) => {
            await page.getByTestId('add-zone').click();
            await drag(page, from, to);
            await expect(field(page, 'zone-name-input')).toBeFocused();
            await page.keyboard.type(name);
            await page.getByTestId('edit-seats-button').click();
            await page.getByTestId('figure-' + figure).click();
            await expect(page.getByTestId('wizard-front')).toHaveCount(0);
            await nextStep();
            await field(page, 'table-count-input').fill(count.toString());
            await field(page, 'table-count-input').press('Tab');
            await nextStep();
            // No letter to choose, because the numbers are enough
            await expect(page.getByTestId('first-row-input')).toHaveCount(0);
            await nextStep();
        };
        const getNumbers = (plan: SeatingPlan) => plan.sections.map(s => [s.name.toString(), ...s.rows.map(r => r.label + ':' + r.seats.map(seat => seat.label).join(' '))]);

        await openSeatingPlans(page, webshop);
        await page.getByTestId('add-seating-plan-button').click();
        await planEditor(page).locator('input[type="text"]').first().fill('Dinner hall');
        await page.getByRole('checkbox', { name: 'Dinner' }).click();
        await page.getByTestId('open-masterplan-button').click();

        await test.step('Remove the stage', async () => {
            const stage = page.getByTestId('masterplan-stage').locator('text.landmark');
            await stage.click();
            await page.keyboard.press('Delete');
            await expect(stage).toHaveCount(0);
        });

        await test.step('A round table, a copy of it and a straight table', async () => {
            await addTable('Table 1', 'round-table', 8, [200, 150], [400, 350]);
            // The first seat is at the top, and the others follow clockwise
            await expect(seatInputs(page)).toHaveCount(8);
            await nextStep();
            await expect(seatsView(page)).toHaveCount(0);
            await expect(page.getByTestId('zone-curve-input')).toHaveCount(0);

            // A round table stays round, and is not too small for its seats when it becomes larger
            await field(page, 'position-width').fill('200');
            await field(page, 'position-width').press('Enter');
            await expect(field(page, 'position-height')).toHaveValue('200');
            await expect(page.getByTestId('toast-box')).not.toContainText('Kleiner kan niet');
            await page.keyboard.press('ControlOrMeta+d');
            await expect(page.getByTestId('masterplan-zone-row')).toHaveCount(2);
            await field(page, 'position-x').fill('600');
            await field(page, 'position-x').press('Enter');
            await page.keyboard.press('Escape');

            await addTable('Head table', 'table', 3, [200, 550], [500, 700]);
            await nextStep();
            await expect(seatsView(page)).toHaveCount(0);
        });

        await test.step('Save', async () => {
            await page.getByTestId('masterplan-done-button').click();
            await expect(page.getByTestId('masterplan-stage')).toHaveCount(0);
            await planEditor(page).getByTestId('save-button').click();
            await expect(planEditor(page)).toHaveCount(0);

            const plan = await getSavedPlan(webshop, 'Dinner hall');
            expect(getNumbers(plan)).toEqual([
                ['Table 1', ':8 7 6 5 4 3 2 1'],
                ['Table 2', ':16 15 14 13 12 11 10 9'],
                ['Head table', ':17 18 19', ':20 21 22'],
            ]);
            expect(plan.masterplan!.elements).toEqual([]);
            expect(plan.masterplan!.zones.map(z => z.hasTable)).toEqual([true, true, true]);
        });

        await test.step('A customer chooses a seat at the second table', async () => {
            const context = await browser.newContext();
            const shop = await context.newPage();
            const flow = new WebshopOrderFlow(shop, { cartEnabled: false });
            await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
            await shop.getByRole('button', { name: 'Kies plaatsen' }).click();
            const view = shop.getByTestId('choose-seats-view');
            await view.getByTestId('seat-list-button').focus();
            await shop.keyboard.press('Enter');
            await view.getByRole('button', { name: 'Zetel 12', exact: true }).click();
            await view.getByTestId('seat-list-button').click();
            await expect(view.getByTestId('chosen-seats')).toContainText('Table 2, zetel 12');
            await view.getByTestId('confirm-seats-button').click();
            await flow.fillCustomer();
            await flow.confirmPayment();
            await flow.expectTicketsDownloadable();
            const [ticket] = await Ticket.where({ webshopId: webshop.id });
            expect(ticket.seat).toMatchObject({ row: '', seat: '12' });
            await flow.openFirstTicketQR();
            const opened = shop.getByTestId('detailed-ticket-view');
            await expect(opened).toContainText(/Table 2\s*Zetel\s*12/);
            await expect(opened).not.toContainText('Rij');
            await context.close();
        });
    });

    test('Without the feature flag only the existing editor is available', async ({ page }) => {
        const other = await new OrganizationFactory({ packages: [STPackageBundle.Webshops] }).create();
        await STPackageService.updateOrganizationPackages(other.id);
        const { webshop } = await TestWebshops.create({ organization: other, name: `Old plan ${WorkerData.id}`, ticketType: WebshopTicketType.Tickets, withSeatingPlan: true });
        await logIn(page, other);

        await openSeatingPlans(page, webshop, other);
        await page.getByTestId('seating-plan-row').click();
        await expect(planEditor(page).locator('input[data-seat]').first()).toBeVisible();
        await expect(page.getByTestId('open-masterplan-button')).toHaveCount(0);
    });

    test('The zone of an existing seating plan is placed on a new masterplan', async ({ page }) => {
        const { webshop } = await TestWebshops.create({ organization, name: `Existing plan ${WorkerData.id}`, ticketType: WebshopTicketType.Tickets, withSeatingPlan: true });
        const before = await getSavedPlan(webshop, 'plan1');

        await openSeatingPlans(page, webshop);
        await page.getByTestId('seating-plan-row').click();
        await page.getByTestId('open-masterplan-button').click();
        await page.getByTestId('unplaced-zone-row').first().click();
        await drag(page, [250, 600], [650, 760]);
        await expect(page.getByTestId('unplaced-zone-row')).toHaveCount(before.sections.length - 1);
        await page.getByTestId('masterplan-done-button').click();
        await expect(page.getByTestId('masterplan-stage')).toHaveCount(0);
        await planEditor(page).getByTestId('save-button').click();
        await expect(planEditor(page)).toHaveCount(0);

        // Orders and tickets refer to the zone, so it has to stay the same one
        const after = await getSavedPlan(webshop, 'plan1');
        expect(after.masterplan?.zones.map(z => z.sectionId)).toEqual([before.sections[0].id]);
        expect(after.seatCount).toBe(before.seatCount);
    });
});
