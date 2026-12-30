import {
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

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

export class BelcotaxSubmitRequest extends AutoEncoder {
    /**
     * Only this document, also when Belcotax refused it before. Null for all pending documents of the template.
     */
    @field({ decoder: StringDecoder, nullable: true })
    documentId: string | null = null;
}

/**
 * A bulk as shown to an administrator, without its documents
 */
export class BelcotaxSubmission extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: new EnumDecoder(BelcotaxSubmissionStatus) })
    status = BelcotaxSubmissionStatus.InProgress;

    /**
     * Short and without personal data
     */
    @field({ decoder: StringDecoder, nullable: true })
    errorMessage: string | null = null;

    @field({ decoder: IntegerDecoder })
    documentCount = 0;

    @field({ decoder: DateDecoder })
    createdAt = new Date();

    @field({ decoder: DateDecoder, nullable: true })
    finishedAt: Date | null = null;
}
