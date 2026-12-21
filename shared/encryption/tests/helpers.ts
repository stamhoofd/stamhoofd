import { EncryptionAlgorithm } from '../src/algorithms.js';
import { randomBytes } from '../src/bytes.js';
import type { RecipientKey } from '../src/items.js';
import type { StoredKeyPair, UnlockedPrivateKey } from '../src/keys.js';
import { createKeyPair, unlockPrivateKey } from '../src/keys.js';

export interface TestSecurityKey {
    keyId: string;
    /** What a passkey or hardware key returns from the PRF extension. */
    prfOutput: Uint8Array<ArrayBuffer>;
    stored: StoredKeyPair;
    recipient: RecipientKey;
    unlock(): Promise<UnlockedPrivateKey>;
}

/** Stands in for a security key in tests: a random PRF output replaces the WebAuthn ceremony. */
export async function createTestSecurityKey(keyId: string): Promise<TestSecurityKey> {
    const prfOutput = randomBytes(32);
    const stored = await createKeyPair(prfOutput, EncryptionAlgorithm.P521HkdfSha512Aes256Gcm);

    return {
        keyId,
        prfOutput,
        stored,
        recipient: { keyId, algorithm: stored.algorithm, publicKey: stored.publicKey },
        unlock: () => unlockPrivateKey({ keyId, ...stored }, prfOutput),
    };
}

/** Changes one byte of a base64url value. */
export function tamper(value: string, index: number): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const position = index < 0 ? value.length + index : index;
    // Flip the highest bit of the character, so the change never lands in the unused bits of the last character.
    const replacement = alphabet[alphabet.indexOf(value[position]) ^ 32];
    return value.slice(0, position) + replacement + value.slice(position + 1);
}
