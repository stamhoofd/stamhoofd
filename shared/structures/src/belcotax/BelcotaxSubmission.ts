import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';

export enum BelcotaxSubmissionStatus {
    /**
     * Sent, or being sent, and Belcotax did not decide yet
     */
    InProgress = 'InProgress',
    Accepted = 'Accepted',
    Rejected = 'Rejected',
    /**
     * No answer of Belcotax: it could not be reached, or the connection expired before the result was known
     */
    Failed = 'Failed',
}

/**
 * One document in a bulk, with the hash of the fiche that was sent. A null hash is a cancellation of its fiche.
 */
export class BelcotaxSubmittedDocument extends AutoEncoder {
    @field({ decoder: StringDecoder })
    documentId: string;

    @field({ decoder: StringDecoder, nullable: true })
    hash: string | null = null;

    /**
     * The `belcotaxHash` of the document before this bulk, put back when Belcotax rejects the bulk
     */
    @field({ decoder: StringDecoder, nullable: true })
    previousHash: string | null = null;
}
