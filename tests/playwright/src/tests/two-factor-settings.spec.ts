// test should always be imported first
import { test, setup } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Organization, User } from '@stamhoofd/models';
import { OrganizationFactory, Token, UserFactory } from '@stamhoofd/models';
import { Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';

/**
 * These tests check the entry point in the account settings, which is where a user starts
 * the setup flow themselves. A *forced* enrollment is driven by the backend and covered by
 * login-platform.spec.ts and invite-admin.spec.ts.
 */

const PASSWORD = 'testAbc123456';

function randomEmail(prefix: string) {
    return prefix + '-' + Math.floor(Math.random() * 1_000_000_000) + '@example.com';
}

/**
 * Sign in by setting the token in local storage (same as routing.spec.ts).
 */
async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(
        new TokenStruct(token).encode({ version: Version }),
    );

    const organizationId = user.organizationId;
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.removeItem('platform');
        window.localStorage.removeItem('user-platform');

        if (organizationId) {
            window.localStorage.removeItem('user-' + organizationId);
            window.localStorage.setItem('token-' + organizationId, tokenString);
        } else {
            window.localStorage.setItem('token-platform', tokenString);
        }
    }, { organizationId, tokenString });
}

/**
 * Open the account settings of the signed in user.
 */
async function openAccountSettings(page: Page, url: string) {
    await page.goto(url);
    await page.locator('.account-switcher').click({ timeout: 20_000 });

    const accountView = page.locator('#account-view');
    await expect(accountView).toBeVisible({ timeout: 20_000 });
    return accountView;
}

test.describe('Two-factor authentication settings @two-factor-settings', () => {
    const domain = WorkerData.urls.dashboard;

    let organization: Organization;
    let member: User;

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'platform');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);

        organization = await new OrganizationFactory({}).create();

        member = await new UserFactory({
            organization,
            email: randomEmail('mfa-member'),
            password: PASSWORD,
        }).create();
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('everyone can set up two-factor authentication', async ({ page }) => {
        await loginAs({ page, user: member });
        const accountView = await openAccountSettings(page, domain + '/leden/' + organization.uri);

        // The happy path: the settings view opens and shows what can be added
        await accountView.getByTestId('open-mfa-settings').click();

        const settingsView = page.getByTestId('mfa-settings-view');
        await expect(settingsView).toBeVisible({ timeout: 20_000 });
        await expect(settingsView.getByTestId('add-totp')).toBeVisible();
        await expect(settingsView.getByTestId('add-passkey')).toBeVisible();
    });
});
