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
import { waitForAnimationEnd, WorkerData } from '../helpers/index.js';

/**
 * On a screen that is wider than a phone but still has the tab bar at the bottom, the 'Meer' button opens a sheet
 * above the button, never a full screen view or a bottom sheet.
 */
test.describe('Navigation sheets on a tablet @navigation-sheets', () => {
    test.use({ viewport: { width: 1000, height: 800 } });

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('the more button opens a sheet above the tab bar', async ({ page }) => {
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

        const moreButton = page.locator('[data-testid="tab-button"][data-tab-id="more"]:visible');
        const sheet = page.locator('.positionable-sheet');
        await moreButton.click();
        await expect(sheet.getByTestId('tab-dropdown-item').first()).toBeVisible();
        await expect(page.getByTestId('bottom-sheet-backdrop')).toHaveCount(0);

        // The sheet lies above the button, within the window
        const sheetView = sheet.locator('.st-view');
        await waitForAnimationEnd(sheetView);
        const sheetBox = (await sheetView.boundingBox())!;
        const buttonBox = (await moreButton.boundingBox())!;
        expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(buttonBox.y);
        expect(sheetBox.y).toBeGreaterThanOrEqual(0);

        await sheet.locator('[data-testid="tab-dropdown-item"][data-tab-id="documents"]').click();
        await expect(sheet).toHaveCount(0);
        await expect(page.getByRole('main').getByRole('heading', { name: 'Documenten' })).toBeVisible();
        await expect(moreButton).toContainClass('selected');
    });
});
