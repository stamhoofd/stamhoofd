import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * A resource (a member, an order, a webshop...) that contains an uploaded file.
 */
export class UploadedFileReference extends QueryableModel {
    static table = 'uploaded_file_references';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    fileId: string;

    /**
     * The table of the resource
     */
    @column({ type: 'string' })
    resourceType: string;

    @column({ type: 'string' })
    resourceId: string;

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
