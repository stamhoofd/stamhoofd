import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    StringDecoder,
    field,
} from '@stamhoofd/common-encoding';

import { EncryptedItemKeys } from '../EncryptionKey.js';
import {
    JudicialRecordReviewAction,
    JudicialRecordReviewDetails,
    JudicialRecordReviewDecision,
} from '../members/JudicialRecordReview.js';

/** The submitted action may remove the record without persisting a decision. */
export class JudicialRecordReviewRequest extends AutoEncoder {
    @field({ decoder: new EnumDecoder(JudicialRecordReviewAction) })
    reviewDecision: JudicialRecordReviewAction;

    /** The reason for a rejection for now. */
    @field({ decoder: StringDecoder, nullable: true })
    comment: string | null = null;

    /**
     * `JudicialRecordReviewView.recordId` of the extract the reviewer looked at, so a decision never lands on
     * a newer one. Null for clients that do not know it.
     */
    @field({ decoder: StringDecoder, nullable: true, ...NextVersion })
    recordId: string | null = null;
}

/**
 * A delivered extract as the reviewer sees it.
 *
 * Separate from `MemberJudicialRecord` because it carries what only a reviewer may read: who decided before,
 * and what they wrote down. The member blob carries the status alone.
 */
export class JudicialRecordReviewView extends AutoEncoder {
    /** Send this along with the decision. Every delivery has its own id. */
    @field({ decoder: StringDecoder, nullable: true, ...NextVersion })
    recordId: string | null = null;

    @field({ decoder: new EnumDecoder(JudicialRecordReviewDecision) })
    reviewDecision: JudicialRecordReviewDecision;

    /** Null exactly while nobody has looked at it yet. */
    @field({ decoder: JudicialRecordReviewDetails, nullable: true })
    reviewDetails: JudicialRecordReviewDetails | null = null;

    @field({ decoder: DateDecoder, nullable: true })
    reviewedAt: Date | null = null;

    /** Whether there is still a document to fetch. A decision removes it, and so does the retention window. */
    @field({ decoder: BooleanDecoder })
    hasDocument = false;

    /**
     * What opens the document with a security key. Null without a document, and for an extract that was
     * delivered before documents were encrypted.
     */
    @field({ decoder: EncryptedItemKeys, nullable: true, ...NextVersion })
    encryption: EncryptedItemKeys | null = null;

    /** When the extract was delivered, so a reviewer can see how long it has been waiting. */
    @field({ decoder: DateDecoder })
    deliveredAt: Date;
}
