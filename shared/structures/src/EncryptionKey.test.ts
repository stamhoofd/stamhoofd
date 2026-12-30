import { ObjectData } from '@stamhoofd/common-encoding';

import {
    EncryptionKey,
    EncryptionKeyChallengePurpose,
    EncryptionKeyChallengeRequest,
    EncryptionKeyType,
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
});
