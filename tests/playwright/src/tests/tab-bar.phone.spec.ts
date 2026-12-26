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
 * Selecting a tab with a finger. On iOS (the WebKit project) the tab bar selects the tab itself when the finger lifts,
 * because it does not let the browser send a click after a touch.
 */
test.describe('Tab bar on a phone @tab-bar', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('selects tabs with a tap and by dragging to another tab', async ({ page }, testInfo) => {
        const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members, STPackageBundle.Webshops] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        const admin = await new UserFactory({
            organization,
            email: `tab-bar-${Math.random().toString(36).slice(2)}@example.com`,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const token = await SessionService.createSession(admin);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);

        const tab = (id: string) => page.locator(`.st-tab-bar [data-tab-id="${id}"]`);
        const heading = (name: string) => page.getByRole('main').getByRole('heading', { name, exact: true });

        await tab('events').tap();
        await expect(tab('events')).toContainClass('selected');
        await expect(heading('Activiteiten')).toBeVisible();

        // The more button opens its sheet once and keeps the current tab
        const backdrop = page.getByTestId('bottom-sheet-backdrop');
        await tab('more').tap();
        await expect(backdrop).toHaveCount(1);
        await expect(tab('events')).toContainClass('selected');
        await backdrop.click({ position: { x: 20, y: 20 } });
        await expect(backdrop).toHaveCount(0);

        // Only the tab bar of iOS selects a tab by dragging. With the mouse, because Playwright cannot drag with a finger:
        // the component tests cover that.
        if (testInfo.project.name === 'phone-webkit') {
            const start = (await tab('events').boundingBox())!;
            const end = (await tab('webshops').boundingBox())!;
            await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
            await page.mouse.down();
            await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 5 });
            await expect(tab('events')).toContainClass('selected');
            await page.mouse.up();
            await expect(tab('webshops')).toContainClass('selected');
            await expect(heading('Webshops')).toBeVisible();
        }
    });
});
