import { column } from '@stamhoofd/node-database';
import { DocumentData, DocumentStatus, Document as DocumentStruct } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

import { SimpleError } from '@stamhoofd/common-errors';
import { QueryableModel } from '@stamhoofd/node-sql';

export class Document extends QueryableModel {
    static table = 'documents';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'string' })
    templateId: string;

    /**
     * Used to give a member access to the document
     */
    @column({ type: 'string', nullable: true })
    memberId: string | null = null;

    /**
     * Used to identify document already created for a registration (= to update it)
     */
    @column({ type: 'string', nullable: true })
    registrationId: string | null = null;

    /**
     * Set when the certificate of a registration is split between multiple debtors: the id of the parent this document is issued to
     */
    @column({ type: 'string', nullable: true })
    parentId: string | null = null;

    @column({ type: 'string' })
    status = DocumentStatus.Draft;

    @column({ type: 'boolean' })
    isLocked = false;

    /**
     * Assigned when exporting the document
     */
    @column({ type: 'integer', nullable: true })
    number: number | null = null;

    /**
     * Settings of the document. This information is public
     */
    @column({ type: 'json', decoder: DocumentData })
    data = DocumentData.create({});

    /**
     * Hash of the fiche Belcotax accepted for this document, null when Belcotax has none (never sent, or cancelled),
     * or `Document.belcotaxUnknownHash` from the moment a bulk with it is sent until Belcotax accepted or rejected it
     */
    @column({ type: 'string', nullable: true })
    belcotaxHash: string | null = null;

    /**
     * Set before a bulk is sent, so a bulk that fails or stops halfway is never taken for one Belcotax did not get.
     * Never equal to an expected hash, so the document is sent or cancelled again.
     */
    static readonly belcotaxUnknownHash = 'unknown';

    /**
     * Hash of the fiche Belcotax refused for this document, or `Document.belcotaxCancellationHash`. The same fiche is
     * not sent again automatically: Belcotax refuses a whole bulk, so it would hold up all other documents every night.
     */
    @column({ type: 'string', nullable: true })
    belcotaxRefusedHash: string | null = null;

    static readonly belcotaxCancellationHash = 'cancellation';

    @column({ type: 'datetime' })
    createdAt: Date = new Date();

    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;

    override save(
        options?: Parameters<QueryableModel['save']>[0] & { forceSave?: boolean },
    ): Promise<boolean> {
        if (!options?.forceSave && this.isLocked) {
            throw new SimpleError({
                code: 'locked',
                message: 'Document is locked',
                human: $t('%1Uc'),
            });
        }

        return super.save(options);
    }

    getStructure() {
        return DocumentStruct.create(this);
    }
}
