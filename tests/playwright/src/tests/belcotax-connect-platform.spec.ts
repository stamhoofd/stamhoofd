// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { belcotaxRepresentatives, ssoUserPassword } from '@stamhoofd/cli';
import type { User } from '@stamhoofd/models';
import { BelcotaxConnection, Platform, UserFactory } from '@stamhoofd/models';
import { Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { BelcotaxFeatureFlag } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import nock from 'nock';
import { WorkerData } from '../helpers/index.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    await page.addInitScript(({ tokenString }) => {
        window.localStorage.setItem('token-platform', tokenString);
    }, { tokenString });
}

async function selectTab(page: Page, tabId: string) {
    await expect(page.locator('[data-testid="tab-button"]:visible').first()).toBeVisible();
    const directTab = page.locator(`[data-testid="tab-button"][data-tab-id="${tabId}"]:visible`).first();
    if (await directTab.count() > 0) {
        await directTab.click();
        return;
    }
    await page.locator('[data-testid="tab-button"][data-tab-id="more"]:visible').first().click();
    await page.locator(`[data-testid="tab-dropdown-item"][data-tab-id="${tabId}"]:visible`).first().click();
}

function activePopup(page: Page) {
    return page.locator('div.popup.focused').last();
}

/**
 * Logs in at the Belcotax realm of the e2e SSO server, which stands in for FOD Financiën. Keycloak
 * remembers a consent that was given, so the consent screen is optional.
 */
async function loginAtFod(page: Page, email: string) {
    await page.locator('#username').fill(email);
    await page.locator('#password').fill(ssoUserPassword);
    await page.locator('#kc-login').click();

    const consentScreen = page.getByText('Fiscale fiches indienen bij Belcotax-on-web');
    const settings = page.getByTestId('belcotax-settings-view');
    await expect(consentScreen.or(settings).first()).toBeVisible({ timeout: 15_000 });
    if (await consentScreen.isVisible()) {
        await page.locator('#kc-login').click();
    }
}

// Not used by the organization spec: Keycloak fails when two logins of one user give consent at once
const representative = belcotaxRepresentatives[3];

/**
 * The platform connects its own company, which submits the certificates of associations without a
 * KBO number
 */
test.describe('Belcotax connection of the platform @belcotax-connect-platform', () => {
    let originalFeatureFlags: string[];

    test.beforeAll(async () => {
        // The API of this worker calls Keycloak itself (discovery, tokens, keys). nock, loaded by
        // the mockers of the backend helpers, can't pass those requests through.
        nock.restore();
        TestUtils.setPermanentEnvironment('userMode', 'platform');
        TestUtils.setPermanentEnvironment('BELCOTAX_ENVIRONMENT', 'local');

        const platform = await Platform.getForEditing();
        originalFeatureFlags = platform.config.featureFlags;
        platform.config.featureFlags = [...originalFeatureFlags, BelcotaxFeatureFlag];
        await platform.save();
    });

    test.beforeEach(async ({ page }) => {
        await BelcotaxConnection.delete().where('organizationId', null).delete();

        const admin = await new UserFactory({
            email: `belcotax-platform-${Math.random().toString(36).slice(2)}@example.com`,
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await loginAs({ page, user: admin });
        await page.goto(`${WorkerData.urls.dashboard}/platform`);
        await selectTab(page, 'settings');
        await page.getByTestId('open-belcotax-settings').click();
    });

    test.afterAll(async () => {
        nock.activate();
        TestUtils.setPermanentEnvironment('BELCOTAX_ENVIRONMENT', undefined);
        const platform = await Platform.getForEditing();
        platform.config.featureFlags = originalFeatureFlags;
        await platform.save();
        await WorkerData.resetDatabase();
    });

    test('a legal representative connects the company of the platform', async ({ page }) => {
        await activePopup(page).locator('input').fill('0999.999.031');
        await activePopup(page).getByTestId('belcotax-connect').click();
        await loginAtFod(page, representative.email);

        await expect(page.getByText('De koppeling met Belcotax is gelukt')).toBeVisible({ timeout: 15_000 });
        const company = activePopup(page).getByTestId('belcotax-company');
        await expect(company).toContainText('0999.999.031');
        await expect(company.getByTestId('belcotax-status')).toHaveText('Gekoppeld');
        await expect(company).toContainText('Tom Wouters');

        const connection = await BelcotaxConnection.getFor(null, representative.companyNumber);
        expect(connection?.representativeName).toBe('Tom Wouters');
        expect(connection?.hasAuthProblem).toBe(false);
    });

    test('a login for another company is refused', async ({ page }) => {
        await activePopup(page).locator('input').fill('0663.895.516');
        await activePopup(page).getByTestId('belcotax-connect').click();
        await loginAtFod(page, representative.email);

        const dialog = page.getByTestId('centered-message').last();
        await expect(dialog).toContainText('Koppelen met Belcotax is niet gelukt', { timeout: 15_000 });
        await expect(dialog).toContainText('0999.999.031');
        await dialog.getByRole('button').first().click();

        expect(await BelcotaxConnection.getFor(null, '0663895516')).toBeNull();
    });
});
