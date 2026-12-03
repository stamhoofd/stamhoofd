import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';

/**
 * A file we stored in the file storage. The id is the id of the File structure.
 *
 * Which resources use the file is kept in UploadedFileReference. A file without references is no
 * longer needed.
 */
export class UploadedFile extends QueryableModel {
    static table = 'uploaded_files';

    @column({ primary: true, type: 'string' })
    id!: string;

    @column({ type: 'string' })
    server: string;

    @column({ type: 'string' })
    path: string;

    @column({ type: 'boolean' })
    isPrivate = false;

    /**
     * The organization the file was uploaded for, if any
     */
    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    /**
     * The user who uploaded the file, if any
     */
    @column({ type: 'string', nullable: true })
    userId: string | null = null;

    @column({ type: 'integer' })
    size = 0;

    /**
     * Set when a resource stopped referring to this file: it was used, so it is deleted as soon
     * as nothing refers to it. An upload that was never used is kept for a while.
     */
    @column({ type: 'datetime', nullable: true })
    unlinkedAt: Date | null = null;

    /**
     * Set when we started removing the file from the file storage. It can no longer be used.
     */
    @column({ type: 'datetime', nullable: true })
    deletedAt: Date | null = null;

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
