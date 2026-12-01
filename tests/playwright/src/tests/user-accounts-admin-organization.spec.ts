// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { User } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TableHelper, WorkerData } from '../helpers/index.js';

function randomEmail(prefix: string) {
    return prefix + '-' + Math.floor(Math.random() * 1_000_000_000) + '@example.com';
}

/**
 * In organization mode every account belongs to one organization, so the accounts overview of the
 * administration portal shows which one.
 */
test.describe('Accounts in the administration portal in organization mode @user-accounts', () => {
    let admin: User;

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);

        admin = await new UserFactory({
            email: randomEmail('accounts-admin'),
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('the organization of an account is shown', async ({ page }) => {
        const organization = await new OrganizationFactory({ name: 'Scouts De Zwaluwen' }).create();
        const user = await new UserFactory({
            organization,
            email: randomEmail('account'),
            firstName: 'Jan',
            lastName: 'Janssens',
        }).create();

        const token = await SessionService.createSession(admin, { authenticatedAt: new Date() });
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ tokenString }) => {
            window.localStorage.setItem('token-platform', tokenString);
        }, { tokenString });

        await page.goto(WorkerData.urls.dashboard + '/platform');
        await page.getByTestId('tab-button').filter({ hasText: 'Meer' }).click({ timeout: 30_000 });
        await page.locator('.st-view').last().getByRole('button', { name: 'Accounts' }).click();

        await page.locator('input[name="search"]').fill(user.email);

        const table = new TableHelper(page);
        await expect(table.getRow(user.email)).toContainText('Scouts De Zwaluwen', { timeout: 10_000 });

        await table.getRow(user.email).click();
        await expect(page.locator('main h1').filter({ hasText: 'Jan Janssens' })).toBeVisible();
        await expect(page.locator('.style-definition-text').filter({ hasText: 'Scouts De Zwaluwen' })).toBeVisible();
    });
});
