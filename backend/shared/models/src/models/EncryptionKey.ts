import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import type { EncryptionKeyType } from '@stamhoofd/structures';
import { EncryptionKey as EncryptionKeyStruct } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

/**
 * A security key (hardware key or passkey) that can decrypt the encrypted data of an organization or the platform.
 *
 * The server only holds the public key and a private key that is encrypted with a secret that never
 * leaves the physical key, so it can encrypt but never decrypt.
 */
export class EncryptionKey extends QueryableModel {
    static table = 'encryption_keys';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    /**
     * Null for the platform
     */
    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    @column({ type: 'string' })
    name: string;

    @column({ type: 'string' })
    type: EncryptionKeyType;

    /**
     * Id of the algorithm the key pair was generated for
     */
    @column({ type: 'integer' })
    algorithm: number;

    /**
     * Data keys are wrapped for this key
     */
    @column({ type: 'string' })
    publicKey: string;

    /**
     * Can only be unlocked with the PRF output of the WebAuthn credential
     */
    @column({ type: 'string' })
    encryptedPrivateKey: string;

    @column({ type: 'string' })
    prfSalt: string;

    /**
     * Base64url-encoded credential id, as returned by the authenticator.
     */
    @column({ type: 'string' })
    credentialId: string;

    /**
     * Base64url-encoded COSE public key, used to verify that someone holds the physical key.
     */
    @column({ type: 'string' })
    credentialPublicKey: string;

    @column({ type: 'integer' })
    counter = 0;

    /**
     * JSON-encoded array of AuthenticatorTransport values (or null).
     */
    @column({ type: 'string', nullable: true })
    transports: string | null = null;

    /**
     * The Relying Party ID the credential was created for. It only works on that domain.
     */
    @column({ type: 'string' })
    rpId: string;

    @column({ type: 'string', nullable: true })
    createdByUserId: string | null = null;

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    /**
     * @param organizationId null for the keys of the platform
     */
    static async getFor(organizationId: string | null): Promise<EncryptionKey[]> {
        return await EncryptionKey.select()
            .where('organizationId', organizationId)
            .orderBy('createdAt', 'ASC')
            .orderBy('id', 'ASC')
            .fetch();
    }

    getStructure(): EncryptionKeyStruct {
        return EncryptionKeyStruct.create({
            id: this.id,
            name: this.name,
            type: this.type,
            createdAt: this.createdAt,
        });
    }
}
