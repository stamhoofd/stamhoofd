// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { User as UserType } from '@stamhoofd/models';
import { Organization, OrganizationFactory, User, UserFactory } from '@stamhoofd/models';
import { appToUri, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';
import { TableHelper } from '../helpers/page/TableHelper.js';
import { initMembershipOrganization } from '../init/initMembershipOrganization.js';

async function loginAs({ page, user }: { page: Page; user: UserType }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));

    await page.addInitScript(({ tokenString }) => {
        window.localStorage.setItem('token-platform', tokenString);
    }, { tokenString });
}

test.describe('Admins of an organization in the administration portal @organization-admins', () => {
    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        await initMembershipOrganization();
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    for (const { name, viewport } of [
        { name: 'desktop', viewport: { width: 1280, height: 800 } },
        { name: 'phone width', viewport: { width: 400, height: 800 } },
    ]) {
        test(`The admins of the organization can be edited, and the view can be closed (${name})`, async ({ page }) => {
            await page.setViewportSize(viewport);

            const suffix = Math.random().toString(36).slice(2);
            const organization = await new OrganizationFactory({ name: `Beheerders ${suffix}` }).create();
            const platformAdmin = await new UserFactory({
                email: `platform-admin-${suffix}@stamhoofd.be`,
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            await loginAs({ page, user: platformAdmin });

            await page.goto(`${WorkerData.urls.dashboard}/${appToUri('admin')}/verenigingen/allemaal`);
            await new TableHelper(page).getRow(organization.name).click();
            const organizationTitle = page.locator('h1.style-navigation-title', { hasText: organization.name });
            await expect(organizationTitle).toBeVisible();

            await page.locator('.st-list-item').getByText($t('%K5'), { exact: true }).click();
            const adminsView = page.locator('.st-view').filter({ has: page.getByTestId('add-admin-button') });
            await expect(adminsView.getByTestId('close-button')).toBeVisible();

            // Views that are opened from the admins still use the organization
            const saveView = page.getByTestId('save-view').filter({ visible: true });
            const newEmail = `new-admin-${suffix}@stamhoofd.be`;
            await adminsView.getByTestId('add-admin-button').click();
            await saveView.locator('input[autocomplete="given-name"]').fill('Nieuwe');
            await saveView.locator('input[autocomplete="family-name"]').fill(suffix);
            await saveView.getByTestId('email-input').fill(newEmail);
            await saveView.getByTestId('full-access-checkbox').check();
            await saveView.getByTestId('save-button').click();
            await expect(saveView).toHaveCount(0);
            await expect(adminsView.locator('.st-list-item', { hasText: newEmail })).toBeVisible();
            const [created] = await User.where({ email: newEmail });
            expect(created.organizationId).toBe(organization.id);
            expect(created.permissions?.organizationPermissions.get(organization.id)?.level).toBe(PermissionLevel.Full);

            await adminsView.locator('.st-list-item', { hasText: newEmail }).click();
            await saveView.locator('input[autocomplete="given-name"]').fill('Gewijzigde');
            await saveView.getByTestId('save-button').click();
            await expect(saveView).toHaveCount(0);
            await expect(adminsView.locator('.st-list-item', { hasText: `Gewijzigde ${suffix}` })).toBeVisible();
            expect((await User.getByID(created.id))!.firstName).toBe('Gewijzigde');

            // A role is edited in a view that is opened from another view
            await adminsView.locator('.st-list-item', { hasText: $t('%1VS') }).click();
            await saveView.getByRole('button', { name: 'Nieuwe beheerder' }).click();
            const roleName = page.getByPlaceholder($t('%ZF')).filter({ visible: true });
            await roleName.fill('Kampverantwoordelijke');
            await page.getByTestId('save-view').filter({ has: roleName }).getByTestId('save-button').click();
            await expect(roleName).toHaveCount(0);
            await expect(saveView).toContainText('Kampverantwoordelijke');
            await saveView.getByTestId('save-button').click();
            await expect(saveView).toHaveCount(0);
            const saved = (await Organization.getByID(organization.id))!;
            expect(saved.privateMeta.roles.map(role => role.name)).toContain('Kampverantwoordelijke');

            await adminsView.getByTestId('close-button').click();
            await expect(adminsView).toHaveCount(0);
            await expect(organizationTitle).toBeVisible();
        });
    }
});
