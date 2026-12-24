// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/services/STPackageService';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

/**
 * On a phone, the 'Meer' button of the tab bar and the organization switcher open a bottom sheet instead of a
 * full screen view.
 */
test.describe('Navigation sheets on a phone @navigation-sheets', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('the more button and the organization switcher open a bottom sheet', async ({ page }) => {
        const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        const admin = await new UserFactory({
            organization,
            email: `navigation-sheets-${Math.random().toString(36).slice(2)}@example.com`,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const token = await SessionService.createSession(admin);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);

        const sheet = page.getByRole('dialog');
        const backdrop = page.getByTestId('bottom-sheet-backdrop');
        const moreButton = page.locator('[data-testid="tab-button"][data-tab-id="more"]:visible');

        // The more button keeps the current tab and lists the other tabs in a bottom sheet
        await moreButton.click();
        await expect(backdrop).toBeVisible();
        await expect(sheet.getByRole('main').getByRole('heading', { name: 'Meer' })).toBeVisible();
        await expect(moreButton).not.toContainClass('selected');

        // Choosing a tab closes the sheet and shows it as the selected tab
        await sheet.locator('[data-testid="tab-dropdown-item"][data-tab-id="documents"]').click();
        await expect(backdrop).toHaveCount(0);
        await expect(page.getByRole('main').getByRole('heading', { name: 'Documenten' })).toBeVisible();
        await expect(moreButton).toContainClass('selected');
        await expect(page).toHaveURL(/\/documents$/);

        // The switcher at the top left of the first tab
        await page.locator('[data-testid="tab-button"]:visible').first().click();
        await page.locator('button.organization-switcher:visible').click();
        await expect(backdrop).toBeVisible();
        await expect(sheet.locator('.organization-app-switcher [data-testid="app-switcher-option"][data-app="dashboard"]')).toBeVisible();

        // A tap next to the sheet closes it
        await backdrop.click({ position: { x: 20, y: 20 } });
        await expect(backdrop).toHaveCount(0);
    });
});
