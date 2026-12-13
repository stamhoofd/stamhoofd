import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';

/**
 * The data key of an encrypted item, wrapped for one security key.
 *
 * The table has a composite primary key (dataId, keyId), which models do not support: only dataId
 * is marked as primary. Updating or deleting through the model would therefore hit every wrap of
 * the item, so both are blocked. Rows never change, and are removed by deleting the item or the key.
 */
export class EncryptedDataKey extends QueryableModel {
    static table = 'encrypted_data_keys';

    @column({ primary: true, type: 'string' })
    dataId: string;

    @column({ type: 'string' })
    keyId: string;

    @column({ type: 'string' })
    wrappedKey: string;

    async save(options?: { skipMarkSaved?: boolean; skipSendEvents?: boolean }): Promise<boolean> {
        if (this.existsInDatabase) {
            throw new Error('A wrapped data key cannot be updated');
        }
        return await super.save(options);
    }

    async delete(): Promise<void> {
        throw new Error(
            'A wrapped data key cannot be deleted on its own: delete the encrypted data or the encryption key',
        );
    }
}
