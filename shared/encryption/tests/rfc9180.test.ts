import { describe, expect, test } from 'vitest';
import { createP521HpkeSuite } from '../src/algorithms.js';

function hex(value: string): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(value.match(/.{2}/g) ?? [], (byte) => Number.parseInt(byte, 16));
}

function toHex(value: ArrayBuffer): string {
    return Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * RFC 9180, appendix A.6.1: DHKEM(P-521, HKDF-SHA512), HKDF-SHA512, AES-256-GCM in base mode.
 * Proves that the suite this package builds is the one of the RFC.
 */
const vector = {
    info: '4f6465206f6e2061204772656369616e2055726e',
    ikmE: '7f06ab8215105fc46aceeb2e3dc5028b44364f960426eb0d8e4026c2f8b5d7e7a986688f1591abf5ab753c357a5d6f0440414b4ed4ede71317772ac98d9239f70904',
    ikmR: '2ad954bbe39b7122529f7dde780bff626cd97f850d0784a432784e69d86eccaade43b6c10a8ffdb94bf943c6da479db137914ec835a7e715e36e45e29b587bab3bf1',
    pkRm: '0401b45498c1714e2dce167d3caf162e45e0642afc7ed435df7902ccae0e84ba0f7d373f646b7738bbbdca11ed91bdeae3cdcba3301f2457be452f271fa6837580e661012af49583a62e48d44bed350c7118c0d8dc861c238c72a2bda17f64704f464b57338e7f40b60959480c0e58e6559b190d81663ed816e523b6b6a418f66d2451ec64',
    enc: '040138b385ca16bb0d5fa0c0665fbbd7e69e3ee29f63991d3e9b5fa740aab8900aaeed46ed73a49055758425a0ce36507c54b29cc5b85a5cee6bae0cf1c21f2731ece2013dc3fb7c8d21654bb161b463962ca19e8c654ff24c94dd2898de12051f1ed0692237fb02b2f8d1dc1c73e9b366b529eb436e98a996ee522aef863dd5739d2f29b0',
    pt: '4265617574792069732074727574682c20747275746820626561757479',
    aad: '436f756e742d30',
    ct: '170f8beddfe949b75ef9c387e201baf4132fa7374593dfafa90768788b7b2b200aafcc6d80ea4c795a7c5b841a',
};

describe('RFC 9180 test vector A.6.1', () => {
    test('the suite seals and opens the first message of the vector', async () => {
        const suite = createP521HpkeSuite();
        const recipient = await suite.kem.deriveKeyPair(hex(vector.ikmR));
        expect(toHex(await suite.kem.serializePublicKey(recipient.publicKey))).toBe(vector.pkRm);

        const sender = await suite.createSenderContext({
            recipientPublicKey: recipient.publicKey,
            info: hex(vector.info),
            ekm: hex(vector.ikmE),
        });
        expect(toHex(sender.enc)).toBe(vector.enc);
        expect(toHex(await sender.seal(hex(vector.pt), hex(vector.aad)))).toBe(vector.ct);

        const opened = await suite.open(
            { recipientKey: recipient, enc: hex(vector.enc), info: hex(vector.info) },
            hex(vector.ct),
            hex(vector.aad),
        );
        expect(toHex(opened)).toBe(vector.pt);
    });
});
