import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * The data key of an encrypted item, wrapped for one security key.
 * Every item has exactly one wrap for every security key of its level.
 */
export class EncryptedDataKey extends QueryableModel {
    static table = 'encrypted_data_keys';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    dataId: string;

    @column({ type: 'string' })
    keyId: string;

    @column({ type: 'string' })
    wrappedKey: string;
}
