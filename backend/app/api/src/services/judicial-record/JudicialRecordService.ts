import { SimpleError } from '@stamhoofd/common-errors';
import { assertChainNotRevoked } from '@stamhoofd/certificate-revocation';
import { checkJudicialRecord } from '@stamhoofd/judicial-record-check';
import type { Member } from '@stamhoofd/models';
import {
    JudicialRecord,
    MemberResponsibilityRecord,
    Organization,
    Platform,
} from '@stamhoofd/models';
import type { JudicialRecordForMember, Platform as PlatformStruct } from '@stamhoofd/structures';
import {
    hasJudicialRecordFeature,
    JUDICIAL_RECORD_MAX_COMMENT_LENGTH,
    JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT,
    JudicialRecordFile,
    JudicialRecordFileRemovedReason,
    JudicialRecordHelper,
    JudicialRecordReviewAction,
    JudicialRecordReviewDecision,
    JudicialRecordReviewDetails,
    JudicialRecordStatus,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { getJudicialRecordMinimumAges } from '../../helpers/judicialRecordStatus.js';
import { JudicialRecordFileStore } from './JudicialRecordFileStore.js';

/**
 * A month, as the member is told when they request one. The member portal counts the same thirty days
 * before it offers to deliver.
 */
export const JUDICIAL_RECORD_MAX_AGE_IN_DAYS = 31;

export interface JudicialRecordReviewRequestWithReviewer {
    /** The member whose current record is being decided. */
    member: Member;

    outcome: JudicialRecordReviewAction;

    /** The reason for a rejection for now. */
    comment: string | null;

    /** Copied onto the record, never referenced: the audit has to outlive the user. */
    reviewer: { id: string; name: string; email: string; organizationId: string | null };
}

/** Accepting a delivered judicial record extract for a member, and deciding one. */
export class JudicialRecordService {
    static async deliver(member: Member, data: Uint8Array): Promise<JudicialRecordStatus> {
        await this.assertExtractRequired(member);

        const { report, certificatePath } = await checkJudicialRecord({
            data,
            firstName: member.details.firstName,
            lastName: member.details.lastName,
            birthDay: member.details.birthDay,
            maxAgeInDays: JUDICIAL_RECORD_MAX_AGE_IN_DAYS,
        });

        if (certificatePath !== null) {
            await assertChainNotRevoked(certificatePath);
        }

        return await this.store(member, report.isPassed ? null : data);
    }

    /**
     * Writes the delivery as the member's record. `data` is the document to keep for a reviewer, or null when
     * the automatic checks already approved it and there is nothing left for anyone to look at.
     *
     * A member has one record, so the one before it goes first. A failure after that leaves the member without
     * a record, so they are asked to deliver again - the safe direction.
     */
    private static async store(
        member: Member,
        data: Uint8Array | null,
    ): Promise<JudicialRecordStatus> {
        const identityHash = member.identityHash;

        if (identityHash === null) {
            throw new Error('Cannot store a judicial record for a member without an identity hash');
        }

        await this.removeCurrentRecord(member.id);

        const record = new JudicialRecord();
        record.id = uuidv4();
        record.memberId = member.id;
        record.identityHash = identityHash;

        if (data === null) {
            record.reviewDecision = JudicialRecordReviewDecision.Ok;

            // An automatic approval expires like a reviewer's does, and expiry runs from this date, so it is
            // set even though no person decided. A null here would make the approval permanent.
            record.reviewedAt = new Date();
        } else {
            record.reviewDecision = JudicialRecordReviewDecision.UnderReview;

            // Stored before the row that points at it: an object nothing references is swept up by retention,
            // while a record promising a document that was never written is a review nobody can carry out.
            record.file = JudicialRecordFile.create({
                reference: await JudicialRecordFileStore.store(record.id, data),
            });
        }

        await record.save();

        return data === null ? JudicialRecordStatus.Ok : JudicialRecordStatus.UnderReview;
    }

    /**
     * Reviews the current extract. NotAdmitted removes the entire record without storing the decision.
     *
     * The document is removed before the decision is written: a record that still says `UnderReview` while its
     * object is already gone is a review that has to be redone, and a decision that is final while the document
     * is still in the bucket is the one outcome we promised the member cannot happen.
     */
    static async review(request: JudicialRecordReviewRequestWithReviewer): Promise<void> {
        if (request.outcome === JudicialRecordReviewDecision.UnderReview) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'UnderReview is not a decision',
                human: $t('%aAr'),
                field: 'reviewDecision',
                statusCode: 400,
            });
        }

        const record = await this.getCurrentRecord(request.member);

        if (record.reviewDecision !== JudicialRecordReviewDecision.UnderReview) {
            throw new SimpleError({
                code: 'judicial_record_already_reviewed',
                message: 'This judicial record was already reviewed',
                human: $t('%aDe'),
                statusCode: 409,
            });
        }

        if (request.outcome === JudicialRecordReviewAction.NotAdmitted) {
            return this.removeIfNoLongerRequired(request.member);
        }

        const comment = request.comment?.trim() ?? '';

        if (comment.length > JUDICIAL_RECORD_MAX_COMMENT_LENGTH) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'The review comment is too long',
                human: $t('%aCM'),
                field: 'comment',
                statusCode: 400,
            });
        }

        if (
            JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT.includes(request.outcome) &&
            comment.length === 0
        ) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'This outcome needs a comment',
                human: $t('%aAm'),
                field: 'comment',
                statusCode: 400,
            });
        }

        // An approval says all it has to say; a comment on one would be a note about the
        // member that nobody asked for and that the member then reads about themselves.
        const keepsComment =
            comment.length > 0 &&
            JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT.includes(request.outcome);

        const reference = record.file?.reference ?? null;

        // The reviewer has to have been able to read what they decide on
        if (reference === null) {
            throw new SimpleError({
                code: 'judicial_record_document_removed',
                message: 'The document of this judicial record is no longer stored',
                human: $t('%aBf'),
                statusCode: 409,
            });
        }

        await JudicialRecordFileStore.remove(reference);

        record.file = JudicialRecordFile.create({
            reference: null,
            removedAt: new Date(),
            removedReason: JudicialRecordFileRemovedReason.Reviewed,
        });

        record.reviewDecision = request.outcome;
        record.reviewedAt = new Date();
        record.reviewDetails = JudicialRecordReviewDetails.create({
            userId: request.reviewer.id,
            name: request.reviewer.name,
            email: request.reviewer.email,
            organizationId: request.reviewer.organizationId,
            comment: keepsComment ? comment : null,
        });

        await record.save();
    }

    /** Re-evaluate the member without the extract before removing it and all review data. */
    private static async removeIfNoLongerRequired(member: Member): Promise<void> {
        const { status } = await this.getStatus(member, null);

        if (status !== JudicialRecordStatus.NotRequired) {
            throw new SimpleError({
                code: 'judicial_record_still_required',
                message: 'The member still holds a responsibility that requires a judicial record',
                human: $t(
                    `{name} heeft nog een functie waarvoor een uittreksel vereist is. Pas eerst de functies van {name} aan of schrijf {name} uit, en verwijder het uittreksel daarna.`,
                    { name: member.details.firstName },
                ),
                statusCode: 409,
            });
        }

        await this.removeCurrentRecord(member.id);
    }

    /**
     * The member's record, the one a decision is recorded on.
     *
     * A record delivered under a former name or birth date is treated as never delivered, the same way the status
     * subquery leaves it out: the extract says nothing about who the member is now.
     */
    static async getCurrentRecord(member: Member): Promise<JudicialRecord> {
        const records = await JudicialRecord.select().where('memberId', member.id).fetch();

        const record = records[0];

        if (!record || record.identityHash !== member.identityHash) {
            throw new SimpleError({
                code: 'judicial_record_not_found',
                message: 'This member has no judicial record to review',
                human: $t('%aCb'),
                statusCode: 404,
            });
        }

        return record;
    }

    /**
     * The newer delivery is the one that gets reviewed, so the one it replaces goes, document and all: nobody
     * is going to look at it, and keeping it would mean holding an extract we have no reason for any more.
     */
    private static async removeCurrentRecord(memberId: string): Promise<void> {
        for (const record of await JudicialRecord.select().where('memberId', memberId).fetch()) {
            const reference = record.file?.reference ?? null;

            if (reference !== null) {
                await JudicialRecordFileStore.remove(reference);
            }

            await record.delete();
        }
    }

    private static async assertExtractRequired(member: Member): Promise<void> {
        const records = await MemberResponsibilityRecord.where({ memberId: member.id });
        const platform = await Platform.getSharedStruct();
        const organizations = await this.getOrganizations(records);

        this.assertFeatureEnabled(platform, organizations);

        const stored =
            (await JudicialRecord.select().where('memberId', member.id).fetch())[0] ?? null;

        const { status, description } = await this.getStatus(member, stored, records);

        if (status === JudicialRecordStatus.NotRequired) {
            throw new SimpleError({
                code: 'judicial_record_not_required',
                message: 'No judicial record extract is required for this member',
                human: $t('%aEH', {
                    name: member.details.firstName,
                    reason: description,
                }),
                statusCode: 400,
            });
        }

        // The two statuses the app offers an upload for. Any other one would have a new delivery replace a
        // decision that still stands, or a document a reviewer is about to open.
        if (
            status !== JudicialRecordStatus.Required &&
            status !== JudicialRecordStatus.TemporarilyRejected
        ) {
            throw new SimpleError({
                code: 'judicial_record_not_expected',
                message: 'No new judicial record extract is expected for this member',
                human: $t('%aCZ', {
                    name: member.details.firstName,
                    status: JudicialRecordHelper.getStatusName(status),
                    reason: description,
                }),
                statusCode: 400,
            });
        }
    }

    /** The status `stored` gives the member today, or the one they would have without a record when it is null. */
    private static async getStatus(
        member: Member,
        stored: JudicialRecord | null,
        records?: MemberResponsibilityRecord[],
    ): Promise<JudicialRecordForMember> {
        const responsibilityRecords =
            records ?? (await MemberResponsibilityRecord.where({ memberId: member.id }));
        const minimumAges = await getJudicialRecordMinimumAges();

        return JudicialRecordHelper.getForMember({
            firstName: member.details.firstName,
            birthDay: member.details.birthDay,
            responsibilities: responsibilityRecords.map((record) => ({
                startDate: record.startDate,
                endDate: record.endDate,
                minimumAge: minimumAges.get(record.responsibilityId) ?? null,
            })),
            record:
                stored === null
                    ? null
                    : {
                          reviewDecision: stored.reviewDecision,
                          identityMatches: stored.identityHash === member.identityHash,
                          // A new delivery replaces the row, so the row is as old as the extract on it
                          deliveredAt: stored.createdAt,
                          reviewedAt: stored.reviewedAt,
                          hasDocument: (stored.file?.reference ?? null) !== null,
                      },
        });
    }

    /**
     * The flag is asked of the platform and of every organization the member holds a responsibility
     * in, because an extract is delivered from the member portal, which is in no organization at all.
     * `JudicialRecordHelper.asksForExtract` is the wrong question here: whether any responsibility
     * asks for an extract is already answered per record, against the member's own responsibilities.
     */
    private static assertFeatureEnabled(
        platform: PlatformStruct,
        organizations: Organization[],
    ): void {
        const hasFeature =
            hasJudicialRecordFeature({ platform }) ||
            organizations.some((organization) =>
                hasJudicialRecordFeature({
                    platform,
                    organization: organization.getBaseStructureWithPrivateMeta(),
                }),
            );

        if (!hasFeature) {
            throw new SimpleError({
                code: 'judicial_record_feature_disabled',
                message: 'The judicial record feature is not enabled',
                human: $t('%aAX'),
                statusCode: 400,
            });
        }
    }

    /**
     * The organizations the member holds a responsibility in, each of which may have turned the
     * feature on for itself. Read from the records rather than from an organization in scope,
     * because an extract is delivered from the member portal, which on a platform is in no
     * organization at all.
     */
    private static async getOrganizations(
        records: MemberResponsibilityRecord[],
    ): Promise<Organization[]> {
        const organizationIds = Formatter.uniqueArray(
            records.map((record) => record.organizationId),
        );

        if (organizationIds.length === 0) {
            return [];
        }

        return await Organization.getByIDs(...organizationIds);
    }
}
