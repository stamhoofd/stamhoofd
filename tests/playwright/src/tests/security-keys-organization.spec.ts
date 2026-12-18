// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Organization, User } from '@stamhoofd/models';
import { EncryptionKeyFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { appToUri, EncryptionKeyType, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    const organizationId = user.organizationId;
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.setItem('token-' + organizationId, tokenString);
    }, { organizationId, tokenString });
}

/**
 * The security keys live behind the experiments page of the settings.
 */
function experimentsUrl(organization: Organization) {
    return WorkerData.urls.dashboard + '/' + appToUri('dashboard') + '/' + organization.uri + '/instellingen/experimenten';
}

async function openSecurityKeys(page: Page, organization: Organization) {
    await page.goto(experimentsUrl(organization));

    await page.getByTestId('open-security-keys').click({ timeout: 30_000 });
    await expect(page.getByTestId('security-keys-view')).toBeVisible({ timeout: 20_000 });
}

async function createAdmin(organization: Organization, level = PermissionLevel.Full) {
    return await new UserFactory({
        organization,
        email: `security-keys-${Math.random().toString(36).slice(2)}@example.com`,
        permissions: Permissions.create({ level }),
    }).create();
}

test.describe('Security keys @security-keys', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('a full administrator sees that there are no security keys yet', async ({ page }) => {
        const organization = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();
        await new EncryptionKeyFactory({ organization: other, name: 'Sleutel van een andere vereniging' }).create();

        await loginAs({ page, user: await createAdmin(organization) });
        await openSecurityKeys(page, organization);

        const view = page.getByTestId('security-keys-view');
        await expect(view.locator('main h1')).toHaveText('Beveiligingssleutels');
        await expect(view.getByTestId('no-security-keys')).toBeVisible();
        await expect(view.getByTestId('security-key-item')).toHaveCount(0);
    });

    test('a full administrator sees the hardware keys and passkeys of the organization', async ({ page }) => {
        const organization = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();
        await new EncryptionKeyFactory({
            organization,
            name: 'YubiKey van de voorzitter',
            type: EncryptionKeyType.HardwareKey,
            createdAt: new Date(2026, 5, 1, 10, 30),
        }).create();
        await new EncryptionKeyFactory({
            organization,
            name: 'iCloud-sleutelhanger',
            type: EncryptionKeyType.Passkey,
            createdAt: new Date(2026, 5, 2, 10, 30),
        }).create();
        await new EncryptionKeyFactory({ organization: other, name: 'Sleutel van een andere vereniging' }).create();

        await loginAs({ page, user: await createAdmin(organization) });
        await openSecurityKeys(page, organization);

        const items = page.getByTestId('security-keys-view').getByTestId('security-key-item');
        await expect(items).toHaveCount(2);
        await expect(page.getByTestId('no-security-keys')).toBeHidden();

        const hardwareKey = items.nth(0);
        await expect(hardwareKey).toContainText('YubiKey van de voorzitter');
        await expect(hardwareKey).toHaveAttribute('data-type', EncryptionKeyType.HardwareKey);
        await expect(hardwareKey.getByTestId('security-key-type')).toHaveText('Hardwaresleutel');
        await expect(hardwareKey.locator('.icon.security-key')).toBeVisible();

        const passkey = items.nth(1);
        await expect(passkey).toContainText('iCloud-sleutelhanger');
        await expect(passkey).toHaveAttribute('data-type', EncryptionKeyType.Passkey);
        await expect(passkey.getByTestId('security-key-type')).toHaveText('Passkey');
        await expect(passkey.locator('.icon.key')).toBeVisible();
    });

    test('an administrator without full access cannot open the security keys', async ({ page }) => {
        const organization = await new OrganizationFactory({}).create();
        await new EncryptionKeyFactory({ organization }).create();

        await loginAs({ page, user: await createAdmin(organization, PermissionLevel.Write) });
        await page.goto(experimentsUrl(organization));

        // The dashboard is loaded, without the experiments of the settings
        await expect(page.locator('[data-testid="tab-button"]:visible').first()).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId('open-security-keys')).toHaveCount(0);
        await expect(page.getByTestId('security-keys-view')).toHaveCount(0);
    });
});
