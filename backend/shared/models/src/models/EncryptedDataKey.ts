import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * The symmetric key of one EncryptedData item, wrapped for one EncryptionKey. Unique per
 * item and key, and deleted together with either of them.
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

    /**
     * The key this wrap is for. For data of an organization this can be a key of the
     * platform.
     */
    @column({ type: 'string' })
    keyId: string;

    /**
     * Identifies the algorithms the key was wrapped with. Opaque to the server.
     */
    @column({ type: 'integer' })
    algorithm: number;

    /**
     * The wrapped symmetric key, without the algorithm: that is stored in `algorithm`.
     */
    @column({ type: 'string' })
    wrappedKey: string;
}
