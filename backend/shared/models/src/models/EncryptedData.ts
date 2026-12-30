import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * One item that is encrypted for the security keys of its level. The ciphertext itself is
 * stored by the feature that owns it, together with the id of this item.
 *
 * Every item has exactly one EncryptedDataKey for every active EncryptionKey of its level,
 * and an item of an organization also one for every active key of the platform.
 */
export class EncryptedData extends QueryableModel {
    static table = 'encrypted_data';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    /**
     * NULL for data of the platform.
     */
    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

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
}
