import { EncryptionError } from './EncryptionError.js';

/** Bytes as callers have them: an `ArrayBuffer`, a typed array or a Node `Buffer`. */
export type Bytes = ArrayBuffer | ArrayBufferView;

/**
 * A view on the same memory, without copying: items can be 20 MB.
 */
export function toBytes(value: Bytes, name: string): Uint8Array<ArrayBuffer> {
    if (value instanceof ArrayBuffer) {
        return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer as ArrayBuffer, value.byteOffset, value.byteLength);
    }
    throw new EncryptionError('invalid_input', `${name} must be an ArrayBuffer or a typed array`);
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
    const result = new Uint8Array(parts.reduce((length, part) => length + part.byteLength, 0));
    let offset = 0;
    for (const part of parts) {
        result.set(part, offset);
        offset += part.byteLength;
    }
    return result;
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
    return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

function uint(value: number, byteLength: 2 | 4): Uint8Array<ArrayBuffer> {
    const result = new Uint8Array(byteLength);
    const view = new DataView(result.buffer);
    if (byteLength === 2) {
        view.setUint16(0, value);
    } else {
        view.setUint32(0, value);
    }
    return result;
}

export function uint16(value: number): Uint8Array<ArrayBuffer> {
    return uint(value, 2);
}

const textEncoder = new TextEncoder();

export function utf8(value: string): Uint8Array<ArrayBuffer> {
    return textEncoder.encode(value);
}

/**
 * Encodes identifiers for use as associated data. Every field carries a presence byte and its length,
 * so two different lists of identifiers never give the same bytes (`null` differs from an empty
 * string, and `['ab', 'c']` from `['a', 'bc']`).
 */
export function encodeIdentifiers(...identifiers: (string | null)[]): Uint8Array<ArrayBuffer> {
    const parts: Uint8Array[] = [];
    for (const identifier of identifiers) {
        if (identifier === null) {
            parts.push(new Uint8Array([0]));
            continue;
        }
        const encoded = utf8(identifier);
        parts.push(new Uint8Array([1]), uint(encoded.byteLength, 4), encoded);
    }
    return concatBytes(...parts);
}

export function assertIdentifier(value: unknown, name: string): asserts value is string {
    if (typeof value !== 'string' || value.length === 0) {
        throw new EncryptionError('invalid_input', `${name} must be a non-empty string`);
    }
}

/**
 * Base64url without padding (RFC 4648 section 5), the encoding WebAuthn uses as well.
 * Only meant for keys, wraps and salts: the ciphertext of an item stays binary.
 */
export function encodeBase64Url(value: Bytes): string {
    const bytes = toBytes(value, 'value');
    let binary = '';
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function decodeBase64Url(value: string, name = 'value'): Uint8Array<ArrayBuffer> {
    if (typeof value !== 'string' || !/^[\w-]*$/.test(value) || value.length % 4 === 1) {
        throw new EncryptionError('invalid_input', `${name} is not a base64url string`);
    }
    const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
