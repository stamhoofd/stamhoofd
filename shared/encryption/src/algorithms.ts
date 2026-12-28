import { Aes256Gcm, CipherSuite, DhkemP521HkdfSha512, HkdfSha512 } from '@hpke/core';
import { concatBytes, uint16, utf8 } from './bytes.js';
import { EncryptionError } from './EncryptionError.js';

/**
 * Stored next to every key and next to every wrapped key. Never reuse or renumber an id: stored keys
 * and wraps refer to it forever. Ids are integers from 1 to 65535; 0 is never assigned, so an empty
 * or defaulted column is not mistaken for an algorithm.
 */
export enum EncryptionAlgorithm {
    /**
     * Key pair: ECDH P-521.
     * Wrap: HPKE (RFC 9180) base mode with DHKEM(P-521, HKDF-SHA512), HKDF-SHA512 and AES-256-GCM.
     * Private key at rest: AES-256-GCM with a key from HKDF-SHA512 over the WebAuthn PRF output.
     */
    P521HkdfSha512Aes256Gcm = 1,
}

/**
 * What a key algorithm has to provide. A second algorithm (for example a hybrid post-quantum KEM)
 * is a second implementation of this interface under a new id; existing keys and wraps keep theirs.
 */
export interface KeyAlgorithm {
    readonly id: EncryptionAlgorithm;
    /** Both keys in their serialised form. The private key bytes are secret. */
    generateKeyPair(): Promise<{
        publicKey: Uint8Array<ArrayBuffer>;
        privateKey: Uint8Array<ArrayBuffer>;
    }>;
    importPublicKey(publicKey: Uint8Array<ArrayBuffer>): Promise<unknown>;
    /** Returns a handle that cannot be exported again. */
    importPrivateKey(
        privateKey: Uint8Array<ArrayBuffer>,
        publicKey: Uint8Array<ArrayBuffer>,
    ): Promise<unknown>;
    /** Length of a wrapped secret, for checks before anybody can open it. */
    getWrappedLength(secretLength: number): number;
    wrap(
        publicKey: unknown,
        secret: Uint8Array<ArrayBuffer>,
        associatedData: Uint8Array<ArrayBuffer>,
    ): Promise<Uint8Array<ArrayBuffer>>;
    unwrap(
        privateKey: unknown,
        wrapped: Uint8Array<ArrayBuffer>,
        associatedData: Uint8Array<ArrayBuffer>,
    ): Promise<Uint8Array<ArrayBuffer>>;
}

const P521 = { name: 'ECDH', namedCurve: 'P-521' } as const;

/** Uncompressed P-521 point: 0x04, x and y of 66 bytes each. */
const P521_PUBLIC_KEY_LENGTH = 133;
const UNCOMPRESSED_POINT = 0x04;
const TAG_LENGTH = 16;

/** Exported for the RFC 9180 test vector only. */
export function createP521HpkeSuite(): CipherSuite {
    return new CipherSuite({
        kem: new DhkemP521HkdfSha512(),
        kdf: new HkdfSha512(),
        aead: new Aes256Gcm(),
    });
}

let p521HpkeSuite: CipherSuite | undefined;

function getP521HpkeSuite(): CipherSuite {
    p521HpkeSuite ??= createP521HpkeSuite();
    return p521HpkeSuite;
}

const p521WrapInfo = concatBytes(
    utf8('stamhoofd-encryption:wrapped-key'),
    uint16(EncryptionAlgorithm.P521HkdfSha512Aes256Gcm),
);

const p521: KeyAlgorithm = {
    id: EncryptionAlgorithm.P521HkdfSha512Aes256Gcm,

    async generateKeyPair() {
        const subtle = globalThis.crypto.subtle;
        const keyPair = await subtle.generateKey(P521, true, ['deriveBits']);
        return {
            publicKey: new Uint8Array(await subtle.exportKey('raw', keyPair.publicKey)),
            privateKey: new Uint8Array(await subtle.exportKey('pkcs8', keyPair.privateKey)),
        };
    },

    async importPublicKey(publicKey) {
        if (publicKey.byteLength !== P521_PUBLIC_KEY_LENGTH) {
            throw new EncryptionError(
                'invalid_input',
                'The public key does not have the length of a P-521 public key',
            );
        }
        if (publicKey[0] !== UNCOMPRESSED_POINT) {
            // Node also imports the hybrid form (0x06 and 0x07), which other implementations refuse:
            // the server would encrypt for a key that no browser can use.
            throw new EncryptionError(
                'invalid_input',
                'The public key is not an uncompressed P-521 point',
            );
        }
        try {
            // Web Crypto rejects points that are not on the curve.
            return await globalThis.crypto.subtle.importKey('raw', publicKey, P521, true, []);
        } catch (error) {
            throw new EncryptionError(
                'invalid_input',
                'The public key is not a valid P-521 public key',
                { cause: error },
            );
        }
    },

    async importPrivateKey(privateKey, publicKey): Promise<CryptoKeyPair> {
        return {
            // Handing HPKE the pair saves it from deriving the public key, which needs an extractable private key.
            publicKey: (await this.importPublicKey(publicKey)) as CryptoKey,
            privateKey: await globalThis.crypto.subtle.importKey('pkcs8', privateKey, P521, false, [
                'deriveBits',
            ]),
        };
    },

    getWrappedLength(secretLength) {
        // The ephemeral public key, followed by the ciphertext with its tag
        return P521_PUBLIC_KEY_LENGTH + secretLength + TAG_LENGTH;
    },

    async wrap(publicKey, secret, associatedData) {
        const { enc, ct } = await getP521HpkeSuite().seal(
            { recipientPublicKey: publicKey as CryptoKey, info: p521WrapInfo },
            secret,
            associatedData,
        );
        return concatBytes(new Uint8Array(enc), new Uint8Array(ct));
    },

    async unwrap(privateKey, wrapped, associatedData) {
        if (wrapped.byteLength <= P521_PUBLIC_KEY_LENGTH) {
            throw new EncryptionError('invalid_input', 'The wrapped key is too short');
        }
        const enc = wrapped.subarray(0, P521_PUBLIC_KEY_LENGTH);
        const ct = wrapped.subarray(P521_PUBLIC_KEY_LENGTH);
        return new Uint8Array(
            await getP521HpkeSuite().open(
                { recipientKey: privateKey as CryptoKeyPair, enc, info: p521WrapInfo },
                ct,
                associatedData,
            ),
        );
    },
};

const algorithms = new Map<number, KeyAlgorithm>([[p521.id, p521]]);

export function getKeyAlgorithm(id: number): KeyAlgorithm {
    const algorithm = algorithms.get(id);
    if (!algorithm) {
        throw new EncryptionError(
            'unsupported_algorithm',
            `Unsupported encryption algorithm ${String(id)}`,
        );
    }
    return algorithm;
}
