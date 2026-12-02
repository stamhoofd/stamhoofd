import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { column } from '@stamhoofd/node-database';
import { QueryableModel, SQL } from '@stamhoofd/node-sql';
import {
    BelcotaxSubmission as BelcotaxSubmissionStruct,
    BelcotaxSubmissionStatus,
    BelcotaxSubmittedDocument,
} from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * One bulk sent to the Belcotax API. Keeps no fiche content: only which documents went with which hash, so their
 * `belcotaxHash` can be set once Belcotax accepted it, or put back when it rejected it.
 */
export class BelcotaxSubmission extends QueryableModel {
    static table = 'belcotax_submissions';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    connectionId: string;

    /**
     * Null for a bulk of the platform connection, which can contain documents of several organizations
     */
    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    /**
     * The user who chose to send now, null when it was sent automatically
     */
    @column({ type: 'string', nullable: true })
    userId: string | null = null;

    @column({ type: 'string' })
    status = BelcotaxSubmissionStatus.InProgress;

    @column({ type: 'string', nullable: true })
    bulkId: string | null = null;

    @column({ type: 'json', decoder: new ArrayDecoder(BelcotaxSubmittedDocument) })
    documents: BelcotaxSubmittedDocument[] = [];

    /**
     * Short and without personal data: the details of a refusal only go to the developers
     */
    @column({ type: 'string', nullable: true })
    errorMessage: string | null = null;

    @column({ type: 'datetime', nullable: true })
    lastPolledAt: Date | null = null;

    @column({ type: 'datetime', nullable: true })
    finishedAt: Date | null = null;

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

    /**
     * Sending takes at most 2 minutes. A submission without bulk id that is older than this was never finished
     * (the process stopped while sending), so it no longer blocks the connection.
     */
    static abandonedAfter = 60 * 60 * 1000;

    static getAbandonedBefore() {
        return new Date(Date.now() - this.abandonedAfter);
    }

    static async getInProgress(connectionId: string, exceptId: string | null = null) {
        const query = BelcotaxSubmission.select()
            .where('connectionId', connectionId)
            .andWhere('status', BelcotaxSubmissionStatus.InProgress)
            .andWhere(
                SQL.where('bulkId', '!=', null).or(
                    'createdAt',
                    '>=',
                    BelcotaxSubmission.getAbandonedBefore(),
                ),
            );
        if (exceptId) {
            query.andWhere('id', '!=', exceptId);
        }
        return await query.first(false);
    }

    /**
     * The last bulk that could contain documents of this organization
     */
    static async getLast(connectionId: string, organizationId: string) {
        return await BelcotaxSubmission.select()
            .where('connectionId', connectionId)
            .andWhere(SQL.where('organizationId', organizationId).or('organizationId', null))
            .orderBy('createdAt', 'DESC')
            .first(false);
    }

    static async getAbandoned(connectionId: string) {
        return await BelcotaxSubmission.select()
            .where('connectionId', connectionId)
            .andWhere('status', BelcotaxSubmissionStatus.InProgress)
            .andWhere('bulkId', null)
            .andWhere('createdAt', '<', BelcotaxSubmission.getAbandonedBefore())
            .fetch();
    }

    getStructure() {
        return BelcotaxSubmissionStruct.create({
            id: this.id,
            status: this.status,
            errorMessage: this.errorMessage,
            documentCount: this.documents.length,
            createdAt: this.createdAt,
            finishedAt: this.finishedAt,
        });
    }
}
