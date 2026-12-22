import { reactive, readonly, ref } from '@vue/reactivity';
import { describe, expect, test } from 'vitest';
import {
    decodeBase64Url,
    EncryptionAlgorithm,
    EncryptionError,
    generatePrfSalt,
    unlockPrivateKey,
    validatePublicKey,
} from '../src/index.js';
import { createKeyPair, getPrivateKeyHandle } from '../src/keys.js';
import { createTestSecurityKey, tamper } from './helpers.js';

const algorithm = EncryptionAlgorithm.P521HkdfSha512Aes256Gcm;

describe('generatePrfSalt', () => {
    test('gives 32 random bytes as base64url', () => {
        const salt = generatePrfSalt();

        expect(decodeBase64Url(salt)).toHaveLength(32);
        expect(generatePrfSalt()).not.toBe(salt);
    });
});

describe('createKeyPair', () => {
    test('returns the serialised form the server stores', async () => {
        const key = await createTestSecurityKey('key-1');

        expect(Object.keys(key.stored).sort()).toEqual([
            'algorithm',
            'encryptedPrivateKey',
            'publicKey',
        ]);
        expect(key.stored.algorithm).toBe(1);
        expect(decodeBase64Url(key.stored.publicKey)).toHaveLength(133);
        expect(key.stored.encryptedPrivateKey).toMatch(/^[\w-]+$/);
    });

    test('creates a new random key pair every time, also for the same PRF output', async () => {
        const prfOutput = new Uint8Array(32).fill(7);
        const first = await createKeyPair(prfOutput, algorithm);
        const second = await createKeyPair(prfOutput, algorithm);

        expect(second.publicKey).not.toBe(first.publicKey);
        expect(second.encryptedPrivateKey).not.toBe(first.encryptedPrivateKey);
    });

    test.each([0, 31, 33, 64])('rejects a PRF output of %i bytes', async (length) => {
        await expect(createKeyPair(new Uint8Array(length), algorithm)).rejects.toMatchObject({
            code: 'invalid_input',
        });
    });

    test('rejects an unknown algorithm', async () => {
        await expect(
            createKeyPair(new Uint8Array(32), 2 as EncryptionAlgorithm),
        ).rejects.toMatchObject({ code: 'unsupported_algorithm' });
    });
});

describe('validatePublicKey', () => {
    test('accepts the public key of a new key pair', async () => {
        const key = await createTestSecurityKey('key-1');

        await expect(validatePublicKey(key.stored.publicKey, algorithm)).resolves.toBeUndefined();
    });

    test.each([
        ['a key of another length', (publicKey: string) => publicKey.slice(0, -4)],
        ['a point that is not on the curve', (publicKey: string) => tamper(publicKey, 10)],
        ['a value that is not base64url', () => 'not base64url!'],
        ['an empty value', () => ''],
    ])('rejects %s', async (_, change) => {
        const key = await createTestSecurityKey('key-1');

        await expect(
            validatePublicKey(change(key.stored.publicKey), algorithm),
        ).rejects.toMatchObject({
            code: 'invalid_input',
        });
    });

    test.each([0, 2, 65535])('rejects the unknown algorithm %i', async (unknown) => {
        const key = await createTestSecurityKey('key-1');

        await expect(validatePublicKey(key.stored.publicKey, unknown)).rejects.toMatchObject({
            code: 'unsupported_algorithm',
        });
    });
});

describe('unlockPrivateKey', () => {
    test('accepts the PRF output as ArrayBuffer, typed array or Buffer', async () => {
        const key = await createTestSecurityKey('key-1');
        const input = { keyId: key.keyId, ...key.stored };

        await expect(unlockPrivateKey(input, key.prfOutput.buffer)).resolves.toMatchObject({
            keyId: 'key-1',
            algorithm,
        });
        await expect(unlockPrivateKey(input, Buffer.from(key.prfOutput))).resolves.toMatchObject({
            keyId: 'key-1',
            algorithm,
        });
    });

    test('keeps the key material out of reach', async () => {
        const key = await createTestSecurityKey('key-1');
        const unlocked = await key.unlock();

        expect(JSON.parse(JSON.stringify(unlocked))).toEqual({ keyId: 'key-1', algorithm });
        const handle = getPrivateKeyHandle(unlocked) as CryptoKeyPair;
        expect(handle.privateKey.extractable).toBe(false);
        await expect(
            globalThis.crypto.subtle.exportKey('pkcs8', handle.privateKey),
        ).rejects.toThrow();
    });

    test('stays usable when the frontend keeps it in Vue state', async () => {
        const key = await createTestSecurityKey('key-1');
        const unlocked = await key.unlock();
        const handle = getPrivateKeyHandle(unlocked);

        const state = reactive({ privateKey: unlocked });
        const selected = ref(unlocked);

        expect(getPrivateKeyHandle(state.privateKey)).toBe(handle);
        expect(getPrivateKeyHandle(selected.value)).toBe(handle);
        expect(getPrivateKeyHandle(readonly(state).privateKey)).toBe(handle);
    });

    test('fails with the PRF output of another security key', async () => {
        const key = await createTestSecurityKey('key-1');
        const other = await createTestSecurityKey('key-2');

        await expect(
            unlockPrivateKey({ keyId: key.keyId, ...key.stored }, other.prfOutput),
        ).rejects.toMatchObject({ code: 'decryption_failed' });
    });

    test.each([0, 20, -1])(
        'fails when the encrypted private key was changed at position %i',
        async (position) => {
            const key = await createTestSecurityKey('key-1');
            const stored = {
                ...key.stored,
                encryptedPrivateKey: tamper(key.stored.encryptedPrivateKey, position),
            };

            await expect(
                unlockPrivateKey({ keyId: key.keyId, ...stored }, key.prfOutput),
            ).rejects.toMatchObject({ code: 'decryption_failed' });
        },
    );

    test('fails when the public key was replaced by the one of another key', async () => {
        const key = await createTestSecurityKey('key-1');
        const other = await createTestSecurityKey('key-2');
        const stored = { ...key.stored, publicKey: other.stored.publicKey };

        await expect(
            unlockPrivateKey({ keyId: key.keyId, ...stored }, key.prfOutput),
        ).rejects.toMatchObject({ code: 'decryption_failed' });
    });

    test('rejects an unknown algorithm', async () => {
        const key = await createTestSecurityKey('key-1');

        const result = unlockPrivateKey(
            { keyId: key.keyId, ...key.stored, algorithm: 2 },
            key.prfOutput,
        );
        await expect(result).rejects.toBeInstanceOf(EncryptionError);
        await expect(result).rejects.toMatchObject({ code: 'unsupported_algorithm' });
    });

    test('never puts key material in an error', async () => {
        const key = await createTestSecurityKey('key-1');
        const other = await createTestSecurityKey('key-2');

        const error: unknown = await unlockPrivateKey(
            { keyId: key.keyId, ...key.stored },
            other.prfOutput,
        ).catch((caught: unknown) => caught);
        const text = `${String(error)} ${JSON.stringify(error)} ${String((error as Error).cause)}`;
        expect(text).not.toContain(key.stored.encryptedPrivateKey);
        expect(text).not.toContain(Buffer.from(other.prfOutput).toString('base64url'));
    });
});
