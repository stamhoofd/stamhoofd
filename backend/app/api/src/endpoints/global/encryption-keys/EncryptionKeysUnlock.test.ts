import { decryptItem, encryptItem, unlockPrivateKey } from '@stamhoofd/encryption';
import type { Organization, Token } from '@stamhoofd/models';
import { EncryptedData, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import type { EncryptionKeyUnlockData } from '@stamhoofd/structures';
import {
    EncryptedDataKey,
    EncryptedItemKeys,
    EncryptionPublicKeys,
    Permissions,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';

import { EncryptionKeyTestHelper as Helper } from '../../../../tests/helpers/EncryptionKeyTestHelper.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { ContextInstance } from '../../../helpers/Context.js';
import { EncryptedDataService } from '../../../services/EncryptedDataService.js';
import { GetEncryptionKeyUnlockDataEndpoint } from './GetEncryptionKeyUnlockDataEndpoint.js';
import { GetEncryptionPublicKeysEndpoint } from './GetEncryptionPublicKeysEndpoint.js';

async function getPublicKeys(organization: Organization | null) {
    const response = await testServer.test(
        new GetEncryptionPublicKeysEndpoint(),
        Request.buildJson('GET', '/encryption-keys/public', Helper.host(organization)),
    );
    return response.body as EncryptionPublicKeys;
}

async function getUnlockData(organization: Organization | null, token: Token) {
    const response = await testServer.test(
        new GetEncryptionKeyUnlockDataEndpoint(),
        Helper.bearer(
            Request.buildJson('GET', '/encryption-keys/unlock-data', Helper.host(organization)),
            token,
        ),
    );
    return response.body as EncryptionKeyUnlockData[];
}

describe('Encryption keys: encrypt and unlock', () => {
    async function deletePlatformData() {
        await EncryptedData.delete().where('organizationId', null);
        await Helper.deletePlatformKeys();
    }
    beforeEach(deletePlatformData);
    afterEach(deletePlatformData);

    describe('GET /encryption-keys/public', () => {
        test('an organization encrypts for its active keys and the active keys of the platform', async () => {
            const organization = await new OrganizationFactory({}).create();
            const own = await Helper.createKey(organization);
            await Helper.createKey(organization, { active: false });
            const platform = await Helper.createKey(null);

            const result = await getPublicKeys(organization);
            expect(result).toBeInstanceOf(EncryptionPublicKeys);
            expect(result.organizationId).toBe(organization.id);
            expect(
                result.keys.map((k) => [k.id, k.organizationId, k.algorithm, k.publicKey]),
            ).toEqual([
                [own.id, organization.id, own.algorithm, own.publicKey],
                [platform.id, null, platform.algorithm, platform.publicKey],
            ]);
        });

        test('the platform encrypts for its own active keys', async () => {
            const organization = await new OrganizationFactory({}).create();
            await Helper.createKey(organization);
            const platform = await Helper.createKey(null);

            const result = await getPublicKeys(null);
            expect(result.organizationId).toBeNull();
            expect(result.keys.map((k) => k.id)).toEqual([platform.id]);
        });

        test('fails when the level has no active key of its own', async () => {
            const organization = await new OrganizationFactory({}).create();
            await Helper.createKey(organization, { active: false });
            await Helper.createKey(null);

            expect((await Helper.captureError(getPublicKeys(organization))).code).toBe(
                'no_active_encryption_key',
            );
            await Helper.deletePlatformKeys();
            expect((await Helper.captureError(getPublicKeys(null))).code).toBe(
                'no_active_encryption_key',
            );
        });
    });

    describe('GET /encryption-keys/unlock-data', () => {
        test('an administrator of an organization receives what unlocks the active keys of the organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const own = await Helper.createKey(organization);
            await Helper.createKey(organization, { active: false });
            await Helper.createKey(null);

            for (const level of [PermissionLevel.Full, PermissionLevel.Read]) {
                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level }),
                }).create();
                const result = await getUnlockData(organization, await Helper.freshToken(user));

                expect(result).toHaveLength(1);
                expect(result[0]).toMatchObject({
                    id: own.id,
                    organizationId: organization.id,
                    name: own.name,
                    type: own.type,
                    algorithm: own.algorithm,
                    publicKey: own.publicKey,
                    encryptedPrivateKey: own.encryptedPrivateKey,
                    prfSalt: own.prfSalt,
                    credentialId: own.credentialId,
                    transports: own.transports,
                    rpId: own.rpId,
                });
            }
        });

        test('a platform administrator receives the keys of the platform, and in an organization also those of the organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const own = await Helper.createKey(organization);
            const platform = await Helper.createKey(null);
            await Helper.createKey(null, { active: false });
            const admin = await Helper.admin(null);
            const token = await Helper.freshToken(admin);

            expect((await getUnlockData(null, token)).map((k) => k.id)).toEqual([platform.id]);
            expect((await getUnlockData(organization, token)).map((k) => k.id)).toEqual([
                own.id,
                platform.id,
            ]);
        });

        test('an administrator of a level without keys receives an empty list', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await Helper.admin(organization);
            expect(await getUnlockData(organization, await Helper.freshToken(admin))).toEqual([]);
        });
    });

    describe('round trip, like a browser and a feature do', () => {
        /**
         * The browser encrypts for the public keys, a feature endpoint stores the item and
         * later returns it with the wraps of the administrator. The browser unlocks a key
         * with its PRF output and decrypts.
         */
        test.each([
            { name: 'with the key of the organization', platformAdmin: false },
            { name: 'with a key of the platform', platformAdmin: true },
        ])('data of an organization can be read $name', async ({ platformAdmin }) => {
            const organization = await new OrganizationFactory({}).create();
            const own = await Helper.createUnlockableKey(organization);
            const platform = await Helper.createUnlockableKey(null);
            const holder = platformAdmin ? platform : own;
            const admin = platformAdmin
                ? await Helper.admin(null)
                : await Helper.admin(organization);

            // Browser: encrypt for every public key
            const publicKeys = await getPublicKeys(organization);
            const dataId = uuidv4();
            const { ciphertext, wrappedKeys } = await encryptItem({
                data: new TextEncoder().encode('Medicatie: geen'),
                organizationId: publicKeys.organizationId,
                dataId,
                recipients: publicKeys.keys.map((k) => ({
                    keyId: k.id,
                    algorithm: k.algorithm,
                    publicKey: k.publicKey,
                })),
            });

            // Feature: store the item, then return it with the wraps of the administrator
            await EncryptedDataService.store({
                organizationId: organization.id,
                item: EncryptedItemKeys.create({
                    dataId,
                    organizationId: publicKeys.organizationId,
                    wrappedKeys: wrappedKeys.map((w) => EncryptedDataKey.create(w)),
                }),
            });
            const itemKeys = await ContextInstance.startForUser(admin, organization, async () =>
                (await EncryptedDataService.getItemKeys([dataId])).get(dataId)!,
            );

            // Browser: unlock a key after a touch, and decrypt
            const unlockData = await getUnlockData(organization, await Helper.freshToken(admin));
            const key = unlockData.find((k) => k.id === holder.key.id)!;
            const privateKey = await unlockPrivateKey(
                {
                    keyId: key.id,
                    algorithm: key.algorithm,
                    publicKey: key.publicKey,
                    encryptedPrivateKey: key.encryptedPrivateKey,
                },
                holder.prfOutput,
            );
            const data = await decryptItem({
                ciphertext,
                organizationId: itemKeys.organizationId,
                dataId: itemKeys.dataId,
                wrappedKey: itemKeys.wrappedKeys.find((w) => w.keyId === key.id)!,
                privateKey,
            });
            expect(new TextDecoder().decode(data)).toBe('Medicatie: geen');
        });
    });
});
