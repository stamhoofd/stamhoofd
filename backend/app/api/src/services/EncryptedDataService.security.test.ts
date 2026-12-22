import { encryptItem } from '@stamhoofd/encryption';
import type { EncryptionKey, Organization, User } from '@stamhoofd/models';
import {
    EncryptedData,
    EncryptedDataKey,
    OrganizationFactory,
    UserFactory,
} from '@stamhoofd/models';
import {
    EncryptedDataKey as EncryptedDataKeyStruct,
    EncryptedItemKeys,
    Permissions,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';

import { EncryptionKeyTestHelper as Helper } from '../../tests/helpers/EncryptionKeyTestHelper.js';
import { ContextInstance } from '../helpers/Context.js';
import { EncryptedDataService } from './EncryptedDataService.js';

/**
 * Adversarial counterpart of EncryptedDataService.test.ts.
 *
 * Every test tries to store an item that some active key cannot read, to store or reach an
 * item of another level, or to receive a wrap of a key the user cannot unlock. Each one
 * asserts a rejection, or that nothing more is returned or stored than allowed.
 */

const plainText = new TextEncoder().encode('Allergisch voor noten');

async function encryptFor(
    organizationId: string | null,
    keys: EncryptionKey[],
    options: { dataId?: string } = {},
) {
    const dataId = uuidv4();
    const { wrappedKeys } = await encryptItem({
        data: plainText,
        organizationId,
        dataId,
        recipients: keys.map((key) => ({
            keyId: key.id,
            algorithm: key.algorithm,
            publicKey: key.publicKey,
        })),
    });
    return EncryptedItemKeys.create({
        dataId: options.dataId ?? dataId,
        organizationId,
        wrappedKeys: wrappedKeys.map((wrap) => EncryptedDataKeyStruct.create(wrap)),
    });
}

async function user(
    options: {
        organization?: Organization;
        level?: PermissionLevel;
        platformLevel?: PermissionLevel;
    } = {},
): Promise<User> {
    return await new UserFactory({
        organization: options.organization,
        permissions: options.level ? Permissions.create({ level: options.level }) : undefined,
        globalPermissions: options.platformLevel
            ? Permissions.create({ level: options.platformLevel })
            : undefined,
    }).create();
}

async function storedCount(dataId: string) {
    return {
        items: (await EncryptedData.getByID(dataId)) ? 1 : 0,
        wraps: await EncryptedDataKey.select().where('dataId', dataId).count(),
    };
}

describe('EncryptedDataService security', () => {
    async function deletePlatformData() {
        await EncryptedData.delete().where('organizationId', null);
        await Helper.deletePlatformKeys();
    }
    beforeEach(deletePlatformData);
    afterEach(deletePlatformData);

    let organization: Organization;
    let other: Organization;
    let ownKey: EncryptionKey;
    let otherKey: EncryptionKey;
    let platformKey: EncryptionKey;

    beforeEach(async () => {
        organization = await new OrganizationFactory({}).create();
        other = await new OrganizationFactory({}).create();
        ownKey = await Helper.createKey(organization);
        otherKey = await Helper.createKey(other);
        platformKey = await Helper.createKey(null);
    });

    // -----------------------------------------------------------------------
    // Storing: every active key has exactly one wrap, or nothing is stored
    // -----------------------------------------------------------------------
    describe('store', () => {
        /**
         * The code the item is refused with. Nothing of it may be stored.
         */
        async function refusal(
            item: EncryptedItemKeys,
            organizationId: string | null = organization.id,
        ): Promise<string> {
            const err = await Helper.captureError(
                EncryptedDataService.store({ organizationId, item }),
            );
            const stored = await storedCount(item.dataId);
            if (stored.items !== 0 || stored.wraps !== 0) {
                throw new Error('A refused item was stored');
            }
            return err.code;
        }

        test('an item without the wrap of a key of the platform is refused', async () => {
            expect(await refusal(await encryptFor(organization.id, [ownKey]))).toBe(
                'encryption_keys_changed',
            );
        });

        test('an item without the wrap of a key of the organization is refused', async () => {
            expect(await refusal(await encryptFor(organization.id, [platformKey]))).toBe(
                'encryption_keys_changed',
            );
        });

        test('an item with a wrap for a pending key is refused', async () => {
            const pending = await Helper.createKey(organization, { active: false });
            expect(
                await refusal(await encryptFor(organization.id, [ownKey, platformKey, pending])),
            ).toBe('encryption_keys_changed');
        });

        test('an item with a wrap for a key of another organization is refused', async () => {
            expect(
                await refusal(await encryptFor(organization.id, [ownKey, platformKey, otherKey])),
            ).toBe('encryption_keys_changed');
        });

        test('an item with a wrap for a key of another organization instead of its own is refused', async () => {
            expect(await refusal(await encryptFor(organization.id, [otherKey, platformKey]))).toBe(
                'encryption_keys_changed',
            );
        });

        test('an item with a wrap for an unknown key is refused', async () => {
            const item = await encryptFor(organization.id, [ownKey, platformKey]);
            item.wrappedKeys[1].keyId = uuidv4();
            expect(await refusal(item)).toBe('encryption_keys_changed');
        });

        test('an item with two wraps for the same key is refused', async () => {
            const item = await encryptFor(organization.id, [ownKey, platformKey]);
            item.wrappedKeys.push(item.wrappedKeys[0]);
            expect(await refusal(item)).toBe('invalid_encrypted_item');
        });

        test('a wrap with another algorithm than its key is refused', async () => {
            const item = await encryptFor(organization.id, [ownKey, platformKey]);
            item.wrappedKeys[0].algorithm = 2;
            expect(await refusal(item)).toBe('invalid_encrypted_item');
        });

        test.each(['', 'not base64url!', 'a'.repeat(10_001)])(
            'a malformed wrapped key is refused (%#)',
            async (wrappedKey) => {
                const item = await encryptFor(organization.id, [ownKey, platformKey]);
                item.wrappedKeys[0].wrappedKey = wrappedKey;
                expect(await refusal(item)).toBe('invalid_encrypted_item');
            },
        );

        test.each(['', 'not-a-uuid', uuidv4().toUpperCase(), ' ' + uuidv4()])(
            'a data id that is not a lowercase UUID is refused (%#)',
            async (dataId) => {
                const item = await encryptFor(organization.id, [ownKey, platformKey], { dataId });
                expect(await refusal(item)).toBe('invalid_encrypted_item');
            },
        );

        test('an item that was encrypted for another organization is refused', async () => {
            const item = await encryptFor(other.id, [ownKey, platformKey]);
            expect(await refusal(item)).toBe('invalid_encrypted_item');
        });

        test('an item of an organization that was encrypted as data of the platform is refused', async () => {
            const item = await encryptFor(null, [ownKey, platformKey]);
            expect(await refusal(item)).toBe('invalid_encrypted_item');
        });

        test('data of the platform with a wrap for a key of an organization is refused', async () => {
            const item = await encryptFor(null, [platformKey, ownKey]);
            expect(await refusal(item, null)).toBe('encryption_keys_changed');
        });

        test('an existing item cannot be replaced, also not from another organization', async () => {
            const original = await encryptFor(organization.id, [ownKey, platformKey]);
            await EncryptedDataService.store({ organizationId: organization.id, item: original });
            const before = await EncryptedDataKey.select().where('dataId', original.dataId).fetch();

            for (const [organizationId, keys] of [
                [organization.id, [ownKey, platformKey]],
                [other.id, [otherKey, platformKey]],
            ] as const) {
                const item = await encryptFor(organizationId, [...keys], {
                    dataId: original.dataId,
                });
                const err = await Helper.captureError(
                    EncryptedDataService.store({ organizationId, item }),
                );
                expect(err.code).toBe('encrypted_data_exists');
            }

            const after = await EncryptedDataKey.select().where('dataId', original.dataId).fetch();
            expect(after.map((w) => [w.keyId, w.wrappedKey]).sort()).toEqual(
                before.map((w) => [w.keyId, w.wrappedKey]).sort(),
            );
            expect((await EncryptedData.getByID(original.dataId))?.organizationId).toBe(
                organization.id,
            );
        });

        test('within the scope of an organization, data of another organization or of the platform cannot be stored', async () => {
            const admin = await Helper.admin(organization);

            for (const [organizationId, keys] of [
                [other.id, [otherKey, platformKey]],
                [null, [platformKey]],
            ] as const) {
                const item = await encryptFor(organizationId, [...keys]);
                const err = await Helper.captureError(
                    ContextInstance.startForUser(
                        admin,
                        organization,
                        async () => await EncryptedDataService.store({ organizationId, item }),
                    ),
                );
                expect(err.code).toBe('permission_denied');
                expect(await storedCount(item.dataId)).toEqual({ items: 0, wraps: 0 });

                const encryptErr = await Helper.captureError(
                    ContextInstance.startForUser(
                        admin,
                        organization,
                        async () =>
                            await EncryptedDataService.encrypt({ organizationId, data: plainText }),
                    ),
                );
                expect(encryptErr.code).toBe('permission_denied');
            }
        });
    });

    // -----------------------------------------------------------------------
    // Reading: only items of the scope, and only wraps the user can unlock
    // -----------------------------------------------------------------------
    describe('getItemKeys', () => {
        let organizationItem: string;
        let otherItem: string;
        let platformItem: string;

        beforeEach(async () => {
            organizationItem = (
                await EncryptedDataService.encrypt({
                    organizationId: organization.id,
                    data: plainText,
                })
            ).dataId;
            otherItem = (
                await EncryptedDataService.encrypt({ organizationId: other.id, data: plainText })
            ).dataId;
            platformItem = (
                await EncryptedDataService.encrypt({ organizationId: null, data: plainText })
            ).dataId;
        });

        async function keyIdsFor(u: User, scope: Organization | null, dataId: string) {
            const result = await ContextInstance.startForUser(
                u,
                scope,
                async () => await EncryptedDataService.getItemKeys([dataId]),
            );
            return result.get(dataId)!.wrappedKeys.map((w) => w.keyId);
        }

        test('an administrator of the organization never receives the wraps of the keys of the platform', async () => {
            for (const level of [
                PermissionLevel.Full,
                PermissionLevel.Write,
                PermissionLevel.Read,
            ]) {
                const admin = await user({ organization, level });
                expect(await keyIdsFor(admin, organization, organizationItem)).toEqual([ownKey.id]);
            }
        });

        test('a platform administrator in the scope of the organization receives the wraps of both levels', async () => {
            const admin = await user({ platformLevel: PermissionLevel.Full });
            expect(await keyIdsFor(admin, organization, organizationItem)).toEqual([
                ownKey.id,
                platformKey.id,
            ]);
        });

        test('a platform administrator outside an organization scope only receives the wraps of the platform', async () => {
            const admin = await user({ platformLevel: PermissionLevel.Full });
            expect(await keyIdsFor(admin, null, organizationItem)).toEqual([platformKey.id]);
            expect(await keyIdsFor(admin, null, platformItem)).toEqual([platformKey.id]);
        });

        test('somebody who is no administrator receives no wraps', async () => {
            const member = await user({ organization });
            expect(await keyIdsFor(member, organization, organizationItem)).toEqual([]);
        });

        test('within the scope of an organization, an item of another organization or of the platform is not found', async () => {
            const platformAdmin = await user({ platformLevel: PermissionLevel.Full });
            const otherAdmin = await Helper.admin(other);

            for (const [admin, scope] of [
                [platformAdmin, organization],
                [otherAdmin, other],
            ] as const) {
                const foreign = scope.id === organization.id ? otherItem : organizationItem;
                const own = scope.id === organization.id ? organizationItem : otherItem;

                for (const dataIds of [[foreign], [platformItem], [own, foreign], [uuidv4()]]) {
                    const err = await Helper.captureError(
                        ContextInstance.startForUser(
                            admin,
                            scope,
                            async () => await EncryptedDataService.getItemKeys(dataIds),
                        ),
                    );
                    expect(err.code).toBe('encrypted_data_not_found');
                }
            }
        });

        test('within the scope of an organization, an item of another organization cannot be deleted', async () => {
            const admin = await Helper.admin(organization);
            const err = await Helper.captureError(
                ContextInstance.startForUser(
                    admin,
                    organization,
                    async () => await EncryptedDataService.delete([organizationItem, otherItem]),
                ),
            );
            expect(err.code).toBe('encrypted_data_not_found');
            expect((await storedCount(otherItem)).items).toBe(1);
            expect((await storedCount(organizationItem)).items).toBe(1);
        });
    });
});
