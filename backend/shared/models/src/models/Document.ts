import { column } from '@stamhoofd/node-database';
import { DocumentData, DocumentStatus, Document as DocumentStruct } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

import { SimpleError } from '@stamhoofd/common-errors';
import type { SQLWhere } from '@stamhoofd/node-sql';
import { QueryableModel, SQL } from '@stamhoofd/node-sql';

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
     * Hash of the fiche Belcotax accepted for this document, null when Belcotax has none (never sent, or cancelled)
     */
    @column({ type: 'string', nullable: true })
    belcotaxHash: string | null = null;

    /**
     * Hash of the fiche Belcotax should have, null when it should have none. Only set for fiscal templates that are
     * sent to the Belcotax API, and kept up to date by the API on every change of the document or its template.
     */
    @column({ type: 'string', nullable: true })
    belcotaxExpectedHash: string | null = null;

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

    /**
     * Null when Belcotax has nothing and should have nothing for this document
     */
    get isBelcotaxUpToDate(): boolean | null {
        if (this.belcotaxHash === null && this.belcotaxExpectedHash === null) {
            return null;
        }
        return this.belcotaxHash === this.belcotaxExpectedHash;
    }

    /**
     * Documents whose fiche in Belcotax differs from what it should be: `NOT (belcotaxExpectedHash <=> belcotaxHash)`
     */
    static whereBelcotaxPending(): SQLWhere {
        return SQL.where(SQL.column('belcotaxExpectedHash'), '!=', SQL.column('belcotaxHash'))
            .or(SQL.where('belcotaxExpectedHash', null).and('belcotaxHash', '!=', null))
            .or(SQL.where('belcotaxExpectedHash', '!=', null).and('belcotaxHash', null));
    }

    getStructure() {
        return DocumentStruct.create(this);
    }
}
