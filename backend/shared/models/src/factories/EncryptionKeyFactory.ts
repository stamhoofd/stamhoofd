import { Factory } from '@stamhoofd/node-database';
import { EncryptionKeyType } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

import { EncryptionKey } from '../models/EncryptionKey.js';

type Options = {
    /**
     * Leave out for a key of the platform
     */
    organization?: { id: string } | null;
    name?: string;
    type?: EncryptionKeyType;
    createdBy?: { id: string } | null;
    createdAt?: Date;
};

/**
 * The key material is random filler: it cannot encrypt or decrypt anything.
 */
export class EncryptionKeyFactory extends Factory<Options, EncryptionKey> {
    async create(): Promise<EncryptionKey> {
        const key = new EncryptionKey();
        key.organizationId = this.options.organization?.id ?? null;
        key.name = this.options.name ?? 'Security key ' + uuidv4().slice(0, 8);
        key.type = this.options.type ?? EncryptionKeyType.HardwareKey;
        key.algorithm = 1;
        key.publicKey = 'public-key-' + uuidv4();
        key.encryptedPrivateKey = 'encrypted-private-key-' + uuidv4();
        key.prfSalt = 'prf-salt-' + uuidv4();
        key.credentialId = 'credential-' + uuidv4();
        key.credentialPublicKey = 'credential-public-key-' + uuidv4();
        key.rpId = 'example.com';
        key.createdByUserId = this.options.createdBy?.id ?? null;
        if (this.options.createdAt) {
            key.createdAt = this.options.createdAt;
        }

        await key.save();
        return key;
    }
}
