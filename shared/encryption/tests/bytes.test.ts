import { describe, expect, test } from 'vitest';
import { decodeBase64Url, encodeBase64Url, encodeIdentifiers } from '../src/bytes.js';
import { EncryptionError } from '../src/EncryptionError.js';

describe('base64url', () => {
    test('round trips every byte value without padding or unsafe characters', () => {
        const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);

        for (const length of [0, 1, 2, 3, 255, 256]) {
            const encoded = encodeBase64Url(bytes.subarray(0, length));
            expect(encoded).toMatch(/^[\w-]*$/);
            expect(decodeBase64Url(encoded)).toEqual(bytes.slice(0, length));
        }
    });

    test('encodes like RFC 4648', () => {
        expect(encodeBase64Url(new Uint8Array([0xfb, 0xff]))).toBe('-_8');
        expect(encodeBase64Url(new TextEncoder().encode('foobar'))).toBe('Zm9vYmFy');
    });

    test.each(['a+b/', 'YQ==', 'a b', 'a', 'é'])('rejects %j', (value) => {
        expect(() => decodeBase64Url(value)).toThrow(EncryptionError);
    });
});

describe('encodeIdentifiers', () => {
    test('gives different bytes for lists that concatenate to the same text', () => {
        const encodings = [
            encodeIdentifiers('ab', 'c'),
            encodeIdentifiers('a', 'bc'),
            encodeIdentifiers('abc', ''),
            encodeIdentifiers(null, 'abc'),
            encodeIdentifiers('', 'abc'),
            encodeIdentifiers('abc'),
        ].map((bytes) => encodeBase64Url(bytes));

        expect(new Set(encodings).size).toBe(encodings.length);
    });
});
