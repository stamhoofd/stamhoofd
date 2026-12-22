import type { EncryptionKey, Organization, Token } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import type { EncryptionKeyUnlockData, EncryptionPublicKeys } from '@stamhoofd/structures';
import { Permissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { EncryptionKeyTestHelper as Helper } from '../../../../tests/helpers/EncryptionKeyTestHelper.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { GetEncryptionKeyUnlockDataEndpoint } from './GetEncryptionKeyUnlockDataEndpoint.js';
import { GetEncryptionPublicKeysEndpoint } from './GetEncryptionPublicKeysEndpoint.js';

/**
 * Adversarial counterpart of EncryptionKeysUnlock.test.ts.
 *
 * The public keys decide who can read new data, and the unlock data is what a touch of a
 * security key opens. These tests try to receive more of either than allowed: key material
 * that is not public, pending keys, keys of another organization, or keys of the platform
 * without being an administrator of the platform.
 */

function publicKeys(organization: Organization | null, token?: Token) {
    const request = Request.buildJson('GET', '/encryption-keys/public', Helper.host(organization));
    return testServer.test(
        new GetEncryptionPublicKeysEndpoint(),
        token ? Helper.bearer(request, token) : request,
    );
}

function unlockData(organization: Organization | null, token: Token) {
    return testServer.test(
        new GetEncryptionKeyUnlockDataEndpoint(),
        Helper.bearer(
            Request.buildJson('GET', '/encryption-keys/unlock-data', Helper.host(organization)),
            token,
        ),
    );
}

/**
 * Values of a key that only the unlock data may contain.
 */
function secrets(key: EncryptionKey) {
    return [key.encryptedPrivateKey, key.prfSalt, key.credentialId, key.credentialPublicKey];
}

describe('Encryption keys security: encrypt and unlock', () => {
    beforeEach(Helper.deletePlatformKeys);
    afterEach(Helper.deletePlatformKeys);

    let organization: Organization;
    let other: Organization;
    let ownKey: EncryptionKey;
    let ownPending: EncryptionKey;
    let otherKey: EncryptionKey;
    let platformKey: EncryptionKey;
    let platformPending: EncryptionKey;

    beforeEach(async () => {
        organization = await new OrganizationFactory({}).create();
        other = await new OrganizationFactory({}).create();
        ownKey = await Helper.createKey(organization);
        ownPending = await Helper.createKey(organization, { active: false });
        otherKey = await Helper.createKey(other);
        platformKey = await Helper.createKey(null);
        platformPending = await Helper.createKey(null, { active: false });
    });

    describe('GET /encryption-keys/public', () => {
        test('never contains what unlocks a key, pending keys or keys of another organization', async () => {
            for (const level of [organization, null]) {
                const response = await publicKeys(level);
                const json = JSON.stringify(response.body);

                for (const key of [ownKey, ownPending, otherKey, platformKey, platformPending]) {
                    for (const secret of secrets(key)) {
                        expect(json).not.toContain(secret);
                    }
                }
                for (const key of [ownPending, otherKey, platformPending]) {
                    expect(json).not.toContain(key.id);
                    expect(json).not.toContain(key.publicKey);
                }
            }

            const platform = JSON.stringify((await publicKeys(null)).body);
            expect(platform).not.toContain(ownKey.id);
        });

        test('is the same with or without authentication', async () => {
            const admin = await Helper.admin(other);
            const anonymous = (await publicKeys(organization)).body as EncryptionPublicKeys;
            const authenticated = (await publicKeys(organization, await Helper.freshToken(admin)))
                .body as EncryptionPublicKeys;
            expect(authenticated).toEqual(anonymous);
        });

        test('an organization that only has a pending key cannot encrypt for the platform alone', async () => {
            await ownKey.delete();
            const err = await Helper.captureError(publicKeys(organization));
            expect(err.code).toBe('no_active_encryption_key');
        });
    });

    describe('GET /encryption-keys/unlock-data', () => {
        test('is refused without authentication', async () => {
            const admin = await Helper.admin(organization);
            const token = await Helper.freshToken(admin);
            token.accessToken = '';

            const err = await Helper.captureError(unlockData(organization, token));
            expect(['not_authenticated', 'invalid_access_token']).toContain(err.code);
        });

        test('is refused for a user without permissions', async () => {
            const user = await new UserFactory({ organization }).create();
            const err = await Helper.captureError(
                unlockData(organization, await Helper.freshToken(user)),
            );
            expect(err.code).toBe('permission_denied');
        });

        test('is refused for an administrator of another organization', async () => {
            const admin = await Helper.admin(other);
            const err = await Helper.captureError(
                unlockData(organization, await Helper.freshToken(admin)),
            );
            expect(['permission_denied', 'invalid_access_token']).toContain(err.code);
        });

        test('is refused on the platform level for an administrator of an organization', async () => {
            const admin = await Helper.admin(organization);
            const err = await Helper.captureError(unlockData(null, await Helper.freshToken(admin)));
            expect(['permission_denied', 'invalid_access_token']).toContain(err.code);
        });

        test('an administrator of an organization never receives keys of the platform, pending keys or keys of another organization', async () => {
            for (const level of [
                PermissionLevel.Full,
                PermissionLevel.Write,
                PermissionLevel.Read,
            ]) {
                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level }),
                }).create();
                const response = await unlockData(organization, await Helper.freshToken(user));
                const keys = response.body as EncryptionKeyUnlockData[];
                expect(keys.map((k) => k.id)).toEqual([ownKey.id]);

                const json = JSON.stringify(response.body);
                for (const key of [ownPending, otherKey, platformKey, platformPending]) {
                    expect(json).not.toContain(key.id);
                    expect(json).not.toContain(key.encryptedPrivateKey);
                }
            }
        });

        test('a platform administrator never receives pending keys or keys of another organization', async () => {
            for (const level of [PermissionLevel.Full, PermissionLevel.Read]) {
                const admin = await new UserFactory({
                    globalPermissions: Permissions.create({ level }),
                }).create();
                const token = await Helper.freshToken(admin);

                for (const scope of [organization, null]) {
                    const keys = (await unlockData(scope, token)).body as EncryptionKeyUnlockData[];
                    const ids = keys.map((k) => k.id);
                    expect(ids).toContain(platformKey.id);
                    for (const key of [ownPending, otherKey, platformPending]) {
                        expect(ids).not.toContain(key.id);
                    }
                }

                const platform = (await unlockData(null, token)).body as EncryptionKeyUnlockData[];
                expect(platform.map((k) => k.id)).toEqual([platformKey.id]);
            }
        });

        test('never contains the public key of the credential', async () => {
            const admin = await Helper.admin(null);
            const response = await unlockData(organization, await Helper.freshToken(admin));
            const json = JSON.stringify(response.body);
            for (const key of [ownKey, platformKey]) {
                expect(json).not.toContain(key.credentialPublicKey);
            }
        });
    });
});
