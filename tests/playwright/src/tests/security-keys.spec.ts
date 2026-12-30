import { setup, test } from '../test-fixtures/base.js';
setup();

import { expect } from '@playwright/test';
import crypto from 'node:crypto';
import { EncryptedDataService } from '@stamhoofd/backend/services/EncryptedDataService';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { EncryptedDataKey, EncryptionKey, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, EncryptionKeyType, judicialRecordFeatureFlag, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';
import { installVirtualAuthenticator } from '../helpers/installVirtualAuthenticator.js';

/**
 * An organization adds keys only after the platform. Nobody unlocks this key in these tests, so
 * only its public key has to be valid.
 */
async function createPlatformKey() {
    const random = (length: number) => crypto.randomBytes(length).toString('base64url');
    const key = new EncryptionKey();
    key.organizationId = null;
    key.name = 'Sleutel van het platform';
    key.type = EncryptionKeyType.HardwareKey;
    key.algorithm = 1;
    const point = crypto.createECDH('secp521r1');
    key.publicKey = point.generateKeys().toString('base64url');
    key.encryptedPrivateKey = random(200);
    key.prfSalt = random(32);
    key.credentialId = random(32);
    key.credentialPublicKey = random(77);
    key.transports = ['usb'];
    key.rpId = 'localhost';
    key.approvedAt = new Date();
    await key.save();
}

async function createEncryptedData(organizationId: string | null) {
    const { dataId } = await EncryptedDataService.encrypt({ organizationId, data: new TextEncoder().encode('Test') });
    return dataId;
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

        test('a full admin registers the first key and approves a second one with it', async ({ page }) => {
            const organization = mode === 'organization' ? await new OrganizationFactory({}).create() : null;
            if (organization) {
                organization.privateMeta.featureFlags = [judicialRecordFeatureFlag];
                await organization.save();
            }
            if (organization) {
                await createPlatformKey();
            }
            const permissions = Permissions.create({ level: PermissionLevel.Full });
            const user = await new UserFactory(organization ? { organization, permissions } : { globalPermissions: permissions }).create();
            const token = await SessionService.createSession(user, { authenticatedAt: new Date() });
            await page.addInitScript(({ key, value }) => {
                window.localStorage.setItem(key, value);
            }, { key: 'token-' + (organization?.id ?? 'platform'), value: JSON.stringify(new TokenStruct(token).encode({ version: Version })) });

            const laptop = await installVirtualAuthenticator(page, { hasPrf: true });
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
            await expect(page.getByTestId('single-security-key')).toBeVisible();

            // Existing data, that the second key has to read after it is approved
            const organizationId = organization?.id ?? null;
            await createEncryptedData(organizationId);

            await laptop.setTouched(false);
            const hardwareKey = await installVirtualAuthenticator(page, { hasPrf: true, transport: 'usb' });
            await page.getByTestId('add-security-key').click();
            await page.getByTestId('security-key-name').fill('Reservesleutel');
            await page.getByTestId('add-security-key-submit').click();
            const second = page.getByTestId('security-key-item').filter({ hasText: 'Reservesleutel' });
            await expect(second).toHaveAttribute('data-pending', 'true');
            await expect(page.getByTestId('pending-security-keys')).toBeVisible();

            await hardwareKey.setTouched(false);
            await laptop.setTouched(true);
            await second.getByTestId('approve-security-key').click();
            await page.getByTestId('centered-message').getByRole('button', { name: 'Goedkeuren' }).click();
            await expect(second).toHaveAttribute('data-pending', 'false');
            await expect(page.getByTestId('pending-security-keys')).toHaveCount(0);

            const keys = await EncryptionKey.getForLevel(organizationId);
            expect(keys.map(key => key.isActive)).toEqual([true, true]);
            for (const key of keys) {
                expect(await EncryptedDataKey.select().where('keyId', key.id).count()).toBe(1);
            }
        });
    });
}
