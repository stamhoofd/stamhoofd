// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { FileStorageMocker } from '@stamhoofd/backend/tests/helpers/FileStorageMocker';
import type { User } from '@stamhoofd/models';
import { Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { appToUri, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Formatter } from '@stamhoofd/utility';
import { initMembershipOrganization } from '../init/initMembershipOrganization.js';
import { TableHelper } from '../helpers/page/TableHelper.js';
import { WorkerData } from '../helpers/index.js';

const DAY = 24 * 60 * 60 * 1000;

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));

    await page.addInitScript(({ tokenString }) => {
        window.localStorage.setItem('token-platform', tokenString);
    }, { tokenString });
}

test.describe('Anonymization of an inactive organization (organization mode) @organization-anonymization', () => {
    // Cancelling an anonymization removes the organization from the deletion log in the file storage
    const fileStorage = new FileStorageMocker();
    let membershipOrganization: Organization;

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        membershipOrganization = await initMembershipOrganization();
        fileStorage.start();
    });

    test.afterAll(() => {
        fileStorage.stop();
    });

    async function init({ active }: { active: boolean }) {
        const suffix = Math.random().toString(36).slice(2);
        const organization = await new OrganizationFactory({ name: `Anonimisatie ${suffix}` }).create();
        organization.active = active;
        await organization.save();

        const admin = await new UserFactory({
            email: `anonymization-admin-${suffix}@stamhoofd.be`,
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        return { organization, admin };
    }

    async function openOrganization(page: Page, organization: Organization) {
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('admin')}/verenigingen/allemaal`);
        const table = new TableHelper(page);
        await table.getRow(organization.name).click();
        await expect(page.locator('h1.style-navigation-title', { hasText: organization.name })).toBeVisible();
    }

    async function openEditView(page: Page) {
        await page.locator('button.icon.edit').first().click();
        const saveView = page.getByTestId('save-view').last();
        await expect(saveView).toBeVisible();
        return saveView;
    }

    test('An inactive organization keeps its data until an anonymization date is set', async ({ page }) => {
        const { organization, admin } = await init({ active: false });
        await loginAs({ page, user: admin });
        await openOrganization(page, organization);

        await expect(page.getByTestId('anonymization-not-planned')).toContainText('De gegevens van deze vereniging blijven bewaard.');

        // Only administrators with full access can delete an organization
        await page.getByTestId('view-actions-more').filter({ visible: true }).click();
        await expect(page.getByTestId('context-menu-item-title').filter({ hasText: 'Verwijderen' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('context-menu-item-title')).toHaveCount(0);

        // Plan the anonymization: 30 days from now by default
        const saveView = await openEditView(page);
        await saveView.getByTestId('plan-anonymization').click();
        await expect(saveView.locator('.warning-box')).toContainText('definitief verwijderd');
        await saveView.getByTestId('save-button').click();

        const confirm = page.getByTestId('centered-message');
        await expect(confirm).toContainText('Ben je zeker');
        await confirm.getByTestId('centered-message-button').first().click();

        await expect(page.getByTestId('anonymization-planned')).toBeVisible();

        const saved = (await Organization.getByID(organization.id))!;
        expect(saved.active).toBe(false);
        expect(saved.anonymizeAfter).not.toBeNull();
        const days = (saved.anonymizeAfter!.getTime() - Date.now()) / DAY;
        expect(days).toBeGreaterThan(28.5);
        expect(days).toBeLessThanOrEqual(30);
        await expect(page.getByTestId('anonymization-planned')).toContainText(Formatter.date(saved.anonymizeAfter!, true));

        // Remove the date again
        const editView = await openEditView(page);
        await editView.getByTestId('plan-anonymization').click();
        await editView.getByTestId('save-button').click();

        await expect(page.getByTestId('anonymization-not-planned')).toBeVisible();
        expect((await Organization.getByID(organization.id))!.anonymizeAfter).toBeNull();
    });

    test('The organization that charges the memberships cannot be deleted', async ({ page }) => {
        const { admin } = await init({ active: true });
        await loginAs({ page, user: admin });
        await openOrganization(page, membershipOrganization);

        await expect(page.locator('button.icon.edit').first()).toBeVisible();
        // Deleting is the only action in the menu
        await expect(page.getByTestId('view-actions-more').filter({ visible: true })).toHaveCount(0);
    });

    test('Deactivating an organization does not plan an anonymization, activating it cancels one', async ({ page }) => {
        const { organization, admin } = await init({ active: true });
        await loginAs({ page, user: admin });
        await openOrganization(page, organization);

        const saveView = await openEditView(page);
        await expect(saveView.getByTestId('plan-anonymization')).toBeHidden();
        await saveView.getByText('Actief', { exact: true }).last().click();
        await expect(saveView.getByTestId('plan-anonymization')).toBeVisible();
        await saveView.getByTestId('save-button').click();

        await expect(page.getByTestId('anonymization-not-planned')).toBeVisible();
        let saved = (await Organization.getByID(organization.id))!;
        expect(saved.active).toBe(false);
        expect(saved.anonymizeAfter).toBeNull();

        // An anonymization that was planned is cancelled when the organization is activated again
        saved.anonymizeAfter = new Date(Date.now() + 10 * DAY);
        await saved.save();

        const editView = await openEditView(page);
        await editView.getByText('Actief', { exact: true }).last().click();
        await editView.getByTestId('save-button').click();

        await expect(page.getByTestId('anonymization-not-planned')).toBeHidden();
        await expect.poll(async () => (await Organization.getByID(organization.id))!.active).toBe(true);
        saved = (await Organization.getByID(organization.id))!;
        expect(saved.anonymizeAfter).toBeNull();
    });
});
