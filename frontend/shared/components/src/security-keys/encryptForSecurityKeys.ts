import type { Decoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import type { Bytes } from '@stamhoofd/encryption';
import { encodeBase64Url, encryptItem, EncryptionError, MAX_DATA_LENGTH } from '@stamhoofd/encryption';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { EncryptedDataKey, EncryptedItem, EncryptionPublicKeys } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

function dataTooLargeError() {
    return new SimpleError({
        code: 'data_too_large',
        message: `Encrypted items can be at most ${MAX_DATA_LENGTH} bytes`,
        human: $t('Deze gegevens zijn te groot om te versleutelen. Het maximum is {size} MB.', { size: Math.floor(MAX_DATA_LENGTH / 1024 / 1024).toString() }),
    });
}

function noActiveKeyError() {
    return new SimpleError({
        code: 'no_active_encryption_key',
        message: 'There is no active security key to encrypt data for',
        human: $t('Er is nog geen beveiligingssleutel. Een hoofdbeheerder moet eerst een beveiligingssleutel toevoegen bij de instellingen.'),
    });
}

/**
 * Encrypt data for every active security key of the level of the session: the organization in
 * scope (together with the keys of the platform), or the platform when there is none.
 *
 * Send the result to the endpoint of the feature, which stores it with `EncryptedDataService`.
 * Use `storeEncrypted` to encrypt again when the keys changed in the meantime.
 *
 * @throws no_active_encryption_key when the level has no active security key of its own
 * @throws data_too_large when the data is larger than `MAX_DATA_LENGTH`
 */
export async function encryptForSecurityKeys({ context, data }: { context: SessionContext; data: Bytes }): Promise<EncryptedItem> {
    if (data.byteLength > MAX_DATA_LENGTH) {
        throw dataTooLargeError();
    }

    // Public keys need no authentication; the server of the context decides the level
    const response = await context.server.request({
        method: 'GET',
        path: '/encryption-keys/public',
        decoder: EncryptionPublicKeys as Decoder<EncryptionPublicKeys>,
        shouldRetry: false,
    });
    const { organizationId, keys } = response.data;
    if (!keys.some(key => key.organizationId === organizationId)) {
        throw noActiveKeyError();
    }

    // Identifiers are bound to the ciphertext as exact strings: the server only accepts lowercase UUIDs
    const dataId = uuidv4();

    let encrypted: Awaited<ReturnType<typeof encryptItem>>;
    try {
        encrypted = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: keys.map(key => ({ keyId: key.id, algorithm: key.algorithm, publicKey: key.publicKey })),
        });
    } catch (error) {
        if (error instanceof EncryptionError && error.code === 'data_too_large') {
            throw dataTooLargeError();
        }
        if (error instanceof EncryptionError && error.code === 'unsupported_algorithm') {
            throw new SimpleError({
                code: 'encryption_unsupported_algorithm',
                message: error.message,
                human: $t('Deze versie van de app kan niet versleutelen voor alle beveiligingssleutels. Herlaad de pagina en probeer opnieuw.'),
            });
        }
        throw error;
    }

    return EncryptedItem.create({
        dataId,
        organizationId,
        ciphertext: encodeBase64Url(encrypted.ciphertext),
        wrappedKeys: encrypted.wrappedKeys.map(wrap => EncryptedDataKey.create(wrap)),
    });
}

/**
 * Encrypt data and send it with `store`, the request of the feature that stores the item.
 *
 * When a security key was added or removed between fetching the public keys and storing, the
 * server answers `encryption_keys_changed`. The data is then encrypted again, with a new `dataId`,
 * and sent once more. A second change in a row is passed on to the caller.
 */
export async function storeEncrypted<T>({ context, data, store }: { context: SessionContext; data: Bytes; store: (item: EncryptedItem) => Promise<T> }): Promise<T> {
    try {
        return await store(await encryptForSecurityKeys({ context, data }));
    } catch (error) {
        if ((isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('encryption_keys_changed')) {
            return await store(await encryptForSecurityKeys({ context, data }));
        }
        throw error;
    }
}
