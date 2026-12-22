import { decryptItem, encryptItem, MAX_DATA_LENGTH } from '@stamhoofd/encryption';
import type { EncryptionKey, Organization } from '@stamhoofd/models';
import { EncryptedData, EncryptedDataKey, OrganizationFactory } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import {
    EncryptedDataKey as EncryptedDataKeyStruct,
    EncryptedItemKeys,
} from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';
import { vi } from 'vitest';

import { EncryptionKeyTestHelper as Helper } from '../../tests/helpers/EncryptionKeyTestHelper.js';
import { ContextInstance } from '../helpers/Context.js';
import { EncryptedDataService } from './EncryptedDataService.js';

const plainText = new TextEncoder().encode('Allergisch voor noten');

/**
 * Encrypt like the browser does: for the given keys, with its own data id.
 */
async function clientEncrypt(organizationId: string | null, keys: EncryptionKey[]) {
    const dataId = uuidv4();
    const { ciphertext, wrappedKeys } = await encryptItem({
        data: plainText,
        organizationId,
        dataId,
        recipients: keys.map((key) => ({
            keyId: key.id,
            algorithm: key.algorithm,
            publicKey: key.publicKey,
        })),
    });
    const item = EncryptedItemKeys.create({
        dataId,
        organizationId,
        wrappedKeys: wrappedKeys.map((wrap) => EncryptedDataKeyStruct.create(wrap)),
    });
    return { item, ciphertext };
}

async function storedWraps(dataId: string) {
    return await EncryptedDataKey.select().where('dataId', dataId).fetch();
}

describe('EncryptedDataService', () => {
    // Keys and data of the platform are not removed together with an organization
    async function deletePlatformData() {
        await EncryptedData.delete().where('organizationId', null);
        await Helper.deletePlatformKeys();
    }
    beforeEach(deletePlatformData);
    afterEach(deletePlatformData);

    let organization: Organization;
    beforeEach(async () => {
        organization = await new OrganizationFactory({}).create();
    });

    describe('getRecipients', () => {
        test('an organization encrypts for its active keys and the active keys of the platform', async () => {
            const own = await Helper.createKey(organization);
            await Helper.createKey(organization, { active: false });
            await Helper.createKey(await new OrganizationFactory({}).create());
            const platform = await Helper.createKey(null);

            const keys = await EncryptedDataService.getRecipients(organization.id);
            expect(keys.map((k) => k.id)).toEqual([own.id, platform.id]);
        });

        test('the platform encrypts for its own active keys only', async () => {
            await Helper.createKey(organization);
            const platform = await Helper.createKey(null);

            const keys = await EncryptedDataService.getRecipients(null);
            expect(keys.map((k) => k.id)).toEqual([platform.id]);
        });

        test('an organization without an active key of its own cannot encrypt, even with keys of the platform', async () => {
            await Helper.createKey(organization, { active: false });
            await Helper.createKey(null);

            const err = await Helper.captureError(
                EncryptedDataService.getRecipients(organization.id),
            );
            expect(err.code).toBe('no_active_encryption_key');
        });

        test('the platform without an active key cannot encrypt', async () => {
            await Helper.createKey(organization);
            const err = await Helper.captureError(EncryptedDataService.getRecipients(null));
            expect(err.code).toBe('no_active_encryption_key');
        });
    });

    describe('encrypt on the server', () => {
        test('data of an organization can be read with the key of the organization and with a key of the platform', async () => {
            const own = await Helper.createUnlockableKey(organization);
            const platform = await Helper.createUnlockableKey(null);

            const { dataId, ciphertext } = await EncryptedDataService.encrypt({
                organizationId: organization.id,
                data: plainText,
            });

            const stored = await EncryptedData.getByID(dataId);
            expect(stored?.organizationId).toBe(organization.id);

            const wraps = await storedWraps(dataId);
            expect(wraps.map((w) => w.keyId).sort()).toEqual([own.key.id, platform.key.id].sort());

            for (const holder of [own, platform]) {
                const wrap = wraps.find((w) => w.keyId === holder.key.id)!;
                expect(wrap.algorithm).toBe(holder.key.algorithm);

                const data = await decryptItem({
                    ciphertext,
                    organizationId: organization.id,
                    dataId,
                    wrappedKey: wrap,
                    privateKey: await holder.unlock(),
                });
                expect(new TextDecoder().decode(data)).toBe('Allergisch voor noten');
            }
        });

        test('data of the platform can be read with a key of the platform', async () => {
            const platform = await Helper.createUnlockableKey(null);
            await Helper.createUnlockableKey(organization);

            const { dataId, ciphertext } = await EncryptedDataService.encrypt({
                organizationId: null,
                data: plainText,
            });

            const wraps = await storedWraps(dataId);
            expect(wraps.map((w) => w.keyId)).toEqual([platform.key.id]);

            const data = await decryptItem({
                ciphertext,
                organizationId: null,
                dataId,
                wrappedKey: wraps[0],
                privateKey: await platform.unlock(),
            });
            expect(new TextDecoder().decode(data)).toBe('Allergisch voor noten');
        });

        test('the ciphertext is bound to the organization and the data id', async () => {
            const own = await Helper.createUnlockableKey(organization);
            const { dataId, ciphertext } = await EncryptedDataService.encrypt({
                organizationId: organization.id,
                data: plainText,
            });
            const [wrap] = await storedWraps(dataId);
            const privateKey = await own.unlock();

            await expect(
                decryptItem({
                    ciphertext,
                    organizationId: (await new OrganizationFactory({}).create()).id,
                    dataId,
                    wrappedKey: wrap,
                    privateKey,
                }),
            ).rejects.toThrow();
            await expect(
                decryptItem({
                    ciphertext,
                    organizationId: organization.id,
                    dataId: uuidv4(),
                    wrappedKey: wrap,
                    privateKey,
                }),
            ).rejects.toThrow();
        });

        test('fails without an active key of the level, and stores nothing', async () => {
            await Helper.createUnlockableKey(null);

            const err = await Helper.captureError(
                EncryptedDataService.encrypt({ organizationId: organization.id, data: plainText }),
            );
            expect(err.code).toBe('no_active_encryption_key');
            expect(
                await EncryptedData.select().where('organizationId', organization.id).count(),
            ).toBe(0);
        });

        test('encrypts again for a key that is approved while it encrypts', async () => {
            const own = await Helper.createUnlockableKey(organization);
            const pending = await Helper.createUnlockableKey(organization, { active: false });

            // An approval that is busy: it changed the key but did not commit yet
            let commit!: () => void;
            const committed = new Promise<void>((resolve) => {
                commit = resolve;
            });
            let changed!: () => void;
            const isChanged = new Promise<void>((resolve) => {
                changed = resolve;
            });
            const approval = Database.beginTransaction(async () => {
                await Database.update(
                    'UPDATE `encryption_keys` SET `approvedAt` = NOW() WHERE `id` = ?',
                    [pending.key.id],
                );
                changed();
                await committed;
            });
            await isChanged;

            const getRecipients = vi.spyOn(EncryptedDataService, 'getRecipients');
            const encrypting = EncryptedDataService.encrypt({
                organizationId: organization.id,
                data: plainText,
            });
            await new Promise((resolve) => setTimeout(resolve, 300));
            commit();
            await approval;

            const { dataId, ciphertext } = await encrypting;

            // Read the keys, store and was refused, read the keys again, stored
            expect(getRecipients).toHaveBeenCalledTimes(4);
            getRecipients.mockRestore();

            const wraps = await storedWraps(dataId);
            expect(wraps.map((w) => w.keyId).sort()).toEqual([own.key.id, pending.key.id].sort());

            const data = await decryptItem({
                ciphertext,
                organizationId: organization.id,
                dataId,
                wrappedKey: wraps.find((w) => w.keyId === pending.key.id)!,
                privateKey: await pending.unlock(),
            });
            expect(new TextDecoder().decode(data)).toBe('Allergisch voor noten');
        });

        test('inside the transaction of a feature, encrypts for a key that was approved after that transaction read the keys', async () => {
            const own = await Helper.createUnlockableKey(organization);
            const pending = await Helper.createUnlockableKey(organization, { active: false });

            const { dataId } = await Database.beginTransaction(async () => {
                // The feature read before: this fixes the snapshot of its transaction
                expect(await EncryptedDataService.getRecipients(organization.id)).toHaveLength(1);

                await Database.beginTransaction(async () => {
                    await Database.update(
                        'UPDATE `encryption_keys` SET `approvedAt` = NOW() WHERE `id` = ?',
                        [pending.key.id],
                    );
                });

                return await EncryptedDataService.encrypt({
                    organizationId: organization.id,
                    data: plainText,
                });
            });

            const wraps = await storedWraps(dataId);
            expect(wraps.map((w) => w.keyId).sort()).toEqual([own.key.id, pending.key.id].sort());
        });

        test('refuses more data than fits in one item', async () => {
            await Helper.createKey(organization);
            const err = await Helper.captureError(
                EncryptedDataService.encrypt({
                    organizationId: organization.id,
                    data: new Uint8Array(MAX_DATA_LENGTH + 1),
                }),
            );
            expect(err.code).toBe('data_too_large');
        });
    });

    describe('store an item that was encrypted in the browser', () => {
        test('stores the item and one wrap per key', async () => {
            const own = await Helper.createUnlockableKey(organization);
            const platform = await Helper.createUnlockableKey(null);
            const keys = await EncryptedDataService.getRecipients(organization.id);

            const { item, ciphertext } = await clientEncrypt(organization.id, keys);
            await EncryptedDataService.store({ organizationId: organization.id, item });

            const wraps = await storedWraps(item.dataId);
            expect(wraps).toHaveLength(2);
            for (const holder of [own, platform]) {
                const data = await decryptItem({
                    ciphertext,
                    organizationId: organization.id,
                    dataId: item.dataId,
                    wrappedKey: wraps.find((w) => w.keyId === holder.key.id)!,
                    privateKey: await holder.unlock(),
                });
                expect(new TextDecoder().decode(data)).toBe('Allergisch voor noten');
            }
        });

        test('runs in the transaction of the caller: a rollback stores nothing', async () => {
            await Helper.createKey(organization);
            const { item } = await clientEncrypt(
                organization.id,
                await EncryptedDataService.getRecipients(organization.id),
            );

            await expect(
                Database.beginTransaction(async () => {
                    await EncryptedDataService.store({ organizationId: organization.id, item });
                    throw new Error('The feature failed to store the ciphertext');
                }),
            ).rejects.toThrow('ciphertext');

            expect(await EncryptedData.getByID(item.dataId)).toBeUndefined();
            expect(await storedWraps(item.dataId)).toHaveLength(0);
        });

        test('waits for a key change that is busy, and then refuses an item without a wrap for the new key', async () => {
            await Helper.createKey(organization);
            const pending = await Helper.createKey(organization, { active: false });
            const { item } = await clientEncrypt(
                organization.id,
                await EncryptedDataService.getRecipients(organization.id),
            );

            let commit!: () => void;
            const committed = new Promise<void>((resolve) => {
                commit = resolve;
            });
            let changed!: () => void;
            const isChanged = new Promise<void>((resolve) => {
                changed = resolve;
            });
            const approval = Database.beginTransaction(async () => {
                await Database.update(
                    'UPDATE `encryption_keys` SET `approvedAt` = NOW() WHERE `id` = ?',
                    [pending.id],
                );
                changed();
                await committed;
            });
            await isChanged;

            const storing = Helper.captureError(
                EncryptedDataService.store({ organizationId: organization.id, item }),
            );
            await new Promise((resolve) => setTimeout(resolve, 300));
            commit();
            await approval;

            expect((await storing).code).toBe('encryption_keys_changed');
            expect(await EncryptedData.getByID(item.dataId)).toBeUndefined();
        });
    });

    describe('getItemKeys', () => {
        test('returns the wraps the administrator can unlock, for every requested item', async () => {
            const own = await Helper.createUnlockableKey(organization);
            await Helper.createUnlockableKey(null);
            const admin = await Helper.admin(organization);

            const first = await EncryptedDataService.encrypt({
                organizationId: organization.id,
                data: plainText,
            });
            const second = await EncryptedDataService.encrypt({
                organizationId: organization.id,
                data: plainText,
            });

            const result = await ContextInstance.startForUser(
                admin,
                organization,
                async () =>
                    await EncryptedDataService.getItemKeys([
                        first.dataId,
                        second.dataId,
                        first.dataId,
                    ]),
            );
            expect([...result.keys()].sort()).toEqual([first.dataId, second.dataId].sort());

            const keys = result.get(first.dataId)!;
            expect(keys.organizationId).toBe(organization.id);
            expect(keys.wrappedKeys.map((w) => w.keyId)).toEqual([own.key.id]);

            const data = await decryptItem({
                ciphertext: first.ciphertext,
                organizationId: keys.organizationId,
                dataId: keys.dataId,
                wrappedKey: keys.wrappedKeys[0],
                privateKey: await own.unlock(),
            });
            expect(new TextDecoder().decode(data)).toBe('Allergisch voor noten');
        });

        test('an empty list needs no queries', async () => {
            const admin = await Helper.admin(organization);
            const result = await ContextInstance.startForUser(
                admin,
                organization,
                async () => await EncryptedDataService.getItemKeys([]),
            );
            expect(result.size).toBe(0);
        });
    });

    describe('delete', () => {
        test('deletes the item and its wraps', async () => {
            await Helper.createKey(organization);
            const { item } = await clientEncrypt(
                organization.id,
                await EncryptedDataService.getRecipients(organization.id),
            );
            await EncryptedDataService.store({ organizationId: organization.id, item });

            await EncryptedDataService.delete([item.dataId]);
            expect(await EncryptedData.getByID(item.dataId)).toBeUndefined();
            expect(await storedWraps(item.dataId)).toHaveLength(0);
        });
    });
});
