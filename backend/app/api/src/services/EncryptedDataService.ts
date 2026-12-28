import { SimpleError } from '@stamhoofd/common-errors';
import { encryptItem, MAX_DATA_LENGTH } from '@stamhoofd/encryption';
import { EncryptedData, EncryptedDataKey, EncryptionKey } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import {
    EncryptedDataKey as EncryptedDataKeyStruct,
    EncryptedItemKeys,
    EncryptionPublicKey,
    EncryptionPublicKeys,
} from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

import { ContextInstance } from '../helpers/Context.js';
import { EncryptionKeyService } from './EncryptionKeyService.js';

/**
 * Encrypted items of features: data that only the holders of a security key can read.
 *
 * A feature stores the ciphertext and the `dataId` of an item itself, in any shape (a
 * column, a file in object storage, ...). This service stores the rest: one `encrypted_data`
 * row per item, and one wrapped key per active key of its level (`encrypted_data_keys`).
 * The ciphertext and the wraps are returned by the endpoints of the feature, so its own
 * permission checks decide who receives them.
 *
 * Rule: every item has exactly one wrap for every active key of its level, and an item of
 * an organization also one for every active key of the platform. `encrypt` does this
 * atomically, also against key changes at the same time (see
 * `EncryptionKey.getActiveForData`).
 *
 * The level of an item is decided by the feature, never by the browser: the organization
 * the data belongs to, or null for data of the platform. Within a request with an
 * organization scope, every method refuses an item of another level (see `assertScope`),
 * unless the feature passes `allowPlatform` for items of the platform.
 * Whether the item belongs to the record the feature returns it with (for example a member
 * of that organization) is checked by the feature.
 */
export class EncryptedDataService {
    /**
     * The active keys that data of the level has to be encrypted for: the keys of the level
     * and, for an organization, also those of the platform.
     *
     * @throws no_active_encryption_key when the level has no active key of its own. The keys
     * of the platform do not count for an organization.
     */
    static async getRecipients(
        organizationId: string | null,
        options: { lock?: boolean } = {},
    ): Promise<EncryptionKey[]> {
        const keys = await EncryptionKey.getActiveForData(organizationId, options);
        if (!keys.some((key) => key.organizationId === organizationId)) {
            throw new SimpleError({
                code: 'no_active_encryption_key',
                message: 'There is no active security key to encrypt data for',
                human: $t(
                    'Er is nog geen beveiligingssleutel. Een hoofdbeheerder moet eerst een beveiligingssleutel toevoegen bij de instellingen.',
                ),
                statusCode: 400,
            });
        }
        return keys;
    }

    static async getPublicKeys(organizationId: string | null): Promise<EncryptionPublicKeys> {
        const keys = await this.getRecipients(organizationId);
        return EncryptionPublicKeys.create({
            organizationId,
            keys: keys.map((key) =>
                EncryptionPublicKey.create({
                    id: key.id,
                    organizationId: key.organizationId,
                    algorithm: key.algorithm,
                    publicKey: key.publicKey,
                }),
            ),
        });
    }

    /**
     * Encrypt an item and store its wraps.
     *
     * The feature stores the returned `dataId` and `ciphertext`. This runs in the transaction of
     * the caller when there is one, so neither is stored without the other. Otherwise it runs in
     * its own transaction.
     *
     * Pass a `dataId` when the item belongs to one row of the feature, with the id of that
     * row: the feature then has no other id to keep.
     */
    static async encrypt(options: {
        organizationId: string | null;
        data: Uint8Array;
        dataId?: string;
        allowPlatform?: boolean;
    }): Promise<{ dataId: string; ciphertext: Uint8Array }> {
        const { organizationId, data, dataId = uuidv4(), allowPlatform } = options;
        this.assertScope(organizationId, allowPlatform);

        if (data.byteLength > MAX_DATA_LENGTH) {
            throw new SimpleError({
                code: 'data_too_large',
                message: `Encrypted items can be at most ${MAX_DATA_LENGTH} bytes`,
                human: $t('Dit bestand is te groot om te versleutelen.'),
                statusCode: 400,
            });
        }

        const run = async () => {
            // Locked: a key that is approved at the same time either gets a wrap here, or sees
            // this item when it is approved
            const recipients = await this.getRecipients(organizationId, { lock: true });
            const { ciphertext, wrappedKeys } = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: recipients.map((key) => ({
                    keyId: key.id,
                    algorithm: key.algorithm,
                    publicKey: key.publicKey,
                })),
            });

            const item = new EncryptedData();
            item.id = dataId;
            item.organizationId = organizationId;
            await item.save();

            for (const wrap of wrappedKeys) {
                const model = new EncryptedDataKey();
                model.dataId = dataId;
                model.keyId = wrap.keyId;
                model.algorithm = wrap.algorithm;
                model.wrappedKey = wrap.wrappedKey;
                await model.save();
            }

            return { dataId, ciphertext };
        };

        return Database.isInTransaction() ? await run() : await Database.beginTransaction(run);
    }

    /**
     * The wraps of the given items that the authenticated user can unlock in the scope of
     * the request (see `EncryptionKeyService.getUnlockableLevels`). Call it from the endpoint
     * of the feature, after its own permission checks, and return the result together with
     * the ciphertext.
     *
     * An item without a wrap the user can unlock still has an entry, without wraps.
     *
     * @throws encrypted_data_not_found for an unknown item, or for an item of another level
     * than the organization of the scope.
     */
    static async getItemKeys(
        dataIds: string[],
        options: { allowPlatform?: boolean } = {},
    ): Promise<Map<string, EncryptedItemKeys>> {
        const ids = [...new Set(dataIds)];
        const result = new Map<string, EncryptedItemKeys>();
        if (ids.length === 0) {
            return result;
        }

        const items = await EncryptedData.getByIDs(...ids);
        if (items.length !== ids.length) {
            throw this.notFoundError();
        }
        for (const item of items) {
            if (!this.matchesScope(item.organizationId, options.allowPlatform)) {
                throw this.notFoundError();
            }
        }

        const keys = await EncryptionKeyService.getActiveKeys(
            await EncryptionKeyService.getUnlockableLevels(),
        );
        const wraps =
            keys.length === 0
                ? []
                : await EncryptedDataKey.select()
                      .where('dataId', ids)
                      .where(
                          'keyId',
                          keys.map((key) => key.id),
                      )
                      .fetch();

        for (const item of items) {
            result.set(
                item.id,
                EncryptedItemKeys.create({
                    dataId: item.id,
                    organizationId: item.organizationId,
                    wrappedKeys: keys.flatMap((key) => {
                        const wrap = wraps.find((w) => w.dataId === item.id && w.keyId === key.id);
                        return wrap
                            ? [
                                  EncryptedDataKeyStruct.create({
                                      keyId: wrap.keyId,
                                      algorithm: wrap.algorithm,
                                      wrappedKey: wrap.wrappedKey,
                                  }),
                              ]
                            : [];
                    }),
                }),
            );
        }
        return result;
    }

    /**
     * Delete items together with their wraps, when the feature deletes their ciphertext.
     */
    static async delete(
        dataIds: string[],
        options: { allowPlatform?: boolean } = {},
    ): Promise<void> {
        const ids = [...new Set(dataIds)];
        if (ids.length === 0) {
            return;
        }
        const items = await EncryptedData.getByIDs(...ids);
        for (const item of items) {
            if (!this.matchesScope(item.organizationId, options.allowPlatform)) {
                throw this.notFoundError();
            }
        }
        await EncryptedData.delete().where('id', ids);
    }

    /**
     * Inside a request with an organization scope, only data of that organization. A
     * request of the platform (no organization scope) and work outside of a request can
     * reach data of every level: the feature decides which data it hands over.
     *
     * `allowPlatform` also lets data of the platform through, for a feature whose data belongs
     * to the platform while its users work inside an organization. An administrator of the
     * organization still gets no wraps of it (see `EncryptionKeyService.getUnlockableLevels`).
     */
    private static matchesScope(organizationId: string | null, allowPlatform = false): boolean {
        const scope = ContextInstance.optional?.organization;
        return !scope || scope.id === organizationId || (allowPlatform && organizationId === null);
    }

    private static assertScope(organizationId: string | null, allowPlatform?: boolean) {
        if (!this.matchesScope(organizationId, allowPlatform)) {
            throw new SimpleError({
                code: 'permission_denied',
                message: 'Data of another organization cannot be encrypted in this scope',
                human: $t('%Fg'),
                statusCode: 403,
            });
        }
    }

    private static notFoundError() {
        return new SimpleError({
            code: 'encrypted_data_not_found',
            message: 'Encrypted data not found',
            human: $t('De versleutelde gegevens werden niet gevonden.'),
            statusCode: 404,
        });
    }
}
