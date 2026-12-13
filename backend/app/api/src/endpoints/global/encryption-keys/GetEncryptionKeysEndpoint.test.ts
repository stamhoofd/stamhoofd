import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token } from '@stamhoofd/models';
import { EncryptionKey, EncryptionKeyFactory, OrganizationFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { EncryptionKey as EncryptionKeyStruct } from '@stamhoofd/structures';
import { EncryptionKeyType, Permissions, Version } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';

import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initAdmin } from '../../../../tests/init/initAdmin.js';
import { initPlatformAdmin } from '../../../../tests/init/initPlatformAdmin.js';
import { GetEncryptionKeysEndpoint } from './GetEncryptionKeysEndpoint.js';

describe('Endpoint.GetEncryptionKeys', () => {
    const endpoint = new GetEncryptionKeysEndpoint();

    async function getKeys(organization: Organization | null, token?: Token) {
        const request = Request.buildJson(
            'GET',
            `/v${Version}/encryption-keys`,
            organization ? organization.getApiHost() : STAMHOOFD.domains.api,
        );
        if (token) {
            request.headers.authorization = 'Bearer ' + token.accessToken;
        }
        return (await testServer.test(endpoint, request)).body as EncryptionKeyStruct[];
    }

    afterEach(async () => {
        // The shared reset only runs once per file, and keys of the platform are visible to every test
        await EncryptionKey.delete().where('organizationId', null);
    });

    describe.each(['organization', 'platform'] as const)('userMode %s', (userMode) => {
        // Accounts belong to one organization in organization mode, so their session is unknown elsewhere
        const foreignAccountError =
            userMode === 'platform' ? 'permission_denied' : 'invalid_access_token';

        beforeEach(() => {
            TestUtils.setEnvironment('userMode', userMode);
        });

        test('an organization only lists its own keys, oldest first', async () => {
            const organization = await new OrganizationFactory({}).create();
            const other = await new OrganizationFactory({}).create();
            const { admin, adminToken } = await initAdmin({ organization });

            const passkey = await new EncryptionKeyFactory({
                organization,
                name: 'iCloud',
                type: EncryptionKeyType.Passkey,
                createdAt: new Date(Date.UTC(2026, 5, 2, 10, 30)),
            }).create();
            const hardwareKey = await new EncryptionKeyFactory({
                organization,
                name: 'YubiKey',
                type: EncryptionKeyType.HardwareKey,
                createdBy: admin,
                createdAt: new Date(Date.UTC(2026, 5, 1, 10, 30)),
            }).create();
            await new EncryptionKeyFactory({ organization: other }).create();
            await new EncryptionKeyFactory({}).create();

            const keys = await getKeys(organization, adminToken);

            expect(keys.map((key) => key.encode({ version: Version }))).toEqual([
                {
                    id: hardwareKey.id,
                    name: 'YubiKey',
                    type: EncryptionKeyType.HardwareKey,
                    createdAt: Date.UTC(2026, 5, 1, 10, 30),
                },
                {
                    id: passkey.id,
                    name: 'iCloud',
                    type: EncryptionKeyType.Passkey,
                    createdAt: Date.UTC(2026, 5, 2, 10, 30),
                },
            ]);
        });

        test('an organization without keys gets an empty list', async () => {
            const organization = await new OrganizationFactory({}).create();
            const { adminToken } = await initAdmin({ organization });
            await new EncryptionKeyFactory({}).create();

            expect(await getKeys(organization, adminToken)).toEqual([]);
        });

        test('administrators without full access cannot list the keys of their organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            await new EncryptionKeyFactory({ organization }).create();

            for (const level of [
                PermissionLevel.None,
                PermissionLevel.Read,
                PermissionLevel.Write,
            ]) {
                const { adminToken } = await initAdmin({
                    organization,
                    permissions: Permissions.create({ level }),
                });
                await expect(getKeys(organization, adminToken)).rejects.toThrow(
                    STExpect.simpleError({ code: 'permission_denied' }),
                );
            }
        });

        test('a full administrator of another organization cannot list the keys', async () => {
            const organization = await new OrganizationFactory({}).create();
            const other = await new OrganizationFactory({}).create();
            await new EncryptionKeyFactory({ organization }).create();
            const { adminToken } = await initAdmin({ organization: other });

            await expect(getKeys(organization, adminToken)).rejects.toThrow(
                STExpect.simpleError({ code: foreignAccountError }),
            );
        });

        test('the keys cannot be listed without signing in', async () => {
            const organization = await new OrganizationFactory({}).create();
            await new EncryptionKeyFactory({ organization }).create();
            await new EncryptionKeyFactory({}).create();

            await expect(getKeys(organization)).rejects.toThrow(
                STExpect.simpleError({ code: 'not_authenticated' }),
            );
            await expect(getKeys(null)).rejects.toThrow(
                STExpect.simpleError({ code: 'not_authenticated' }),
            );
        });

        test('an organization administrator cannot list the keys of the platform', async () => {
            const organization = await new OrganizationFactory({}).create();
            const { adminToken } = await initAdmin({ organization });
            await new EncryptionKeyFactory({}).create();

            await expect(getKeys(null, adminToken)).rejects.toThrow(
                STExpect.simpleError({ code: foreignAccountError }),
            );
        });
    });

    describe('platform', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'platform');
        });

        test('a platform administrator only lists the keys of the platform without an organization in scope', async () => {
            const organization = await new OrganizationFactory({}).create();
            const { adminToken } = await initPlatformAdmin();

            const platformKey = await new EncryptionKeyFactory({ name: 'Platform' }).create();
            const organizationKey = await new EncryptionKeyFactory({
                organization,
                name: 'Organization',
            }).create();

            expect((await getKeys(null, adminToken)).map((key) => key.id)).toEqual([
                platformKey.id,
            ]);
            expect((await getKeys(organization, adminToken)).map((key) => key.id)).toEqual([
                organizationKey.id,
            ]);
        });

        test('platform administrators without full access cannot list the keys of the platform', async () => {
            const organization = await new OrganizationFactory({}).create();
            await new EncryptionKeyFactory({}).create();

            // Full access to an organization is not full access to the platform
            const { adminToken } = await initAdmin({ organization });
            await expect(getKeys(null, adminToken)).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );
        });
    });
});
