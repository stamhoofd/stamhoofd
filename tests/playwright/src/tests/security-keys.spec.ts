import { setup, test } from '../test-fixtures/base.js';
setup();

import { expect } from '@playwright/test';
import crypto from 'node:crypto';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { MFATestHelper } from '@stamhoofd/backend/tests/helpers';
import { EncryptionKey, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, EncryptionKeyType, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';
import { installVirtualAuthenticator } from '../helpers/installVirtualAuthenticator.js';

/**
 * An organization adds keys only after the platform. Nobody unlocks this key in these tests, so
 * random key material does.
 */
async function createPlatformKey() {
    const random = (length: number) => crypto.randomBytes(length).toString('base64url');
    const key = new EncryptionKey();
    key.organizationId = null;
    key.name = 'Sleutel van het platform';
    key.type = EncryptionKeyType.HardwareKey;
    key.algorithm = 1;
    key.publicKey = random(133);
    key.encryptedPrivateKey = random(200);
    key.prfSalt = random(32);
    key.credentialId = random(32);
    key.credentialPublicKey = random(77);
    key.transports = ['usb'];
    key.rpId = 'localhost';
    key.approvedAt = new Date();
    await key.save();
}

for (const mode of ['organization', 'platform'] as const) {
    test.describe('Security keys for ' + mode + ' @security-keys', () => {
        test.beforeAll(() => {
            TestUtils.setPermanentEnvironment('userMode', mode);
            TestUtils.setPermanentEnvironment('singleOrganization', undefined);
        });

        test.afterAll(async () => {
            await WorkerData.resetDatabase();
        });

        test('a full admin can register the first key and see it after reloading', async ({ page }) => {
            const organization = mode === 'organization' ? await new OrganizationFactory({}).create() : null;
            if (organization) {
                await createPlatformKey();
            }
            const permissions = Permissions.create({ level: PermissionLevel.Full });
            const user = await new UserFactory(organization ? { organization, permissions } : { globalPermissions: permissions }).create();
            await MFATestHelper.addConfirmedTOTP(user);
            const token = await SessionService.createSession(user, { authenticatedAt: new Date() });
            await page.addInitScript(({ key, value }) => {
                window.localStorage.setItem(key, value);
            }, { key: 'token-' + (organization?.id ?? 'platform'), value: JSON.stringify(new TokenStruct(token).encode({ version: Version })) });

            await installVirtualAuthenticator(page, { hasPrf: true });
            const path = organization ? appToUri('dashboard') + '/' + organization.uri : appToUri('admin');
            const url = WorkerData.urls.dashboard + '/' + path + '/instellingen/experimenten';
            await page.goto(url);
            await page.getByTestId('open-security-keys').click();
            await expect(page.getByTestId('no-security-keys')).toBeVisible();
            await page.getByTestId('add-security-key').click();
            await page.getByTestId('security-key-name').fill('Test passkey');
            await page.getByTestId('add-security-key-submit').click();
            await expect(page.getByTestId('security-key-item')).toContainText('Test passkey');
            await page.goto(url);
            await page.getByTestId('open-security-keys').click();
            await expect(page.getByTestId('security-key-item')).toContainText('Test passkey');
            await page.getByTestId('add-security-key').click();
            await expect(page.getByTestId('security-key-approval-not-available')).toBeVisible();
        });
    });
}
