// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { User } from '@stamhoofd/models';
import { EncryptionKeyFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { appToUri, EncryptionKeyType, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    await page.addInitScript(({ tokenString }) => {
        window.localStorage.setItem('token-platform', tokenString);
    }, { tokenString });
}

function randomEmail() {
    return `security-keys-${Math.random().toString(36).slice(2)}@example.com`;
}

const platformExperimentsUrl = () => WorkerData.urls.dashboard + '/' + appToUri('admin') + '/instellingen/experimenten';

test.describe('Security keys of the platform @security-keys', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'platform');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('a full platform administrator sees the keys of the platform, not those of an organization', async ({ page }) => {
        const organization = await new OrganizationFactory({}).create();
        await new EncryptionKeyFactory({
            name: 'YubiKey van het platform',
            type: EncryptionKeyType.HardwareKey,
            createdAt: new Date(2026, 5, 1, 10, 30),
        }).create();
        await new EncryptionKeyFactory({
            name: 'Passkey van het platform',
            type: EncryptionKeyType.Passkey,
            createdAt: new Date(2026, 5, 2, 10, 30),
        }).create();
        await new EncryptionKeyFactory({ organization, name: 'Sleutel van een vereniging' }).create();

        const admin = await new UserFactory({
            email: randomEmail(),
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await loginAs({ page, user: admin });
        await page.goto(platformExperimentsUrl());

        await page.getByTestId('open-security-keys').click({ timeout: 30_000 });
        const view = page.getByTestId('security-keys-view');
        await expect(view).toBeVisible({ timeout: 20_000 });

        const items = view.getByTestId('security-key-item');
        await expect(items).toHaveCount(2);
        await expect(items.nth(0)).toContainText('YubiKey van het platform');
        await expect(items.nth(0).getByTestId('security-key-type')).toHaveText('Hardwaresleutel');
        await expect(items.nth(1)).toContainText('Passkey van het platform');
        await expect(items.nth(1).getByTestId('security-key-type')).toHaveText('Passkey');
        await expect(view).not.toContainText('Sleutel van een vereniging');
    });

    test('a platform administrator without full access cannot open the security keys', async ({ page }) => {
        const admin = await new UserFactory({
            email: randomEmail(),
            globalPermissions: Permissions.create({ level: PermissionLevel.Write }),
        }).create();

        await loginAs({ page, user: admin });
        await page.goto(platformExperimentsUrl());

        // The admin portal is loaded, without the experiments of the settings
        await expect(page.locator('[data-testid="tab-button"]:visible').first()).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId('open-security-keys')).toHaveCount(0);
        await expect(page.getByTestId('security-keys-view')).toHaveCount(0);
    });

    test('a full administrator of an organization sees the keys of the organization, not those of the platform', async ({ page }) => {
        const organization = await new OrganizationFactory({}).create();
        await new EncryptionKeyFactory({ organization, name: 'Sleutel van de vereniging' }).create();
        await new EncryptionKeyFactory({ name: 'Sleutel van het platform' }).create();

        const admin = await new UserFactory({
            organization,
            email: randomEmail(),
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await loginAs({ page, user: admin });
        await page.goto(WorkerData.urls.dashboard + '/' + appToUri('dashboard') + '/' + organization.uri + '/instellingen/experimenten');

        await page.getByTestId('open-security-keys').click({ timeout: 30_000 });
        const view = page.getByTestId('security-keys-view');
        await expect(view).toBeVisible({ timeout: 20_000 });

        await expect(view.getByTestId('security-key-item')).toHaveCount(1);
        await expect(view).toContainText('Sleutel van de vereniging');
        await expect(view).not.toContainText('Sleutel van het platform');
    });
});
