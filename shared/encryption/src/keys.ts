import type { EncryptionAlgorithm } from './algorithms.js';
import { getKeyAlgorithm } from './algorithms.js';
import type { Bytes } from './bytes.js';
import {
    assertIdentifier,
    concatBytes,
    decodeBase64Url,
    encodeBase64Url,
    randomBytes,
    toBytes,
    uint16,
    utf8,
} from './bytes.js';
import { EncryptionError } from './EncryptionError.js';

/** Length of the PRF salt and of the output of the WebAuthn PRF extension (HMAC-SHA-256). */
const PRF_LENGTH = 32;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const privateKeyLabel = utf8('stamhoofd-encryption:private-key');

/** The key pair of a security key, as the server stores it. None of these values are secret. */
export interface StoredKeyPair {
    algorithm: EncryptionAlgorithm;
    /** Base64url. */
    publicKey: string;
    /** Base64url. Only the security key that gave the PRF output can open it. */
    encryptedPrivateKey: string;
}

const privateKeyHandles = new WeakMap<UnlockedPrivateKey, unknown>();

/**
 * A private key that is ready to decrypt. It only exists in memory: the key material cannot be
 * exported, serialised or logged.
 *
 * Only the instance `unlockPrivateKey` returned works, not a copy or a proxy of it. It is frozen,
 * so Vue's `ref()` and `reactive()` keep the instance itself instead of wrapping it in a proxy.
 */
export class UnlockedPrivateKey {
    readonly keyId: string;
    readonly algorithm: EncryptionAlgorithm;

    /** Use `unlockPrivateKey` to get one. */
    constructor(keyId: string, algorithm: EncryptionAlgorithm, handle: unknown) {
        this.keyId = keyId;
        this.algorithm = algorithm;
        privateKeyHandles.set(this, handle);
        Object.freeze(this);
    }
}

export function getPrivateKeyHandle(privateKey: UnlockedPrivateKey): unknown {
    const handle = privateKeyHandles.get(privateKey);
    if (handle === undefined) {
        throw new EncryptionError(
            'invalid_input',
            'privateKey must be the instance unlockPrivateKey returned, not a copy or a proxy',
        );
    }
    return handle;
}

/**
 * A new random salt for the WebAuthn PRF extension, base64url. Every security key gets its own salt,
 * stored on the server. Pass `decodeBase64Url(salt)` as `prf.eval.first`.
 */
export function generatePrfSalt(): string {
    return encodeBase64Url(randomBytes(PRF_LENGTH));
}

async function derivePrivateKeyEncryptionKey(
    prfOutput: Bytes,
    algorithm: EncryptionAlgorithm,
): Promise<CryptoKey> {
    const bytes = toBytes(prfOutput, 'prfOutput');
    if (bytes.byteLength !== PRF_LENGTH) {
        throw new EncryptionError('invalid_input', `prfOutput must be ${PRF_LENGTH} bytes`);
    }
    const subtle = globalThis.crypto.subtle;
    const inputKey = await subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
    return await subtle.deriveKey(
        // The PRF output is already uniformly random and unique for this security key and salt, so HKDF needs no salt of its own.
        {
            name: 'HKDF',
            hash: 'SHA-512',
            salt: new Uint8Array(0),
            info: concatBytes(privateKeyLabel, uint16(algorithm)),
        },
        inputKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
    );
}

/** Binds the encrypted private key to its algorithm and to its public key. */
function privateKeyAssociatedData(
    algorithm: EncryptionAlgorithm,
    publicKey: Uint8Array,
): Uint8Array<ArrayBuffer> {
    return concatBytes(privateKeyLabel, uint16(algorithm), publicKey);
}

/**
 * Creates the key pair for a new security key.
 *
 * @param prfOutput The 32 bytes the security key returned for its PRF salt (`getClientExtensionResults().prf.results.first`).
 */
export async function createKeyPair(
    prfOutput: Bytes,
    algorithm: EncryptionAlgorithm,
): Promise<StoredKeyPair> {
    const keyAlgorithm = getKeyAlgorithm(algorithm);
    const encryptionKey = await derivePrivateKeyEncryptionKey(prfOutput, keyAlgorithm.id);
    const { publicKey, privateKey } = await keyAlgorithm.generateKeyPair();

    try {
        const nonce = randomBytes(NONCE_LENGTH);
        const encrypted = await globalThis.crypto.subtle.encrypt(
            {
                name: 'AES-GCM',
                iv: nonce,
                additionalData: privateKeyAssociatedData(keyAlgorithm.id, publicKey),
            },
            encryptionKey,
            privateKey,
        );

        return {
            algorithm: keyAlgorithm.id,
            publicKey: encodeBase64Url(publicKey),
            encryptedPrivateKey: encodeBase64Url(concatBytes(nonce, new Uint8Array(encrypted))),
        };
    } finally {
        privateKey.fill(0);
    }
}

/**
 * Checks that a public key can be used to encrypt for, before it is stored. Use it on the server when
 * a key is added: an invalid public key would make every later encryption for its level fail.
 *
 * It cannot check that the public key belongs to an encrypted private key: that needs the PRF output.
 *
 * @throws unsupported_algorithm for an unknown algorithm id
 * @throws invalid_input when the public key is not a valid public key of the algorithm
 */
export async function validatePublicKey(publicKey: string, algorithm: number): Promise<void> {
    await getKeyAlgorithm(algorithm).importPublicKey(decodeBase64Url(publicKey, 'publicKey'));
}

/**
 * Opens the private key of a security key with the PRF output of that security key.
 *
 * Fails with `decryption_failed` when the PRF output comes from another security key or salt, or when
 * `algorithm`, `publicKey` or `encryptedPrivateKey` are not the ones `createKeyPair` returned together.
 */
export async function unlockPrivateKey(
    key: { keyId: string; algorithm: number; publicKey: string; encryptedPrivateKey: string },
    prfOutput: Bytes,
): Promise<UnlockedPrivateKey> {
    assertIdentifier(key.keyId, 'keyId');
    const keyAlgorithm = getKeyAlgorithm(key.algorithm);
    const publicKey = decodeBase64Url(key.publicKey, 'publicKey');
    const encryptedPrivateKey = decodeBase64Url(key.encryptedPrivateKey, 'encryptedPrivateKey');
    if (encryptedPrivateKey.byteLength <= NONCE_LENGTH + TAG_LENGTH) {
        throw new EncryptionError('invalid_input', 'encryptedPrivateKey is too short');
    }
    const encryptionKey = await derivePrivateKeyEncryptionKey(prfOutput, keyAlgorithm.id);

    let privateKey: Uint8Array<ArrayBuffer>;
    try {
        privateKey = new Uint8Array(
            await globalThis.crypto.subtle.decrypt(
                {
                    name: 'AES-GCM',
                    iv: encryptedPrivateKey.subarray(0, NONCE_LENGTH),
                    additionalData: privateKeyAssociatedData(keyAlgorithm.id, publicKey),
                },
                encryptionKey,
                encryptedPrivateKey.subarray(NONCE_LENGTH),
            ),
        );
    } catch (error) {
        throw new EncryptionError(
            'decryption_failed',
            'The private key could not be unlocked with this security key',
            { cause: error },
        );
    }

    try {
        return new UnlockedPrivateKey(
            key.keyId,
            keyAlgorithm.id,
            await keyAlgorithm.importPrivateKey(privateKey, publicKey),
        );
    } finally {
        privateKey.fill(0);
    }
}
