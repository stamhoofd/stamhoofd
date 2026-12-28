import type { EncryptionKey, Organization, User } from '@stamhoofd/models';
import {
    EncryptedData,
    EncryptedDataKey,
    OrganizationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { Permissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';

import { EncryptionKeyTestHelper as Helper } from '../../tests/helpers/EncryptionKeyTestHelper.js';
import { ContextInstance } from '../helpers/Context.js';
import { EncryptedDataService } from './EncryptedDataService.js';

/**
 * Adversarial counterpart of EncryptedDataService.test.ts.
 *
 * Every test tries to encrypt or reach an item of another level, or to receive a wrap of a key
 * the user cannot unlock. Each one asserts a rejection, or that nothing more is returned or
 * stored than allowed.
 */

const plainText = new TextEncoder().encode('Allergisch voor noten');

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
    // Encrypting: only data of the scope
    // -----------------------------------------------------------------------
    describe('encrypt', () => {
        test('an existing item cannot be replaced, also not from another organization', async () => {
            const { dataId } = await EncryptedDataService.encrypt({
                organizationId: organization.id,
                data: plainText,
            });
            const wraps = async () =>
                (await EncryptedDataKey.select().where('dataId', dataId).fetch())
                    .map((w) => [w.keyId, w.wrappedKey])
                    .sort();
            const before = await wraps();
            expect(before).toHaveLength(2);

            for (const organizationId of [organization.id, other.id]) {
                await expect(
                    EncryptedDataService.encrypt({ organizationId, dataId, data: plainText }),
                ).rejects.toThrow();
            }

            expect(await wraps()).toEqual(before);
            expect((await EncryptedData.getByID(dataId))?.organizationId).toBe(organization.id);
        });

        test('within the scope of an organization, data of another organization or of the platform cannot be encrypted', async () => {
            const admin = await Helper.admin(organization);

            for (const organizationId of [other.id, null]) {
                const err = await Helper.captureError(
                    ContextInstance.startForUser(
                        admin,
                        organization,
                        async () =>
                            await EncryptedDataService.encrypt({ organizationId, data: plainText }),
                    ),
                );
                expect(err.code).toBe('permission_denied');
                expect(
                    await EncryptedData.select().where('organizationId', organizationId).count(),
                ).toBe(0);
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

        test('a feature that allows data of the platform inside an organization does not hand its wraps to that organization', async () => {
            const keyIds = async (u: User, dataId: string) => {
                const result = await ContextInstance.startForUser(
                    u,
                    organization,
                    async () =>
                        await EncryptedDataService.getItemKeys([dataId], { allowPlatform: true }),
                );
                return result.get(dataId)!.wrappedKeys.map((w) => w.keyId);
            };

            const platformAdmin = await user({ platformLevel: PermissionLevel.Full });
            const admin = await Helper.admin(organization);

            expect(await keyIds(platformAdmin, platformItem)).toEqual([platformKey.id]);
            expect(await keyIds(admin, platformItem)).toEqual([]);

            // Only data of the platform: another organization stays out of reach
            const err = await Helper.captureError(keyIds(platformAdmin, otherItem));
            expect(err.code).toBe('encrypted_data_not_found');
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
