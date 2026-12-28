import { getKeyAlgorithm } from './algorithms.js';
import type { Bytes } from './bytes.js';
import {
    assertIdentifier,
    concatBytes,
    decodeBase64Url,
    encodeBase64Url,
    encodeIdentifiers,
    randomBytes,
    toBytes,
    utf8,
} from './bytes.js';
import { EncryptionError } from './EncryptionError.js';
import type { UnlockedPrivateKey } from './keys.js';
import { getPrivateKeyHandle } from './keys.js';

/** The data of one item is encrypted in one piece, so it has to fit in memory a few times. */
export const MAX_DATA_LENGTH = 20 * 1024 * 1024;

/**
 * First byte of every ciphertext. Version 1 is AES-256-GCM with a random 96-bit nonce and a key
 * commitment: `version (1) || commitment (32) || nonce (12) || AES-GCM ciphertext and tag`.
 * It is separate from `EncryptionAlgorithm`, because one item is wrapped for keys of several algorithms.
 */
const CIPHERTEXT_VERSION = 1;
const DATA_KEY_LENGTH = 32;
const COMMITMENT_LENGTH = 32;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = 1 + COMMITMENT_LENGTH + NONCE_LENGTH;
const REWRAP_CONCURRENCY = 16;
const dataLabel = utf8('stamhoofd-encryption:data');
const dataEncryptionKeyLabel = utf8('stamhoofd-encryption:data-encryption-key');
const dataKeyCommitmentLabel = utf8('stamhoofd-encryption:data-key-commitment');

/** A public key that an item gets encrypted for. */
export interface RecipientKey {
    keyId: string;
    algorithm: number;
    /** Base64url. */
    publicKey: string;
}

/** The symmetric key of one item, readable by one key. */
export interface WrappedKey {
    keyId: string;
    /**
     * The `EncryptionAlgorithm` the wrap was made with. Store it next to `wrappedKey`: it selects how
     * the wrap is opened. It is authenticated, so a wrap only opens with the id it was made with.
     */
    algorithm: number;
    /** Base64url of the output of the algorithm, without the algorithm id. */
    wrappedKey: string;
}

export interface ItemWrappedKey extends WrappedKey {
    dataId: string;
}

export interface EncryptedItem {
    ciphertext: Uint8Array<ArrayBuffer>;
    /** Exactly one per recipient, in the order of the recipients. */
    wrappedKeys: WrappedKey[];
}

function assertOrganizationId(organizationId: unknown): asserts organizationId is string | null {
    if (organizationId !== null) {
        assertIdentifier(organizationId, 'organizationId');
    }
}

function dataAssociatedData(
    organizationId: string | null,
    dataId: string,
): Uint8Array<ArrayBuffer> {
    return concatBytes(
        dataLabel,
        new Uint8Array([CIPHERTEXT_VERSION]),
        encodeIdentifiers(organizationId, dataId),
    );
}

/**
 * AES-GCM does not commit to its key: whoever encrypts can make one ciphertext that opens with two
 * data keys, and wrap a different one for each recipient, so they would read different data
 * without an error. The ciphertext therefore stores a commitment to the data key, and the AES key
 * is derived from the data key next to it.
 */
async function deriveFromDataKey(
    dataKey: Uint8Array<ArrayBuffer>,
    usage: 'encrypt' | 'decrypt',
): Promise<{ encryptionKey: CryptoKey; commitment: Uint8Array<ArrayBuffer> }> {
    const subtle = globalThis.crypto.subtle;
    const inputKey = await subtle.importKey('raw', dataKey, 'HKDF', false, [
        'deriveKey',
        'deriveBits',
    ]);
    // The data key is uniformly random and used for one item only, so HKDF needs no salt.
    const hkdf = (label: Uint8Array<ArrayBuffer>) => ({
        name: 'HKDF',
        hash: 'SHA-512',
        salt: new Uint8Array(0),
        info: concatBytes(label, new Uint8Array([CIPHERTEXT_VERSION])),
    });
    const [encryptionKey, commitment] = await Promise.all([
        subtle.deriveKey(
            hkdf(dataEncryptionKeyLabel),
            inputKey,
            { name: 'AES-GCM', length: 256 },
            false,
            [usage],
        ),
        subtle.deriveBits(hkdf(dataKeyCommitmentLabel), inputKey, COMMITMENT_LENGTH * 8),
    ]);
    return { encryptionKey, commitment: new Uint8Array(commitment) };
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.byteLength !== b.byteLength) {
        return false;
    }
    let difference = 0;
    for (let index = 0; index < a.byteLength; index++) {
        difference |= a[index] ^ b[index];
    }
    return difference === 0;
}

async function wrapDataKey(
    dataKey: Uint8Array<ArrayBuffer>,
    dataId: string,
    recipient: { keyId: string; algorithm: number; publicKey: unknown },
): Promise<WrappedKey> {
    const keyAlgorithm = getKeyAlgorithm(recipient.algorithm);
    const wrapped = await keyAlgorithm.wrap(
        recipient.publicKey,
        dataKey,
        encodeIdentifiers(dataId, recipient.keyId),
    );
    return {
        keyId: recipient.keyId,
        algorithm: keyAlgorithm.id,
        wrappedKey: encodeBase64Url(wrapped),
    };
}

async function importRecipient(
    recipient: RecipientKey,
): Promise<{ keyId: string; algorithm: number; publicKey: unknown }> {
    assertIdentifier(recipient.keyId, 'keyId');
    return {
        keyId: recipient.keyId,
        algorithm: recipient.algorithm,
        publicKey: await getKeyAlgorithm(recipient.algorithm).importPublicKey(
            decodeBase64Url(recipient.publicKey, 'publicKey'),
        ),
    };
}

/**
 * Checks the form of a wrapped key before it is stored. Use it on the server when a pending key is
 * approved. Only the security key can open the wrap, so this cannot check that it contains the right
 * data key.
 *
 * @throws unsupported_algorithm for an unknown algorithm id
 * @throws invalid_input when it is not base64url, or does not have the length of a wrap of the algorithm
 */
export function validateWrappedKey(wrappedKey: string, algorithm: number): void {
    const expected = getKeyAlgorithm(algorithm).getWrappedLength(DATA_KEY_LENGTH);
    if (decodeBase64Url(wrappedKey, 'wrappedKey').byteLength !== expected) {
        throw new EncryptionError('invalid_input', `wrappedKey must be ${expected} bytes`);
    }
}

/** The caller has to wipe the returned bytes. */
async function unwrapDataKey(
    privateKey: UnlockedPrivateKey,
    wrappedKey: WrappedKey,
    dataId: string,
): Promise<Uint8Array<ArrayBuffer>> {
    const handle = getPrivateKeyHandle(privateKey);
    assertIdentifier(wrappedKey.keyId, 'keyId');
    if (wrappedKey.keyId !== privateKey.keyId) {
        throw new EncryptionError(
            'invalid_input',
            'The wrapped key belongs to another key than the unlocked private key',
        );
    }
    const keyAlgorithm = getKeyAlgorithm(wrappedKey.algorithm);
    if (keyAlgorithm.id !== privateKey.algorithm) {
        throw new EncryptionError(
            'invalid_input',
            'The wrapped key uses another algorithm than the unlocked private key',
        );
    }

    let dataKey: Uint8Array<ArrayBuffer>;
    try {
        dataKey = await keyAlgorithm.unwrap(
            handle,
            decodeBase64Url(wrappedKey.wrappedKey, 'wrappedKey'),
            encodeIdentifiers(dataId, wrappedKey.keyId),
        );
    } catch (error) {
        if (error instanceof EncryptionError) {
            throw error;
        }
        throw new EncryptionError('decryption_failed', 'The wrapped key could not be opened', {
            cause: error,
        });
    }
    if (dataKey.byteLength !== DATA_KEY_LENGTH) {
        dataKey.fill(0);
        throw new EncryptionError(
            'decryption_failed',
            'The wrapped key does not contain a data key',
        );
    }
    return dataKey;
}

/**
 * Encrypts one item for a list of public keys. The browser and the server both use this.
 *
 * @param input.organizationId The organisation the data belongs to, or `null` for platform data.
 * @param input.dataId The id the item is stored under. It has to be known before encrypting.
 * @param input.recipients The active public keys. Every key gets exactly one wrapped key.
 */
export async function encryptItem(input: {
    data: Bytes;
    organizationId: string | null;
    dataId: string;
    recipients: RecipientKey[];
}): Promise<EncryptedItem> {
    assertOrganizationId(input.organizationId);
    assertIdentifier(input.dataId, 'dataId');
    const data = toBytes(input.data, 'data');
    if (data.byteLength > MAX_DATA_LENGTH) {
        throw new EncryptionError(
            'data_too_large',
            `The data is larger than ${MAX_DATA_LENGTH} bytes`,
        );
    }
    if (!Array.isArray(input.recipients) || input.recipients.length === 0) {
        throw new EncryptionError('invalid_input', 'At least one recipient key is required');
    }
    if (
        new Set(input.recipients.map((recipient) => recipient.keyId)).size !==
        input.recipients.length
    ) {
        throw new EncryptionError('invalid_input', 'Every recipient key can only be listed once');
    }
    // Before encrypting, so an unusable key fails early.
    const recipients = await Promise.all(input.recipients.map(importRecipient));

    const dataKey = randomBytes(DATA_KEY_LENGTH);
    try {
        const { encryptionKey, commitment } = await deriveFromDataKey(dataKey, 'encrypt');
        const nonce = randomBytes(NONCE_LENGTH);
        const encrypted = await globalThis.crypto.subtle.encrypt(
            {
                name: 'AES-GCM',
                iv: nonce,
                additionalData: dataAssociatedData(input.organizationId, input.dataId),
            },
            encryptionKey,
            data,
        );

        return {
            ciphertext: concatBytes(
                new Uint8Array([CIPHERTEXT_VERSION]),
                commitment,
                nonce,
                new Uint8Array(encrypted),
            ),
            wrappedKeys: await Promise.all(
                recipients.map((recipient) => wrapDataKey(dataKey, input.dataId, recipient)),
            ),
        };
    } finally {
        dataKey.fill(0);
    }
}

/**
 * Decrypts one item with an unlocked private key and the wrapped key of that key.
 *
 * Fails with `decryption_failed` when the organisation id, the data id, the key id or the algorithm of
 * the wrapped key differ from the ones used to encrypt, and when the ciphertext or the wrapped key
 * were changed.
 */
export async function decryptItem(input: {
    ciphertext: Bytes;
    organizationId: string | null;
    dataId: string;
    wrappedKey: WrappedKey;
    privateKey: UnlockedPrivateKey;
}): Promise<Uint8Array<ArrayBuffer>> {
    assertOrganizationId(input.organizationId);
    assertIdentifier(input.dataId, 'dataId');
    const ciphertext = toBytes(input.ciphertext, 'ciphertext');
    if (ciphertext.byteLength < HEADER_LENGTH + TAG_LENGTH) {
        throw new EncryptionError('invalid_input', 'The ciphertext is too short');
    }
    if (ciphertext[0] !== CIPHERTEXT_VERSION) {
        throw new EncryptionError(
            'unsupported_algorithm',
            `Unsupported ciphertext version ${ciphertext[0]}`,
        );
    }
    if (ciphertext.byteLength > HEADER_LENGTH + MAX_DATA_LENGTH + TAG_LENGTH) {
        throw new EncryptionError(
            'data_too_large',
            `The data is larger than ${MAX_DATA_LENGTH} bytes`,
        );
    }

    const dataKey = await unwrapDataKey(input.privateKey, input.wrappedKey, input.dataId);
    try {
        const { encryptionKey, commitment } = await deriveFromDataKey(dataKey, 'decrypt');
        if (!equalBytes(commitment, ciphertext.subarray(1, 1 + COMMITMENT_LENGTH))) {
            throw new EncryptionError(
                'decryption_failed',
                'The wrapped key does not belong to this ciphertext',
            );
        }
        return new Uint8Array(
            await globalThis.crypto.subtle.decrypt(
                {
                    name: 'AES-GCM',
                    iv: ciphertext.subarray(1 + COMMITMENT_LENGTH, HEADER_LENGTH),
                    additionalData: dataAssociatedData(input.organizationId, input.dataId),
                },
                encryptionKey,
                ciphertext.subarray(HEADER_LENGTH),
            ),
        );
    } catch (error) {
        if (error instanceof EncryptionError) {
            throw error;
        }
        throw new EncryptionError('decryption_failed', 'The data could not be decrypted', {
            cause: error,
        });
    } finally {
        dataKey.fill(0);
    }
}

/**
 * Makes existing items readable for another public key, without touching their ciphertext: opens the
 * wrapped keys of an unlocked private key and wraps the same symmetric keys for `recipient`.
 *
 * @returns One wrapped key per input, in the same order.
 */
export async function rewrapKeys(input: {
    privateKey: UnlockedPrivateKey;
    wrappedKeys: ItemWrappedKey[];
    recipient: RecipientKey;
}): Promise<ItemWrappedKey[]> {
    const recipient = await importRecipient(input.recipient);

    const rewrap = async (wrappedKey: ItemWrappedKey): Promise<ItemWrappedKey> => {
        assertIdentifier(wrappedKey.dataId, 'dataId');
        let dataKey: Uint8Array<ArrayBuffer>;
        try {
            dataKey = await unwrapDataKey(input.privateKey, wrappedKey, wrappedKey.dataId);
        } catch (error) {
            if (!(error instanceof EncryptionError)) {
                throw error;
            }
            // One wrapped key fails the whole call, so name the item that has to be looked at.
            throw new EncryptionError(
                error.code,
                `${error.message} (dataId ${wrappedKey.dataId})`,
                {
                    cause: error,
                },
            );
        }
        try {
            return {
                dataId: wrappedKey.dataId,
                ...(await wrapDataKey(dataKey, wrappedKey.dataId, recipient)),
            };
        } finally {
            dataKey.fill(0);
        }
    };

    // A platform key covers every item of every organisation: limit how many run at the same time.
    const result: ItemWrappedKey[] = [];
    for (let index = 0; index < input.wrappedKeys.length; index += REWRAP_CONCURRENCY) {
        result.push(
            ...(await Promise.all(
                input.wrappedKeys.slice(index, index + REWRAP_CONCURRENCY).map(rewrap),
            )),
        );
    }
    return result;
}
