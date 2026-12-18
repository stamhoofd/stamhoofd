import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * One encrypted item of an organization or the platform. The ciphertext itself is stored by the
 * feature that owns the item: this only ties the wrapped data keys of the item to a level.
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
     * Null for the platform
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
