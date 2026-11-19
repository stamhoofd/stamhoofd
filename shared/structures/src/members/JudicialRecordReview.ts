import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    StringDecoder,
    field,
} from '@stamhoofd/common-encoding';

/**
 * The outcome a reviewer gave a delivered extract, or that nobody has looked at it yet.
 *
 * Several of these collapse into one `JudicialRecordStatus`, which is the status the rest of the system acts on.
 * The distinction is kept here so a list can still be filtered on the specific outcome without that becoming a
 * second permanent wire enum alongside `JudicialRecordStatus`.
 */
export enum JudicialRecordReviewDecision {
    /** Delivered and waiting: nobody has looked at it. */
    UnderReview = 'UnderReview',

    /** Approved. */
    Ok = 'Ok',

    /** Approved, with conditions a reviewer wrote down. The member may act. */
    ConditionallyAccepted = 'ConditionallyAccepted',

    /** Refused for now. The member has to deliver another extract. */
    TemporarilyRejected = 'TemporarilyRejected',

    /** Refused. */
    PermanentlyRejected = 'PermanentlyRejected',
}

/**
 * How much a reviewer may write down.
 *
 * Enforced on the backend as well as on the textarea: the comment is the condition a conditional acceptance
 * rests on, so it has to be long enough to state one, and a request is not what decides that.
 */
export const JUDICIAL_RECORD_MAX_COMMENT_LENGTH = 1000;

/**
 * The outcomes a reviewer can pick, in the order they are offered.
 *
 * `UnderReview` is not among them: it is the absence of a decision, so a reviewer cannot choose it.
 */
export const judicialRecordReviewOutcomes: readonly JudicialRecordReviewDecision[] = [
    JudicialRecordReviewDecision.Ok,
    JudicialRecordReviewDecision.ConditionallyAccepted,
    JudicialRecordReviewDecision.TemporarilyRejected,
    JudicialRecordReviewDecision.PermanentlyRejected,
];

/**
 * The outcomes whose comment is the decision rather than a note about it.
 *
 * A conditional acceptance rests on the conditions, and a rejection for now on what the member has to deliver
 * instead, so neither says anything without one. An approval and a rejection for good carry no comment at all:
 * what the member has to know is the status itself.
 */
export const JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT: readonly JudicialRecordReviewDecision[] = [
    JudicialRecordReviewDecision.ConditionallyAccepted,
    JudicialRecordReviewDecision.TemporarilyRejected,
];

/**
 * Who gave a member's standing record its outcome.
 *
 * A dimension of its own rather than a field on the record: "approved by the checks" and "approved by a
 * person" are the same `Ok` to everything that acts on the status, and the reviewer's name is behind a right
 * that most readers of the status do not hold.
 */
export enum JudicialRecordReviewedBy {
    /** The automatic checks settled it, and nobody looked. */
    Automatic = 'Automatic',

    /** A reviewer acting for an organization decided. */
    Organization = 'Organization',

    /** A reviewer acting for the platform decided. */
    Platform = 'Platform',
}

/** Why a stored extract is no longer there. */
export enum JudicialRecordFileRemovedReason {
    /** A reviewer decided, so the document is not needed any more. */
    Reviewed = 'Reviewed',

    /** Nobody reviewed it within the retention window. */
    Retention = 'Retention',

    /** The member asked for it to be removed. */
    MemberRequest = 'MemberRequest',
}

/**
 * Who reviewed an extract, and what they decided.
 *
 * The reviewer's name, email and organization are copied rather than referenced: the audit has to stay readable
 * after that user is renamed, loses the permission or is deleted.
 */
export class JudicialRecordReviewDetails extends AutoEncoder {
    @field({ decoder: StringDecoder, nullable: true })
    userId: string | null = null;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: StringDecoder })
    email = '';

    /**
     * The organization the reviewer acted for, null on the platform.
     *
     * Audit only. An approval is a fact about a person, so it is never scoped to this organization.
     */
    @field({ decoder: StringDecoder, nullable: true })
    organizationId: string | null = null;

    /** The condition on a conditional acceptance, or the reason for a rejection. */
    @field({ decoder: StringDecoder, nullable: true })
    comment: string | null = null;
}

/**
 * A member's current judicial record, as much of it as deciding their status needs.
 *
 * This is on the member blob, which a member reads about themselves as well as an administrator, so it carries
 * nothing a member may not see. The reviewer's name and organization stay out of it; the comment does not,
 * because it is the condition or the reason behind the decision rather than a note about the member.
 */
export class MemberJudicialRecord extends AutoEncoder {
    @field({ decoder: new EnumDecoder(JudicialRecordReviewDecision) })
    reviewDecision: JudicialRecordReviewDecision;

    /**
     * Whether the member is still the person the extract was drawn up for.
     *
     * Carries the comparison rather than the hashes, so that nothing outside the backend can derive one.
     */
    @field({ decoder: BooleanDecoder })
    identityMatches = true;

    /** When the extract was uploaded. */
    @field({ decoder: DateDecoder })
    deliveredAt = new Date();

    /** When a reviewer decided, null while nobody has looked. */
    @field({ decoder: DateDecoder, nullable: true })
    reviewedAt: Date | null = null;

    /**
     * Whether the document is still there to be looked at.
     *
     * Not the same question as `reviewDecision === UnderReview`: the retention window removes the document from a
     * record nobody got to, which leaves a review that can no longer be carried out.
     */
    @field({ decoder: BooleanDecoder })
    hasDocument = false;

    /**
     * What the reviewer wrote down, read by everyone who may read the status.
     *
     * Only the two outcomes that ask something of the member carry one, and on those the comment is what is being
     * asked: a member who is told to deliver again has to read why, and the group leaders following that up have
     * to read it too.
     */
    @field({ decoder: StringDecoder, nullable: true })
    comment: string | null = null;

    /**
     * Who gave this record its outcome, as much of it as every reader of the status may know.
     *
     * The reviewer's name is in `reviewDetails` and only reaches the reviewers; this says whether it was the
     * checks, the organization or the platform, which is what the rest of the block can say instead.
     */
    @field({ decoder: new EnumDecoder(JudicialRecordReviewedBy), nullable: true })
    reviewedBy: JudicialRecordReviewedBy | null = null;

    /**
     * Who decided, for the reviewers allowed to see it. Null while nobody has looked, and for everyone else.
     *
     * Only this field is withheld, never the record: the status the rest of the view shows is derived from
     * `reviewDecision`, so a member who is approved would otherwise read as `Required` here while the member list
     * went on showing the truth.
     */
    @field({ decoder: JudicialRecordReviewDetails, nullable: true })
    reviewDetails: JudicialRecordReviewDetails | null = null;
}

/** The stored extract, and why it is gone once it is. */
export class JudicialRecordFile extends AutoEncoder {
    /** Where the document is stored. Null once it has been removed. */
    @field({ decoder: StringDecoder, nullable: true })
    reference: string | null = null;

    @field({ decoder: DateDecoder, nullable: true })
    removedAt: Date | null = null;

    @field({ decoder: new EnumDecoder(JudicialRecordFileRemovedReason), nullable: true })
    removedReason: JudicialRecordFileRemovedReason | null = null;
}
