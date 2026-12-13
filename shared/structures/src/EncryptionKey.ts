import {
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';

export enum EncryptionKeyType {
    /**
     * Bound to one physical device (e.g. a YubiKey)
     */
    HardwareKey = 'hardwareKey',

    /**
     * Synced between the devices of a password manager or cloud account
     */
    Passkey = 'passkey',
}

export function getEncryptionKeyTypeName(type: EncryptionKeyType): string {
    switch (type) {
        case EncryptionKeyType.HardwareKey:
            return $t('Hardwaresleutel');
        case EncryptionKeyType.Passkey:
            return $t('%Zhp');
    }
}

/**
 * A security key that can decrypt the encrypted data of an organization or the platform.
 */
export class EncryptionKey extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id = '';

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: new EnumDecoder(EncryptionKeyType) })
    type = EncryptionKeyType.HardwareKey;

    @field({ decoder: DateDecoder })
    createdAt = new Date();

    get icon() {
        switch (this.type) {
            case EncryptionKeyType.HardwareKey:
                return 'security-key';
            case EncryptionKeyType.Passkey:
                return 'key';
        }
    }
}
