import { ObjectData } from '@stamhoofd/common-encoding';

import {
    EncryptedDataKey,
    EncryptedItem,
    EncryptedItemKeys,
    EncryptionKey,
    EncryptionKeyChallengePurpose,
    EncryptionKeyChallengeRequest,
    EncryptionKeyType,
    EncryptionKeyUnlockData,
    EncryptionPublicKey,
    EncryptionPublicKeys,
} from './EncryptionKey.js';
import { Version } from './Version.js';

describe('EncryptionKey', () => {
    test('a key without approval is pending', () => {
        const key = EncryptionKey.create({ name: 'YubiKey', type: EncryptionKeyType.HardwareKey });
        expect(key.isPending).toBe(true);

        key.approvedAt = new Date();
        expect(key.isPending).toBe(false);
    });

    test('a key survives encoding and decoding', () => {
        const key = EncryptionKey.create({
            id: '8a0c1a0e-7c1f-4a5e-9a57-3a5f0d6b2c11',
            organizationId: null,
            name: 'Passkey van het secretariaat',
            type: EncryptionKeyType.Passkey,
            algorithm: 1,
            publicKey: 'public-key',
            approvedAt: new Date(2026, 0, 1),
        });

        const decoded = EncryptionKey.decode(
            new ObjectData(key.encode({ version: Version }), { version: Version }),
        );
        expect(decoded).toEqual(key);
    });

    test('a challenge request without purpose is a registration', () => {
        // Older clients keep working when more purposes are added
        const decoded = EncryptionKeyChallengeRequest.decode(
            new ObjectData({}, { version: Version }),
        );
        expect(decoded.purpose).toBe(EncryptionKeyChallengePurpose.Registration);
    });

    test('an unknown challenge purpose is refused', () => {
        expect(() =>
            EncryptionKeyChallengeRequest.decode(
                new ObjectData({ purpose: 'login' }, { version: Version }),
            ),
        ).toThrow();
    });

    test('public keys survive encoding and decoding', () => {
        const keys = EncryptionPublicKeys.create({
            organizationId: '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b',
            keys: [
                EncryptionPublicKey.create({
                    id: '8a0c1a0e-7c1f-4a5e-9a57-3a5f0d6b2c11',
                    organizationId: '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b',
                    algorithm: 1,
                    publicKey: 'public-key',
                }),
                EncryptionPublicKey.create({
                    id: '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d',
                    organizationId: null,
                    algorithm: 1,
                    publicKey: 'platform-public-key',
                }),
            ],
        });

        const decoded = EncryptionPublicKeys.decode(
            new ObjectData(keys.encode({ version: Version }), { version: Version }),
        );
        expect(decoded).toEqual(keys);
    });

    test('unlock data survives encoding and decoding', () => {
        const data = EncryptionKeyUnlockData.create({
            id: '8a0c1a0e-7c1f-4a5e-9a57-3a5f0d6b2c11',
            organizationId: null,
            name: 'YubiKey',
            type: EncryptionKeyType.HardwareKey,
            algorithm: 1,
            publicKey: 'public-key',
            encryptedPrivateKey: 'encrypted-private-key',
            prfSalt: 'salt',
            credentialId: 'credential',
            transports: ['usb', 'nfc'],
            rpId: 'stamhoofd.test',
        });

        const decoded = EncryptionKeyUnlockData.decode(
            new ObjectData(data.encode({ version: Version }), { version: Version }),
        );
        expect(decoded).toEqual(data);
    });

    test('an encrypted item survives encoding and decoding, and its keys decode without the ciphertext', () => {
        const item = EncryptedItem.create({
            dataId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
            organizationId: null,
            ciphertext: 'ciphertext',
            wrappedKeys: [
                EncryptedDataKey.create({
                    keyId: '8a0c1a0e-7c1f-4a5e-9a57-3a5f0d6b2c11',
                    algorithm: 1,
                    wrappedKey: 'wrapped',
                }),
            ],
        });
        const encoded = item.encode({ version: Version });

        expect(EncryptedItem.decode(new ObjectData(encoded, { version: Version }))).toEqual(item);

        const keys = EncryptedItemKeys.decode(new ObjectData(encoded, { version: Version }));
        expect(keys).not.toBeInstanceOf(EncryptedItem);
        expect(keys.dataId).toBe(item.dataId);
        expect(keys.wrappedKeys).toEqual(item.wrappedKeys);
    });
});
