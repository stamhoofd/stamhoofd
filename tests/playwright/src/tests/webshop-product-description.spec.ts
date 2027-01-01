// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { Organization, OrganizationFactory, UserFactory, Webshop } from '@stamhoofd/models';
import { Permissions, Product, ProductPrice, RichText, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

test.describe('Webshop product description @webshop-product-description', () => {
    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    test('A description with markup is edited in the dashboard and shown in the webshop', async ({ page }) => {
        const created = await new OrganizationFactory({ name: `Description${WorkerData.id}-${Date.now()}`, packages: [STPackageBundle.Webshops] }).create();
        await STPackageService.updateOrganizationPackages(created.id);
        const organization = (await Organization.getByID(created.id))!;
        const { webshop } = await TestWebshops.create({
            organization,
            name: `Eetfestijn ${WorkerData.id}`,
            buildProducts: () => ['Spaghetti', 'Lasagne'].map(name => Product.create({
                name: TranslatedString.create(name),
                description: TranslatedRichText.create(RichText.create({ text: 'Oude beschrijving' })),
                prices: [ProductPrice.create({ price: 12_00_00 })],
            })),
        });

        const user = await new UserFactory({
            email: `admin-${WorkerData.id}-${Date.now()}@test.be`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), { id: organization.id, token });

        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
        await page.getByRole('heading', { name: 'Productaanbod' }).click();
        await page.locator('.st-list-item').filter({ hasText: 'Spaghetti' }).click();

        const box = page.locator('.edit-product-box');
        const editor = box.locator('.ProseMirror');
        await expect(editor).toHaveText('Oude beschrijving');
        await editor.click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('Met **huisgemaakte saus**');
        await page.keyboard.press('Enter');
        await page.keyboard.type('## Extra');
        await page.keyboard.press('Enter');
        await page.keyboard.type('- Vegetarisch mogelijk');

        await page.locator('.st-view').filter({ has: box }).last().getByTestId('save-button').click();
        await expect(box).toHaveCount(0);

        await page.getByTestId('add-product-button').click();
        await box.locator('input').first().fill('Tiramisu');
        await editor.click();
        await page.keyboard.type('Zonder **alcohol**');
        await page.locator('.st-view').filter({ has: box }).last().getByTestId('save-button').click();
        await expect(box).toHaveCount(0);
        await page.locator('.st-view').last().getByTestId('save-button').click();

        await expect.poll(async () => (await Webshop.getByID(webshop.id))!.products[0].description.html).toContain('<h2>Extra</h2>');
        const saved = (await Webshop.getByID(webshop.id))!;
        expect(saved.products[0].description.html).toContain('<p>Met <strong>huisgemaakte saus</strong></p><h2>Extra</h2><ul><li><p>Vegetarisch mogelijk</p></li></ul>');
        expect(saved.products[2].description.html).toBe('<p>Zonder <strong>alcohol</strong></p>');
        // A product that was not changed keeps its text
        expect(saved.products[1].description).toMatchObject({ html: '', text: 'Oude beschrijving' });

        await page.goto(WorkerData.urls.webshopUri(webshop.uri));
        await page.getByTestId('product-box').filter({ hasText: 'Spaghetti' }).click();
        const item = page.getByTestId('cart-item-view');
        await expect(item.locator('strong')).toHaveText('huisgemaakte saus');
        await expect(item.getByRole('heading', { level: 2, name: 'Extra' })).toBeVisible();
        await expect(item.getByRole('listitem')).toHaveText('Vegetarisch mogelijk');
    });
});
