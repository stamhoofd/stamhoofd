import { Database } from '@stamhoofd/node-database';
import { EncryptionKeyType } from '@stamhoofd/structures';
import crypto from 'crypto';

import { OrganizationFactory } from '../factories/OrganizationFactory.js';
import { EncryptionKey } from './EncryptionKey.js';
import type { Organization } from './Organization.js';

async function createKey(
    organization: Organization | null,
    options: { active?: boolean } = {},
): Promise<EncryptionKey> {
    const key = new EncryptionKey();
    key.organizationId = organization?.id ?? null;
    key.name = 'Sleutel';
    key.type = EncryptionKeyType.HardwareKey;
    key.algorithm = 1;
    key.publicKey = crypto.randomBytes(133).toString('base64url');
    key.encryptedPrivateKey = crypto.randomBytes(200).toString('base64url');
    key.prfSalt = crypto.randomBytes(32).toString('base64url');
    key.credentialId = crypto.randomBytes(32).toString('base64url');
    key.credentialPublicKey = crypto.randomBytes(77).toString('base64url');
    key.rpId = 'stamhoofd.test';
    key.approvedAt = (options.active ?? true) ? new Date() : null;
    await key.save();
    return key;
}

/**
 * Resolves with 'waiting' when the promise did not settle within the given time.
 */
async function settlesWithin(promise: Promise<unknown>, ms: number) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
        promise.then(() => 'settled' as const),
        new Promise<'waiting'>((resolve) => {
            timer = setTimeout(() => resolve('waiting'), ms);
        }),
    ]);
    clearTimeout(timer);
    return result;
}

describe('Model.EncryptionKey', () => {
    // The keys of the platform are not removed together with an organization
    async function deletePlatformKeys() {
        await EncryptionKey.delete().where('organizationId', null);
    }
    beforeEach(deletePlatformKeys);
    afterEach(deletePlatformKeys);

    describe('getActiveForData', () => {
        test('data of an organization is for the active keys of the organization and of the platform', async () => {
            const organization = await new OrganizationFactory({}).create();
            const other = await new OrganizationFactory({}).create();

            const own = await createKey(organization);
            await createKey(organization, { active: false });
            await createKey(other);
            const platform = await createKey(null);
            await createKey(null, { active: false });

            for (const lock of [false, true]) {
                const keys = await Database.beginTransaction(
                    async () => await EncryptionKey.getActiveForData(organization.id, { lock }),
                );
                expect(keys.map((k) => k.id)).toEqual([own.id, platform.id]);
            }
        });

        test('data of the platform is only for the active keys of the platform', async () => {
            const organization = await new OrganizationFactory({}).create();
            await createKey(organization);
            const platform = await createKey(null);
            await createKey(null, { active: false });

            for (const lock of [false, true]) {
                const keys = await Database.beginTransaction(
                    async () => await EncryptionKey.getActiveForData(null, { lock }),
                );
                expect(keys.map((k) => k.id)).toEqual([platform.id]);
            }
        });

        test('locking outside a transaction is refused', async () => {
            await expect(EncryptionKey.getActiveForData(null, { lock: true })).rejects.toThrow(
                'transaction',
            );
        });

        test('while the keys are locked, a key of the level or of the platform cannot be approved, added or deleted', async () => {
            const organization = await new OrganizationFactory({}).create();
            await createKey(organization);
            const pending = await createKey(organization, { active: false });
            const platformPending = await createKey(null, { active: false });
            const platform = await createKey(null);

            const changes: (() => Promise<unknown>)[] = [
                () =>
                    Database.update(
                        'UPDATE `encryption_keys` SET `approvedAt` = NOW() WHERE `id` = ?',
                        [pending.id],
                    ),
                () =>
                    Database.update(
                        'UPDATE `encryption_keys` SET `approvedAt` = NOW() WHERE `id` = ?',
                        [platformPending.id],
                    ),
                () => createKey(organization),
                () =>
                    Database.delete('DELETE FROM `encryption_keys` WHERE `id` = ?', [platform.id]),
            ];

            for (const change of changes) {
                let release!: () => void;
                const released = new Promise<void>((resolve) => {
                    release = resolve;
                });
                let locked!: () => void;
                const isLocked = new Promise<void>((resolve) => {
                    locked = resolve;
                });

                const holder = Database.beginTransaction(async () => {
                    await EncryptionKey.getActiveForData(organization.id, { lock: true });
                    locked();
                    await released;
                });
                await isLocked;

                // An independent transaction, on its own connection
                const changing = Database.beginTransaction(change);
                expect(await settlesWithin(changing, 300)).toBe('waiting');

                release();
                await holder;
                await changing;
            }
        });

        test('reading the keys of two items at the same time does not block', async () => {
            const organization = await new OrganizationFactory({}).create();
            await createKey(organization);

            let release!: () => void;
            const released = new Promise<void>((resolve) => {
                release = resolve;
            });
            let locked!: () => void;
            const isLocked = new Promise<void>((resolve) => {
                locked = resolve;
            });

            const holder = Database.beginTransaction(async () => {
                await EncryptionKey.getActiveForData(organization.id, { lock: true });
                locked();
                await released;
            });
            await isLocked;

            const second = Database.beginTransaction(
                async () => await EncryptionKey.getActiveForData(organization.id, { lock: true }),
            );
            expect(await settlesWithin(second, 2000)).toBe('settled');

            release();
            await holder;
        });
    });
});
