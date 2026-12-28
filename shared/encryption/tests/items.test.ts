import { describe, expect, test } from 'vitest';
import type { EncryptedItem, RecipientKey, WrappedKey } from '../src/index.js';
import {
    decodeBase64Url,
    decryptItem,
    encodeBase64Url,
    EncryptionAlgorithm,
    encryptItem,
    MAX_DATA_LENGTH,
    rewrapKeys,
    unlockPrivateKey,
    validateWrappedKey,
} from '../src/index.js';
import { createP521HpkeSuite, getKeyAlgorithm } from '../src/algorithms.js';
import { encodeIdentifiers } from '../src/bytes.js';
import { getPrivateKeyHandle } from '../src/keys.js';
import { createTestSecurityKey, tamper } from './helpers.js';

const organizationId = 'a3c1f0de-5b0e-4a44-9b57-0d0a6f1c2e11';
const otherOrganizationId = 'b7d2e9aa-1c4f-4f0b-8a3e-6e5d4c3b2a10';
const dataId = '0f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f';
const otherDataId = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const data = new TextEncoder().encode('Uittreksel uit het strafregister van Lotte Peeters');

function text(bytes: Uint8Array): string {
    return new TextDecoder().decode(bytes);
}

function wrapFor(item: EncryptedItem, keyId: string): WrappedKey {
    const wrappedKey = item.wrappedKeys.find((wrap) => wrap.keyId === keyId);
    if (!wrappedKey) {
        throw new Error(`No wrapped key for ${keyId}`);
    }
    return wrappedKey;
}

function withByteChanged(
    bytes: Uint8Array<ArrayBuffer>,
    position: number,
): Uint8Array<ArrayBuffer> {
    const copy = bytes.slice();
    copy[position < 0 ? copy.length + position : position] ^= 1;
    return copy;
}

describe('encryptItem and decryptItem', () => {
    test('round trips data of an organisation', async () => {
        const key = await createTestSecurityKey('key-1');
        const item = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: [key.recipient],
        });

        expect(item.wrappedKeys).toEqual([
            { keyId: 'key-1', algorithm: 1, wrappedKey: expect.stringMatching(/^[\w-]+$/) },
        ]);
        expect(text(item.ciphertext)).not.toContain('Lotte');
        expect(item.ciphertext).toHaveLength(1 + 32 + 12 + data.length + 16);

        const decrypted = await decryptItem({
            ciphertext: item.ciphertext,
            organizationId,
            dataId,
            wrappedKey: item.wrappedKeys[0],
            privateKey: await key.unlock(),
        });
        expect(decrypted).toEqual(data);
    });

    test('round trips platform data and empty data', async () => {
        const key = await createTestSecurityKey('key-1');
        const item = await encryptItem({
            data: new Uint8Array(0),
            organizationId: null,
            dataId,
            recipients: [key.recipient],
        });

        const decrypted = await decryptItem({
            ciphertext: item.ciphertext,
            organizationId: null,
            dataId,
            wrappedKey: item.wrappedKeys[0],
            privateKey: await key.unlock(),
        });
        expect(decrypted).toHaveLength(0);
    });

    test('uses a new symmetric key and nonce for every item', async () => {
        const key = await createTestSecurityKey('key-1');
        const first = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: [key.recipient],
        });
        const second = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: [key.recipient],
        });

        expect(encodeBase64Url(second.ciphertext)).not.toBe(encodeBase64Url(first.ciphertext));
        expect(second.wrappedKeys[0].wrappedKey).not.toBe(first.wrappedKeys[0].wrappedKey);
        // The wrapped key of one encryption does not open the other.
        const result = decryptItem({
            ciphertext: first.ciphertext,
            organizationId,
            dataId,
            wrappedKey: second.wrappedKeys[0],
            privateKey: await key.unlock(),
        });
        await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
    });

    test('gives every recipient exactly one wrapped key that only it can open', async () => {
        const keys = await Promise.all(
            ['key-1', 'key-2', 'platform-key'].map(createTestSecurityKey),
        );
        const item = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: keys.map((key) => key.recipient),
        });

        expect(item.wrappedKeys.map((wrap) => wrap.keyId)).toEqual([
            'key-1',
            'key-2',
            'platform-key',
        ]);
        expect(new Set(item.wrappedKeys.map((wrap) => wrap.wrappedKey)).size).toBe(3);

        for (const key of keys) {
            const decrypted = await decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId,
                wrappedKey: wrapFor(item, key.keyId),
                privateKey: await key.unlock(),
            });
            expect(decrypted).toEqual(data);
        }
    });

    test('the server encrypts with public keys only and the browser decrypts', async () => {
        const key = await createTestSecurityKey('key-1');
        const platformKey = await createTestSecurityKey('platform-key');

        // Server: has the stored rows and never sees a PRF output or private key.
        const publicKeys = JSON.parse(
            JSON.stringify([key.recipient, platformKey.recipient]),
        ) as RecipientKey[];
        const item = await encryptItem({
            data: Buffer.from(data),
            organizationId,
            dataId,
            recipients: publicKeys,
        });
        const stored = {
            ciphertext: Buffer.from(item.ciphertext),
            wrappedKeys: JSON.stringify(item.wrappedKeys),
        };

        // Browser: gets the ciphertext, the wrapped keys and the stored key, and touches the security key.
        const wrappedKeys = JSON.parse(stored.wrappedKeys) as WrappedKey[];
        const privateKey = await unlockPrivateKey(
            { keyId: key.keyId, ...key.stored },
            key.prfSecret,
        );
        const decrypted = await decryptItem({
            ciphertext: new Uint8Array(stored.ciphertext).buffer,
            organizationId,
            dataId,
            wrappedKey: wrappedKeys.find((wrap) => wrap.keyId === privateKey.keyId)!,
            privateKey,
        });
        expect(text(decrypted)).toBe(text(data));
    });

    describe('associated data', () => {
        test.each([
            ['another organisation', otherOrganizationId],
            ['the platform', null],
        ])('fails when decrypting for %s', async (_name, wrongOrganizationId) => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });

            const result = decryptItem({
                ciphertext: item.ciphertext,
                organizationId: wrongOrganizationId,
                dataId,
                wrappedKey: item.wrappedKeys[0],
                privateKey: await key.unlock(),
            });
            await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
        });

        test('fails when platform data is decrypted for an organisation', async () => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId: null,
                dataId,
                recipients: [key.recipient],
            });

            const result = decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId,
                wrappedKey: item.wrappedKeys[0],
                privateKey: await key.unlock(),
            });
            await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
        });

        test('fails with another data id', async () => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });

            const result = decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId: otherDataId,
                wrappedKey: item.wrappedKeys[0],
                privateKey: await key.unlock(),
            });
            await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
        });

        test('the ciphertext itself is bound to the data id, apart from the wrapped key', async () => {
            const key = await createTestSecurityKey('key-1');
            const privateKey = await key.unlock();
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });

            // Wrap the symmetric key of the item for another data id, which the public API never does.
            const algorithm = getKeyAlgorithm(key.stored.algorithm);
            const wrapped = decodeBase64Url(item.wrappedKeys[0].wrappedKey);
            const dataKey = await algorithm.unwrap(
                getPrivateKeyHandle(privateKey),
                wrapped,
                encodeIdentifiers(dataId, key.keyId),
            );
            const publicKey = await algorithm.importPublicKey(
                decodeBase64Url(key.stored.publicKey),
            );
            const moved = await algorithm.wrap(
                publicKey,
                dataKey,
                encodeIdentifiers(otherDataId, key.keyId),
            );
            const wrappedKey = { ...item.wrappedKeys[0], wrappedKey: encodeBase64Url(moved) };

            const result = decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId: otherDataId,
                wrappedKey,
                privateKey,
            });
            await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
        });

        test('fails with another key id', async () => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });

            // The same key pair, stored under another id, with the wrapped key moved to that id.
            const privateKey = await unlockPrivateKey(
                { keyId: 'key-2', ...key.stored },
                key.prfSecret,
            );
            const result = decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId,
                wrappedKey: { ...item.wrappedKeys[0], keyId: 'key-2' },
                privateKey,
            });
            await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
        });

        test('refuses a wrapped key that is labelled for another key', async () => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });

            const result = decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId,
                wrappedKey: { ...item.wrappedKeys[0], keyId: 'key-2' },
                privateKey: await key.unlock(),
            });
            await expect(result).rejects.toMatchObject({ code: 'invalid_input' });
        });
    });

    test('fails with the private key of another security key', async () => {
        const key = await createTestSecurityKey('key-1');
        const stranger = await createTestSecurityKey('key-1');
        const item = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: [key.recipient],
        });

        const result = decryptItem({
            ciphertext: item.ciphertext,
            organizationId,
            dataId,
            wrappedKey: item.wrappedKeys[0],
            privateKey: await stranger.unlock(),
        });
        await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
    });

    describe('tampering', () => {
        test.each([
            ['the key commitment', 1],
            ['the nonce', 33],
            ['the first byte of the data', 45],
            ['the last byte of the data', -17],
            ['the tag', -1],
        ])('fails when %s of the ciphertext was changed', async (_name, position) => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });

            const result = decryptItem({
                ciphertext: withByteChanged(item.ciphertext, position),
                organizationId,
                dataId,
                wrappedKey: item.wrappedKeys[0],
                privateKey: await key.unlock(),
            });
            await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
        });

        test('one ciphertext only opens with the data key it commits to', async () => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });
            const other = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });
            const privateKey = await key.unlock();

            // Only the commitment differs: the AES-GCM part is still valid for the wrapped key.
            const ciphertext = item.ciphertext.slice();
            ciphertext.set(other.ciphertext.subarray(1, 33), 1);
            const result = decryptItem({
                ciphertext,
                organizationId,
                dataId,
                wrappedKey: item.wrappedKeys[0],
                privateKey,
            });
            await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });

            // The wrapped key of another item does not open this ciphertext either.
            const swapped = decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId,
                wrappedKey: other.wrappedKeys[0],
                privateKey,
            });
            await expect(swapped).rejects.toMatchObject({ code: 'decryption_failed' });
        });

        test('fails when the ciphertext was cut short', async () => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });

            const result = decryptItem({
                ciphertext: item.ciphertext.subarray(0, -1),
                organizationId,
                dataId,
                wrappedKey: item.wrappedKeys[0],
                privateKey: await key.unlock(),
            });
            await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
        });

        test('refuses a ciphertext version it does not know', async () => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });
            const ciphertext = item.ciphertext.slice();
            ciphertext[0] = 2;

            const result = decryptItem({
                ciphertext,
                organizationId,
                dataId,
                wrappedKey: item.wrappedKeys[0],
                privateKey: await key.unlock(),
            });
            await expect(result).rejects.toMatchObject({ code: 'unsupported_algorithm' });
        });

        test.each([
            ['the encapsulated key', 10],
            ['the middle', 200],
            ['the tag', -1],
        ])('fails when %s of the wrapped key was changed', async (_name, position) => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });
            const wrappedKey = {
                ...item.wrappedKeys[0],
                wrappedKey: tamper(item.wrappedKeys[0].wrappedKey, position),
            };

            const result = decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId,
                wrappedKey,
                privateKey: await key.unlock(),
            });
            await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
        });

        test.each([0, 2, 65535, 1.5, -1])(
            'refuses a wrapped key that is stored with the unknown algorithm id %d',
            async (algorithm) => {
                const key = await createTestSecurityKey('key-1');
                const item = await encryptItem({
                    data,
                    organizationId,
                    dataId,
                    recipients: [key.recipient],
                });

                const result = decryptItem({
                    ciphertext: item.ciphertext,
                    organizationId,
                    dataId,
                    wrappedKey: { ...item.wrappedKeys[0], algorithm },
                    privateKey: await key.unlock(),
                });
                await expect(result).rejects.toMatchObject({ code: 'unsupported_algorithm' });
            },
        );

        test('the wrapped key is the HPKE output only and authenticates its algorithm id', async () => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });
            const wrapped = decodeBase64Url(item.wrappedKeys[0].wrappedKey);
            // Encapsulated P-521 key, 32 bytes of symmetric key and the tag: no algorithm id in front.
            expect(wrapped).toHaveLength(133 + 32 + 16);
            expect(wrapped[0]).toBe(4);

            const privateKey = await key.unlock();

            // Open the wrap with HPKE directly, as an algorithm with another id would.
            const open = (algorithm: number) =>
                createP521HpkeSuite().open(
                    {
                        recipientKey: getPrivateKeyHandle(privateKey) as CryptoKeyPair,
                        enc: wrapped.subarray(0, 133),
                        info: new Uint8Array([
                            ...new TextEncoder().encode('stamhoofd-encryption:wrapped-key'),
                            algorithm >> 8,
                            algorithm & 0xff,
                        ]),
                    },
                    wrapped.subarray(133),
                    encodeIdentifiers(dataId, key.keyId),
                );

            expect((await open(EncryptionAlgorithm.P521HkdfSha512Aes256Gcm)).byteLength).toBe(32);
            await expect(open(2)).rejects.toThrow();
            await expect(open(0)).rejects.toThrow();
        });
    });

    describe('limits and input', () => {
        test('encrypts and decrypts exactly 20 MB', async () => {
            expect(MAX_DATA_LENGTH).toBe(20 * 1024 * 1024);
            const key = await createTestSecurityKey('key-1');
            const large = new Uint8Array(MAX_DATA_LENGTH).fill(0x61);
            const item = await encryptItem({
                data: large,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });

            const decrypted = await decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId,
                wrappedKey: item.wrappedKeys[0],
                privateKey: await key.unlock(),
            });
            expect(decrypted.byteLength).toBe(MAX_DATA_LENGTH);
            expect(Buffer.compare(decrypted, large)).toBe(0);
        });

        test('refuses to encrypt one byte more than 20 MB', async () => {
            const key = await createTestSecurityKey('key-1');

            const result = encryptItem({
                data: new Uint8Array(MAX_DATA_LENGTH + 1),
                organizationId,
                dataId,
                recipients: [key.recipient],
            });
            await expect(result).rejects.toMatchObject({ code: 'data_too_large' });
        });

        test('refuses to decrypt a ciphertext of more than 20 MB of data', async () => {
            const key = await createTestSecurityKey('key-1');
            const item = await encryptItem({
                data,
                organizationId,
                dataId,
                recipients: [key.recipient],
            });
            const ciphertext = new Uint8Array(1 + 32 + 12 + MAX_DATA_LENGTH + 1 + 16);
            ciphertext[0] = 1;

            const result = decryptItem({
                ciphertext,
                organizationId,
                dataId,
                wrappedKey: item.wrappedKeys[0],
                privateKey: await key.unlock(),
            });
            await expect(result).rejects.toMatchObject({ code: 'data_too_large' });
        });

        test('refuses to encrypt without recipients or with a key listed twice', async () => {
            const key = await createTestSecurityKey('key-1');

            await expect(
                encryptItem({ data, organizationId, dataId, recipients: [] }),
            ).rejects.toMatchObject({ code: 'invalid_input' });
            await expect(
                encryptItem({
                    data,
                    organizationId,
                    dataId,
                    recipients: [key.recipient, key.recipient],
                }),
            ).rejects.toMatchObject({ code: 'invalid_input' });
        });

        // Web Crypto of Node imports these points, but the browser that has to unlock the key does not
        test('refuses a recipient whose public key is in the hybrid form', async () => {
            const key = await createTestSecurityKey('key-1');
            const publicKey = decodeBase64Url(key.recipient.publicKey);
            publicKey[0] = publicKey[132] % 2 === 0 ? 6 : 7;

            await expect(
                encryptItem({
                    data,
                    organizationId,
                    dataId,
                    recipients: [{ ...key.recipient, publicKey: encodeBase64Url(publicKey) }],
                }),
            ).rejects.toMatchObject({ code: 'invalid_input' });
        });

        test('refuses a recipient with a broken public key or an unknown algorithm', async () => {
            const key = await createTestSecurityKey('key-1');
            const offCurve = encodeBase64Url(new Uint8Array(133).fill(4));

            await expect(
                encryptItem({
                    data,
                    organizationId,
                    dataId,
                    recipients: [{ ...key.recipient, publicKey: 'AAAA' }],
                }),
            ).rejects.toMatchObject({ code: 'invalid_input' });
            await expect(
                encryptItem({
                    data,
                    organizationId,
                    dataId,
                    recipients: [{ ...key.recipient, publicKey: offCurve }],
                }),
            ).rejects.toMatchObject({ code: 'invalid_input' });
            await expect(
                encryptItem({
                    data,
                    organizationId,
                    dataId,
                    recipients: [{ ...key.recipient, algorithm: 2 }],
                }),
            ).rejects.toMatchObject({ code: 'unsupported_algorithm' });
        });

        test('refuses empty identifiers, so an empty organisation id is never mistaken for the platform', async () => {
            const key = await createTestSecurityKey('key-1');

            await expect(
                encryptItem({ data, organizationId: '', dataId, recipients: [key.recipient] }),
            ).rejects.toMatchObject({ code: 'invalid_input' });
            await expect(
                encryptItem({ data, organizationId, dataId: '', recipients: [key.recipient] }),
            ).rejects.toMatchObject({ code: 'invalid_input' });
            await expect(
                encryptItem({
                    data,
                    organizationId,
                    dataId,
                    recipients: [{ ...key.recipient, keyId: '' }],
                }),
            ).rejects.toMatchObject({ code: 'invalid_input' });
            await expect(
                encryptItem({
                    data,
                    organizationId: undefined as unknown as null,
                    dataId,
                    recipients: [key.recipient],
                }),
            ).rejects.toMatchObject({ code: 'invalid_input' });
        });
    });
});

describe('validateWrappedKey', () => {
    test('accepts a wrap of encryptItem and of rewrapKeys', async () => {
        const key = await createTestSecurityKey('key-1');
        const pending = await createTestSecurityKey('key-2');
        const item = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: [key.recipient],
        });
        const [rewrapped] = await rewrapKeys({
            privateKey: await key.unlock(),
            wrappedKeys: [{ dataId, ...item.wrappedKeys[0] }],
            recipient: pending.recipient,
        });

        for (const wrap of [item.wrappedKeys[0], rewrapped]) {
            expect(() => validateWrappedKey(wrap.wrappedKey, wrap.algorithm)).not.toThrow();
        }
    });

    test.each([
        ['a wrap that is too short', Buffer.alloc(180, 1).toString('base64url'), 1],
        ['a wrap that is too long', Buffer.alloc(182, 1).toString('base64url'), 1],
        ['a value that is not base64url', Buffer.alloc(181, 0xff).toString('base64'), 1],
        ['an empty value', '', 1],
    ])('rejects %s', (_, wrappedKey, algorithm) => {
        expect(() => validateWrappedKey(wrappedKey, algorithm)).toThrow(
            expect.objectContaining({ code: 'invalid_input' }),
        );
    });

    test('rejects an unknown algorithm', () => {
        expect(() => validateWrappedKey(Buffer.alloc(181, 1).toString('base64url'), 2)).toThrow(
            expect.objectContaining({ code: 'unsupported_algorithm' }),
        );
    });
});

describe('rewrapKeys', () => {
    test('makes existing items readable for a new key without touching the ciphertext', async () => {
        const activeKey = await createTestSecurityKey('key-1');
        const pendingKey = await createTestSecurityKey('key-2');
        // More items than run at the same time.
        const items = await Promise.all(
            Array.from({ length: 40 }, async (_, index) => {
                const id = `item-${index}`;
                const itemData = new TextEncoder().encode(`Document ${index}`);
                return {
                    id,
                    data: itemData,
                    ...(await encryptItem({
                        data: itemData,
                        organizationId,
                        dataId: id,
                        recipients: [activeKey.recipient],
                    })),
                };
            }),
        );

        const rewrapped = await rewrapKeys({
            privateKey: await activeKey.unlock(),
            wrappedKeys: items.map((item) => ({ dataId: item.id, ...item.wrappedKeys[0] })),
            recipient: pendingKey.recipient,
        });

        expect(rewrapped.map((wrap) => wrap.dataId)).toEqual(items.map((item) => item.id));
        expect(new Set(rewrapped.map((wrap) => `${wrap.keyId} ${wrap.algorithm}`))).toEqual(
            new Set(['key-2 1']),
        );

        const privateKey = await pendingKey.unlock();
        for (const [index, item] of items.entries()) {
            const decrypted = await decryptItem({
                ciphertext: item.ciphertext,
                organizationId,
                dataId: item.id,
                wrappedKey: rewrapped[index],
                privateKey,
            });
            expect(decrypted).toEqual(item.data);
        }
    });

    test('a platform key re-wraps data of an organisation for a new organisation key', async () => {
        const organizationKey = await createTestSecurityKey('key-1');
        const platformKey = await createTestSecurityKey('platform-key');
        const newKey = await createTestSecurityKey('key-2');
        const item = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: [organizationKey.recipient, platformKey.recipient],
        });

        const [rewrapped] = await rewrapKeys({
            privateKey: await platformKey.unlock(),
            wrappedKeys: [{ dataId, ...wrapFor(item, 'platform-key') }],
            recipient: newKey.recipient,
        });

        const decrypted = await decryptItem({
            ciphertext: item.ciphertext,
            organizationId,
            dataId,
            wrappedKey: rewrapped,
            privateKey: await newKey.unlock(),
        });
        expect(decrypted).toEqual(data);
    });

    test('keeps the wrapped key bound to its item', async () => {
        const activeKey = await createTestSecurityKey('key-1');
        const pendingKey = await createTestSecurityKey('key-2');
        const item = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: [activeKey.recipient],
        });
        const [rewrapped] = await rewrapKeys({
            privateKey: await activeKey.unlock(),
            wrappedKeys: [{ dataId, ...item.wrappedKeys[0] }],
            recipient: pendingKey.recipient,
        });

        const result = decryptItem({
            ciphertext: item.ciphertext,
            organizationId,
            dataId: otherDataId,
            wrappedKey: rewrapped,
            privateKey: await pendingKey.unlock(),
        });
        await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
    });

    test('fails for a wrapped key that is listed under another item', async () => {
        const activeKey = await createTestSecurityKey('key-1');
        const pendingKey = await createTestSecurityKey('key-2');
        const item = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: [activeKey.recipient],
        });

        const result = rewrapKeys({
            privateKey: await activeKey.unlock(),
            wrappedKeys: [{ dataId: otherDataId, ...item.wrappedKeys[0] }],
            recipient: pendingKey.recipient,
        });
        await expect(result).rejects.toMatchObject({ code: 'decryption_failed' });
    });

    test('names the item whose wrapped key cannot be opened', async () => {
        const activeKey = await createTestSecurityKey('key-1');
        const pendingKey = await createTestSecurityKey('key-2');
        const wrappedKeys = await Promise.all(
            Array.from({ length: 20 }, async (_, index) => {
                const id = `item-${index}`;
                const {
                    wrappedKeys: [wrappedKey],
                } = await encryptItem({
                    data,
                    organizationId,
                    dataId: id,
                    recipients: [activeKey.recipient],
                });
                return { dataId: id, ...wrappedKey };
            }),
        );
        wrappedKeys[17].wrappedKey = tamper(wrappedKeys[17].wrappedKey, -1);

        const result = rewrapKeys({
            privateKey: await activeKey.unlock(),
            wrappedKeys,
            recipient: pendingKey.recipient,
        });
        await expect(result).rejects.toMatchObject({
            code: 'decryption_failed',
            message: expect.stringContaining('item-17'),
        });
    });

    test('fails for wrapped keys of another key', async () => {
        const activeKey = await createTestSecurityKey('key-1');
        const otherKey = await createTestSecurityKey('key-3');
        const pendingKey = await createTestSecurityKey('key-2');
        const item = await encryptItem({
            data,
            organizationId,
            dataId,
            recipients: [activeKey.recipient, otherKey.recipient],
        });
        const privateKey = await activeKey.unlock();

        const labelledForOther = rewrapKeys({
            privateKey,
            wrappedKeys: [{ dataId, ...wrapFor(item, 'key-3') }],
            recipient: pendingKey.recipient,
        });
        await expect(labelledForOther).rejects.toMatchObject({ code: 'invalid_input' });

        const relabelled = rewrapKeys({
            privateKey,
            wrappedKeys: [{ dataId, ...wrapFor(item, 'key-3'), keyId: 'key-1' }],
            recipient: pendingKey.recipient,
        });
        await expect(relabelled).rejects.toMatchObject({ code: 'decryption_failed' });
    });

    test('returns nothing for no wrapped keys', async () => {
        const activeKey = await createTestSecurityKey('key-1');
        const pendingKey = await createTestSecurityKey('key-2');

        await expect(
            rewrapKeys({
                privateKey: await activeKey.unlock(),
                wrappedKeys: [],
                recipient: pendingKey.recipient,
            }),
        ).resolves.toEqual([]);
    });
});
