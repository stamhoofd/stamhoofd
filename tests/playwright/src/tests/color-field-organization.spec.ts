// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

test.describe('Color field', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('a typed or pasted color is saved, and can be cleared again', async ({ page, pages }) => {
        const password = 'testAbc123456';
        const email = `color-${WorkerData.id}@example.com`;
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ email, password, organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        await SessionService.createSession(user);
        const savedColor = async () => (await Organization.getByID(organization.id))!.meta.color;

        const colorInput = page.locator('.st-color-input:visible');
        const field = colorInput.getByRole('textbox');
        const save = page.getByTestId('save-button').filter({ visible: true });
        const openSettings = async () => {
            await page.getByText('Instellingen', { exact: true }).filter({ visible: true }).first().click();
            await page.getByText('Personaliseren', { exact: true }).filter({ visible: true }).first().click();
            await expect(field).toBeVisible();
        };

        await pages.dashboard.login({ organizationUri: organization.uri, email, password });
        const dashboardUrl = page.url();
        await openSettings();
        await expect(field).toHaveValue('');

        // Lowercase, and with the # that already stands before the field
        await field.click();
        await page.keyboard.type('#2fa84');
        await expect(field).toHaveValue('2fa84');
        await page.keyboard.type('f');
        await page.keyboard.press('Tab');
        await expect(field).toHaveValue('2FA84F');
        await save.click();
        await expect.poll(savedColor).toBe('#2FA84F');

        await page.goto(dashboardUrl);
        await openSettings();
        await expect(field).toHaveValue('2FA84F');
        await field.selectText();
        // Inserts all characters at once, like a paste
        await page.keyboard.insertText(' #E64398 ');
        await expect(field).toHaveValue('E64398');
        await page.keyboard.press('Tab');
        await save.click();
        await expect.poll(savedColor).toBe('#E64398');

        await page.goto(dashboardUrl);
        await openSettings();
        await colorInput.getByRole('button', { name: 'Kies een kleur' }).click();
        await page.getByRole('button', { name: 'Reset' }).click();
        await page.keyboard.press('Escape');
        await expect(field).toHaveValue('');
        await save.click();
        await expect.poll(savedColor).toBeNull();
    });
});
