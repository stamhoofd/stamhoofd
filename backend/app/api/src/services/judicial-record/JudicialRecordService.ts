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
import type {
    JudicialRecordCurrentRecord,
    JudicialRecordForMember,
    Platform as PlatformStruct,
} from '@stamhoofd/structures';
import {
    hasJudicialRecordFeature,
    JUDICIAL_RECORD_MAX_COMMENT_LENGTH,
    JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT,
    JudicialRecordFile,
    JudicialRecordFileRemovedReason,
    JudicialRecordHelper,
    JudicialRecordReviewDecision,
    JudicialRecordReviewDetails,
    JudicialRecordStatus,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { getJudicialRecordMinimumAges } from '../../helpers/judicialRecordStatus.js';
import { JudicialRecordFileStore } from './JudicialRecordFileStore.js';
import { JudicialRecordNotificationService } from './JudicialRecordNotificationService.js';

/**
 * A month, as the member is told when they request one. The member portal counts the same thirty days
 * before it offers to deliver.
 */
export const JUDICIAL_RECORD_MAX_AGE_IN_DAYS = 31;

export interface JudicialRecordReviewRequestWithReviewer {
    /** The member whose current record is being decided. */
    member: Member;

    outcome: JudicialRecordReviewDecision;

    /** The condition on a conditional acceptance, or the reason for a rejection. */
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

        // Sent from here rather than from the endpoint, because an approval the checks reached on their own is
        // still an approval the member is owed a record of, and it never passes a reviewer.
        if (data === null) {
            await JudicialRecordNotificationService.sendDecision(record, member);
        } else {
            await JudicialRecordNotificationService.sendAwaitingReview(record, member);
        }

        return data === null ? JudicialRecordStatus.Ok : JudicialRecordStatus.UnderReview;
    }

    /**
     * Records a reviewer's decision on the member's current record and gets rid of the document.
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
                human: $t('Kies een beoordeling.'),
                field: 'reviewDecision',
                statusCode: 400,
            });
        }

        const comment = request.comment?.trim() ?? '';

        if (comment.length > JUDICIAL_RECORD_MAX_COMMENT_LENGTH) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'The review comment is too long',
                human: $t('Je opmerking is te lang.'),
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
                human:
                    request.outcome === JudicialRecordReviewDecision.ConditionallyAccepted
                        ? $t('Schrijf op welke afspraken er met dit lid gemaakt zijn.')
                        : $t(
                              'Schrijf op waarom dit uittreksel niet in orde is, en wat dit lid moet aanleveren.',
                          ),
                field: 'comment',
                statusCode: 400,
            });
        }

        // An approval or a rejection for good says all it has to say; a comment on one would be a note about the
        // member that nobody asked for and that the member then reads about themselves.
        const keepsComment =
            comment.length > 0 &&
            JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT.includes(request.outcome);

        const record = await this.getCurrentRecord(request.member);

        if (record.reviewDecision !== JudicialRecordReviewDecision.UnderReview) {
            throw new SimpleError({
                code: 'judicial_record_already_reviewed',
                message: 'This judicial record was already reviewed',
                human: $t(
                    'Over dit uittreksel werd al beslist. Herlaad de pagina om de beoordeling te zien.',
                ),
                statusCode: 409,
            });
        }

        const reference = record.file?.reference ?? null;

        // The reviewer has to have been able to read what they decide on
        if (reference === null) {
            throw new SimpleError({
                code: 'judicial_record_document_removed',
                message: 'The document of this judicial record is no longer stored',
                human: $t(
                    'Dit uittreksel is niet meer beschikbaar, dus er kan niet meer over beslist worden. Het lid moet een nieuw uittreksel aanleveren.',
                ),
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

        await JudicialRecordNotificationService.sendDecision(record, request.member);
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
                human: $t('Er is geen uittreksel om te beoordelen.'),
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

    /**
     * Whether the member's responsibilities ask them for an extract, ignoring whatever they delivered before.
     *
     * Answers `Required` or `NotRequired` only, because no record is passed: the question is the requirement,
     * not the standing of a delivery.
     */
    static async getRequirement(member: Member): Promise<JudicialRecordForMember> {
        return await this.getForMember(member, null);
    }

    /** The status the app shows for the member, with what they delivered before. */
    private static async getStatus(member: Member): Promise<JudicialRecordForMember> {
        const stored =
            (await JudicialRecord.select().where('memberId', member.id).fetch())[0] ?? null;

        return await this.getForMember(
            member,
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
        );
    }

    private static async getForMember(
        member: Member,
        record: JudicialRecordCurrentRecord | null,
    ): Promise<JudicialRecordForMember> {
        const records = await MemberResponsibilityRecord.where({ memberId: member.id });
        const minimumAges = await getJudicialRecordMinimumAges();

        return JudicialRecordHelper.getForMember({
            firstName: member.details.firstName,
            birthDay: member.details.birthDay,
            responsibilities: records.map((record) => ({
                startDate: record.startDate,
                endDate: record.endDate,
                minimumAge: minimumAges.get(record.responsibilityId) ?? null,
            })),
            record,
        });
    }

    private static async assertExtractRequired(member: Member): Promise<void> {
        const records = await MemberResponsibilityRecord.where({ memberId: member.id });

        // Asked here and not in getStatus: the flag decides whether an extract may be delivered, while
        // the requirement is a question the expiry cron asks about members on platforms that never enabled it.
        this.assertFeatureEnabled(
            await Platform.getSharedStruct(),
            await this.getOrganizations(records),
        );

        const { status, description } = await this.getStatus(member);

        if (status === JudicialRecordStatus.NotRequired) {
            throw new SimpleError({
                code: 'judicial_record_not_required',
                message: 'No judicial record extract is required for this member',
                human: $t(
                    'Er is geen uittreksel uit het strafregister nodig voor {name}. {reason}',
                    {
                        name: member.details.firstName,
                        reason: description,
                    },
                ),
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
                human: $t(
                    'Er kan nu geen nieuw uittreksel uit het strafregister geüpload worden voor {name} ({status}). {reason}',
                    {
                        name: member.details.firstName,
                        status: JudicialRecordHelper.getStatusName(status),
                        reason: description,
                    },
                ),
                statusCode: 400,
            });
        }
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
                human: $t('Uittreksels uit het strafregister kunnen nog niet bezorgd worden.'),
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
