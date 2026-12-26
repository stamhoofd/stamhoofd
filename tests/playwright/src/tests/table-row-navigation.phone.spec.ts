// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { GroupService } from '@stamhoofd/backend/services/GroupService';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

/**
 * On a phone a row of a table is pushed on the navigation stack instead of presented in a popup: the view gets a back
 * button, and no previous and next buttons, which take too much room in the navigation bar. The tab bar is hidden from
 * the table onwards, unless the table has no back button.
 */
test.describe('Opening a row of a table on a phone @table-row-navigation', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    test('shows the member with a back button that returns to the table', async ({ page }) => {
        test.setTimeout(90_000);
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const organization = await new OrganizationFactory({
            name: `Row Navigation ${runId}`,
            uri: `row-navigation-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        const group = await new GroupFactory({ organization, name: new TranslatedString('Kapoenen') }).create();
        for (const firstName of ['Lotte', 'Emma', 'Noah']) {
            const member = await new MemberFactory({
                organization,
                details: MemberDetails.create({ firstName, lastName: 'Peeters' }),
                generateData: false,
            }).create();
            await new RegistrationFactory({ member, group }).create();
        }
        await GroupService.refreshOccupancy(group);
        await group.save();
        const user = await new UserFactory({
            email: `row-navigation-${runId}@test.be`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });

        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        const tabBar = page.locator('.st-tab-bar');
        await expect(page.getByTestId('members-menu')).toBeVisible();
        await expect(tabBar).not.toContainClass('hidden');
        await page.getByTestId('members-menu').locator('button.menu-button', { hasText: 'Meer' }).click();
        await page.getByTestId('context-menu-item-title').filter({ hasText: 'Alle leden (alle werkjaren)' }).click();

        const table = page.getByTestId('table');
        await expect(table.getByText('Emma Peeters')).toBeVisible();
        await expect(tabBar).toContainClass('hidden');
        await table.getByText('Emma Peeters').click();

        const memberView = page.locator('.member-segmented-view');
        await expect(memberView.getByTestId('edit-member-button')).toBeVisible();
        // Pushed, not presented: a back button instead of a close button
        await expect(memberView.locator('.st-navigation-bar .button.icon.arrow-back')).toBeVisible();
        await expect(memberView.locator('.st-navigation-bar .button.icon.close')).toHaveCount(0);
        // There is a previous and a next member, but no buttons for them
        await expect(memberView.locator('.st-navigation-bar .button.icon.arrow-up')).toHaveCount(0);
        await expect(memberView.locator('.st-navigation-bar .button.icon.arrow-down')).toHaveCount(0);

        await expect(tabBar).toContainClass('hidden');

        // Editing the member is a button of its own, so the menu does not repeat it
        const menuItems = page.getByTestId('context-menu-item-title');
        await memberView.getByRole('button', { name: 'Meer', exact: true }).click();
        await expect(menuItems.filter({ hasText: 'Bericht sturen' })).toBeVisible();
        await expect(menuItems.filter({ hasText: 'Gegevens bewerken' })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(menuItems).toHaveCount(0);

        await memberView.getByTestId('close-button').click();
        await expect(memberView).toHaveCount(0);
        await expect(table.getByText('Emma Peeters')).toBeVisible();
        await expect(tabBar).toContainClass('hidden');

        await table.locator('.st-navigation-bar .button.icon.arrow-back').click();
        await expect(table).toHaveCount(0);
        await expect(tabBar).not.toContainClass('hidden');
    });

    test('keeps the tab bar on a table that is the first view of a tab', async ({ page }) => {
        test.setTimeout(90_000);
        const admin = await new UserFactory({
            isStamhoofd: true,
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript((tokenString) => {
            window.localStorage.setItem('token-platform', tokenString);
        }, tokenString);
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('admin')}/accounts`);

        const table = page.getByTestId('table');
        const tabBar = page.locator('.st-tab-bar');
        await expect(table.getByText(admin.email)).toBeVisible();
        await expect(tabBar).not.toContainClass('hidden');

        await table.getByRole('button', { name: 'Open ' + admin.email, exact: true }).click();
        await expect(table).toHaveCount(0);
        await expect(tabBar).toContainClass('hidden');

        await page.goBack();
        await expect(table).toBeVisible();
        await expect(tabBar).not.toContainClass('hidden');

        // The table stays alive in the background, but does not hide the tab bar of another tab
        await tabBar.locator('[data-tab-id="organizations"]').click();
        await expect(page.getByRole('heading', { name: 'Verenigingen' })).toBeVisible();
        await expect(table).toHaveCount(0);
        await expect(tabBar).not.toContainClass('hidden');
    });
});
