import { isSimpleError, SimpleError } from '@stamhoofd/common-errors';
import { encryptItem, MAX_DATA_LENGTH } from '@stamhoofd/encryption';
import { EncryptedData, EncryptedDataKey, EncryptionKey } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import type { EncryptedItemKeys as EncryptedItemKeysInput } from '@stamhoofd/structures';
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
 * Identifiers are bound to the ciphertext as exact strings, so only one spelling is allowed.
 */
const DATA_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WRAPPED_KEY_PATTERN = /^[\w-]+$/;

/**
 * A wrap is opaque to the server. This only keeps nonsense out of the database and leaves
 * room for larger (post-quantum) wraps.
 */
const MAX_WRAPPED_KEY_LENGTH = 10_000;

/**
 * When the keys change between encrypting and storing on the server, it encrypts again.
 */
const MAX_SERVER_ATTEMPTS = 3;

function invalidItem(field: string, message: string) {
    return new SimpleError({
        code: 'invalid_encrypted_item',
        message,
        human: $t('De versleutelde gegevens zijn ongeldig. Probeer opnieuw.'),
        field,
        statusCode: 400,
    });
}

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
 * an organization also one for every active key of the platform. `store` enforces this
 * atomically, also against key changes at the same time (see
 * `EncryptionKey.getActiveForData`).
 *
 * The level of an item is decided by the feature, never by the browser: the organization
 * the data belongs to, or null for data of the platform. Within a request with an
 * organization scope, every method refuses an item of another level (see `assertScope`).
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
     * Encrypt an item on the server and store its wraps. Encrypting in the browser is the
     * default; only encrypt on the server when the data reaches the server in plain text
     * anyway.
     *
     * The feature stores the returned `dataId` and `ciphertext`. Call this inside the
     * transaction that stores them, so neither is stored without the other.
     */
    static async encrypt(options: {
        organizationId: string | null;
        data: Uint8Array;
    }): Promise<{ dataId: string; ciphertext: Uint8Array }> {
        const { organizationId, data } = options;
        this.assertScope(organizationId);

        if (data.byteLength > MAX_DATA_LENGTH) {
            throw new SimpleError({
                code: 'data_too_large',
                message: `Encrypted items can be at most ${MAX_DATA_LENGTH} bytes`,
                human: $t('Dit bestand is te groot om te versleutelen.'),
                statusCode: 400,
            });
        }

        for (let attempt = 1; ; attempt++) {
            const dataId = uuidv4();

            // Inside a transaction, a read without lock can return the keys of an older
            // snapshot, while store() checks against the current keys
            const recipients = await this.getRecipients(organizationId, {
                lock: Database.isInTransaction(),
            });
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

            try {
                await this.store({
                    organizationId,
                    item: EncryptedItemKeys.create({
                        dataId,
                        organizationId,
                        wrappedKeys: wrappedKeys.map((wrap) => EncryptedDataKeyStruct.create(wrap)),
                    }),
                });
                return { dataId, ciphertext };
            } catch (e) {
                if (
                    attempt < MAX_SERVER_ATTEMPTS &&
                    isSimpleError(e) &&
                    e.hasCode('encryption_keys_changed')
                ) {
                    continue;
                }
                throw e;
            }
        }
    }

    /**
     * Store an item that was encrypted in the browser: its `dataId` and its wraps. The
     * ciphertext is stored by the feature.
     *
     * The wraps have to be exactly one for every active key of the level (and of the
     * platform for an organization), each with the algorithm of its key. Otherwise nothing
     * is stored: `encryption_keys_changed` means the browser has to fetch
     * `GET /encryption-keys/public` again and encrypt again.
     *
     * Runs in the transaction of the caller when there is one, so the feature can store the
     * ciphertext in the same transaction. Otherwise it runs in its own transaction.
     *
     * The server cannot check that a wrap opens: whoever encrypts can still hand in an item
     * that nobody can read.
     */
    static async store(options: {
        organizationId: string | null;
        item: EncryptedItemKeysInput;
    }): Promise<void> {
        const { organizationId, item } = options;
        this.assertScope(organizationId);
        this.validate(organizationId, item);

        const run = async () => {
            const keys = await this.getRecipients(organizationId, { lock: true });
            this.assertWrapsMatch(keys, item.wrappedKeys);

            if (await EncryptedData.getByID(item.dataId)) {
                throw new SimpleError({
                    code: 'encrypted_data_exists',
                    message: 'An item with this dataId already exists',
                    human: $t('De versleutelde gegevens zijn ongeldig. Probeer opnieuw.'),
                    field: 'dataId',
                    statusCode: 400,
                });
            }

            const data = new EncryptedData();
            data.id = item.dataId;
            data.organizationId = organizationId;
            await data.save();

            for (const wrap of item.wrappedKeys) {
                const model = new EncryptedDataKey();
                model.dataId = item.dataId;
                model.keyId = wrap.keyId;
                model.algorithm = wrap.algorithm;
                model.wrappedKey = wrap.wrappedKey;
                await model.save();
            }
        };

        if (Database.isInTransaction()) {
            await run();
        } else {
            await Database.beginTransaction(run);
        }
    }

    /**
     * The wraps of the given items that the authenticated user can unlock in the scope of
     * the request (see `EncryptionKeyService.getUnlockableLevels`). Call it from the endpoint
     * of the feature, after its own permission checks, and return the result together with
     * the ciphertext (see `EncryptedItem`).
     *
     * An item without a wrap the user can unlock still has an entry, without wraps.
     *
     * @throws encrypted_data_not_found for an unknown item, or for an item of another level
     * than the organization of the scope.
     */
    static async getItemKeys(dataIds: string[]): Promise<Map<string, EncryptedItemKeys>> {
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
            if (!this.matchesScope(item.organizationId)) {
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
    static async delete(dataIds: string[]): Promise<void> {
        const ids = [...new Set(dataIds)];
        if (ids.length === 0) {
            return;
        }
        const items = await EncryptedData.getByIDs(...ids);
        for (const item of items) {
            if (!this.matchesScope(item.organizationId)) {
                throw this.notFoundError();
            }
        }
        await EncryptedData.delete().where('id', ids);
    }

    /**
     * Inside a request with an organization scope, only data of that organization. A
     * request of the platform (no organization scope) and work outside of a request can
     * reach data of every level: the feature decides which data it hands over.
     */
    private static matchesScope(organizationId: string | null): boolean {
        const scope = ContextInstance.optional?.organization;
        return !scope || scope.id === organizationId;
    }

    private static assertScope(organizationId: string | null) {
        if (!this.matchesScope(organizationId)) {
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

    private static validate(organizationId: string | null, item: EncryptedItemKeysInput) {
        if (!DATA_ID_PATTERN.test(item.dataId)) {
            throw invalidItem('dataId', 'dataId has to be a lowercase UUID');
        }
        if (item.organizationId !== organizationId) {
            throw invalidItem(
                'organizationId',
                'The item was encrypted for another organization than the one it is stored for',
            );
        }
        for (const wrap of item.wrappedKeys) {
            if (
                wrap.wrappedKey.length === 0 ||
                wrap.wrappedKey.length > MAX_WRAPPED_KEY_LENGTH ||
                !WRAPPED_KEY_PATTERN.test(wrap.wrappedKey)
            ) {
                throw invalidItem(
                    'wrappedKeys',
                    'A wrapped key is empty, too long or not base64url',
                );
            }
        }
    }

    private static assertWrapsMatch(
        keys: EncryptionKey[],
        wraps: EncryptedItemKeysInput['wrappedKeys'],
    ) {
        const byId = new Map(keys.map((key) => [key.id, key]));
        const seen = new Set<string>();

        for (const wrap of wraps) {
            if (seen.has(wrap.keyId)) {
                throw invalidItem('wrappedKeys', 'A key has more than one wrapped key');
            }
            seen.add(wrap.keyId);

            const key = byId.get(wrap.keyId);
            if (key && wrap.algorithm !== key.algorithm) {
                throw invalidItem(
                    'wrappedKeys',
                    'A wrapped key has another algorithm than its key',
                );
            }
        }

        if (seen.size !== byId.size || [...seen].some((id) => !byId.has(id))) {
            throw new SimpleError({
                code: 'encryption_keys_changed',
                message:
                    'The wrapped keys do not match the active keys: fetch the public keys again and encrypt again',
                human: $t('De beveiligingssleutels zijn gewijzigd. Probeer opnieuw.'),
                field: 'wrappedKeys',
                statusCode: 400,
            });
        }
    }
}
