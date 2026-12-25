// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory, Webshop } from '@stamhoofd/models';
import type { Image } from '@stamhoofd/structures';
import { Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { FakeFileStorage } from '../helpers/FakeFileStorage.js';
import { createPhoto, getImageEditor } from '../helpers/imageEditor.js';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

function getRatio(image: Image | null | undefined) {
    const resolution = image?.resolutions[0];
    return resolution ? resolution.width / resolution.height : null;
}

test.describe('Cropping the images of a webshop', () => {
    const storage = new FakeFileStorage();
    let organization: Organization;
    let webshop: Webshop;

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        await storage.start();
        organization = await new OrganizationFactory({ packages: [STPackageBundle.Webshops] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        webshop = (await TestWebshops.create({ organization })).webshop;
    });

    test.afterAll(async () => {
        storage.stop();
        await WorkerData.resetDatabase();
    });

    test.beforeEach(async ({ page }) => {
        await storage.route(page);
        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), { id: organization.id, token });
    });

    async function openSettings(page: Page, name: string) {
        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name }).click();
        await page.getByRole('heading', { name, exact: true }).click();
    }

    /** Drags the top edge down to half of the photo of 1200 by 900 pixels, and saves */
    async function cropHalf(page: Page) {
        const editor = getImageEditor(page);
        await expect(editor.frame).toBeVisible();
        const box = (await editor.frame.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
        await page.mouse.up();
        await editor.save.click();
        await expect(editor.view).toHaveCount(0);
    }

    test('a cropped product photo keeps its place between the other photos', async ({ page }) => {
        await openSettings(page, 'Productaanbod');
        await page.getByRole('heading', { name: webshop.products[0].name, exact: true }).click();
        const editor = getImageEditor(page);
        const product = page.locator('.edit-product-box');
        const photos = product.locator('.st-list-item').filter({ has: page.locator('.product-image-preview') });
        for (const count of [1, 2]) {
            await product.locator('.upload-button input[type=file]').setInputFiles(await createPhoto(page));
            await editor.save.click();
            await expect(photos).toHaveCount(count);
            await expect(editor.view).toHaveCount(0);
        }

        await photos.first().getByRole('button', { name: 'Bijsnijden' }).click();
        await cropHalf(page);
        await expect(photos).toHaveCount(2);

        await page.getByTestId('save-view').filter({ has: product }).getByTestId('save-button').click();
        await expect(product).toHaveCount(0);
        await page.getByTestId('save-view').getByTestId('save-button').click();
        await expect.poll(async () => (await Webshop.getByID(webshop.id))!.products[0].images.length).toBe(2);
        const ratios = (await Webshop.getByID(webshop.id))!.products[0].images.map(getRatio);
        expect(ratios[0]).toBeCloseTo(1200 / 450, 1);
        expect(ratios[1]).toBeCloseTo(1200 / 900, 1);
    });

    test('a logo is cropped while uploading, and is still there after a reload', async ({ page }) => {
        await openSettings(page, 'Omslagfoto, beschrijving, kleur, en externe links');
        await page.getByText('Logo van vereniging gebruiken').click();
        await page.locator('.image-input-box input[type=file]').first().setInputFiles(await createPhoto(page));
        await cropHalf(page);
        await page.getByTestId('save-view').getByTestId('save-button').click();
        await expect.poll(async () => getRatio((await Webshop.getByID(webshop.id))!.meta.horizontalLogo)).toBeCloseTo(1200 / 450, 1);
        // Closing the view also navigates, which would abort the reload
        await expect(page.getByTestId('save-view')).toHaveCount(0);

        await openSettings(page, 'Omslagfoto, beschrijving, kleur, en externe links');
        await expect(page.locator('.image-input-box').first().locator('img')).toBeVisible();
        await expect(page.getByTestId('save-view').getByRole('button', { name: 'Bijsnijden' })).toHaveCount(1);
    });

    test('the square logo suggests a square format', async ({ page }) => {
        await openSettings(page, 'Omslagfoto, beschrijving, kleur, en externe links');
        // Already off when the previous test chose a logo for this webshop
        const useOrganizationLogo = page.locator('label').filter({ hasText: 'Logo van vereniging gebruiken' });
        await expect(useOrganizationLogo).toBeVisible();
        if (await useOrganizationLogo.locator('input').isChecked()) {
            await useOrganizationLogo.click();
        }
        const logos = page.locator('.image-input-box input[type=file]');
        await logos.nth(1).setInputFiles(await createPhoto(page));
        const editor = getImageEditor(page);
        await expect(editor.frame).toBeVisible();

        await editor.view.getByRole('button', { name: 'Formaat' }).click();
        const formats = page.getByTestId('context-menu-item-title');
        await expect(formats).toHaveText(['Vierkant']);
        await formats.click();
        await expect.poll(async () => {
            const box = (await editor.frame.boundingBox())!;
            return box.width / box.height;
        }).toBeCloseTo(1, 2);
        await editor.save.click();
        await expect(editor.view).toHaveCount(0);

        await page.getByTestId('save-view').getByTestId('save-button').click();
        await expect.poll(async () => getRatio((await Webshop.getByID(webshop.id))!.meta.squareLogo)).toBeCloseTo(1, 2);
    });
});
