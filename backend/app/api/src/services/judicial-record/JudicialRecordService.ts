import { logs } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { assertChainNotRevoked } from '@stamhoofd/certificate-revocation';
import { checkJudicialRecord } from '@stamhoofd/judicial-record-check';
import {
    EncryptionKey,
    JudicialRecord,
    Member,
    MemberResponsibilityRecord,
    Organization,
    Platform,
} from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { SQL } from '@stamhoofd/node-sql';
import type {
    JudicialRecordForMember,
    MemberResponsibility,
    Platform as PlatformStruct,
} from '@stamhoofd/structures';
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
import { EncryptedDataService } from '../EncryptedDataService.js';
import { JudicialRecordFileStore } from './JudicialRecordFileStore.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * A month, as the member is told when they request one. The member portal counts the same thirty days
 * before it offers to deliver.
 */
export const JUDICIAL_RECORD_MAX_AGE_IN_DAYS = 31;

export interface JudicialRecordReviewRequestWithReviewer {
    /** The member whose current record is being decided. */
    member: Member;

    outcome: JudicialRecordReviewAction;

    /** The record the reviewer looked at. Null for a client that does not send it yet. */
    recordId?: string | null;

    /** The reason for a rejection for now. */
    comment: string | null;

    /** Copied onto the record, never referenced: the audit has to outlive the user. */
    reviewer: { id: string; name: string; email: string; organizationId: string | null };
}

/** Accepting a delivered judicial record extract for a member, and deciding one. */
export class JudicialRecordService {
    static async deliver(member: Member, data: Uint8Array): Promise<JudicialRecordStatus> {
        await this.assertExtractRequired(member);
        await this.assertCanEncrypt(member);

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

            // Stored before the row that points at it: a record promising a document that was never written is
            // a review nobody can carry out.
            const { ciphertext } = await EncryptedDataService.encrypt({
                organizationId: this.getEncryptionLevel(member),
                // On a platform the member may be in the dashboard or portal of an organization
                allowPlatform: true,
                dataId: record.id,
                data,
            });
            let reference: string | null = null;

            try {
                reference = await JudicialRecordFileStore.store(record.id, ciphertext);
                record.file = JudicialRecordFile.create({ reference });
                await record.save();
            } catch (error) {
                // Without a row nothing points at the document any more, so nothing would ever delete it
                await this.removeDocument(record.id, reference).catch((cleanupError: unknown) => {
                    void reportException({
                        error: cleanupError,
                        boundary: 'backend.judicial_record.remove_document_after_failure',
                        logger,
                        body: 'Failed to remove the document of a judicial record that could not be stored',
                    });
                });
                throw error;
            }
            return JudicialRecordStatus.UnderReview;
        }

        await record.save();

        return JudicialRecordStatus.Ok;
    }

    /**
     * Reviews the current extract. NotAdmitted removes the entire record without storing the decision.
     *
     * The decision and the removal succeed or fail together (see `removeDocument`): a decision that is final
     * while the document is still in the bucket is the one outcome we promised the member cannot happen.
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

        await this.transaction(async () => {
            // Locked: of two reviewers who decide at the same time, the second one has to see the first decision
            const record = await this.getCurrentRecord(request.member, { lock: true });

            // Another id: a colleague rejected the extract the reviewer looked at, and the member delivered a new
            // one since, which this reviewer has not seen
            if (
                record.reviewDecision !== JudicialRecordReviewDecision.UnderReview ||
                (request.recordId && request.recordId !== record.id)
            ) {
                throw new SimpleError({
                    code: 'judicial_record_already_reviewed',
                    message: 'This judicial record was already reviewed',
                    human: $t('Iemand anders heeft intussen al beslist over dit uittreksel.'),
                    statusCode: 409,
                });
            }

            if (request.outcome === JudicialRecordReviewAction.NotAdmitted) {
                await this.removeIfNoLongerRequired(request.member);
                return;
            }

            await this.saveDecision(record, request.outcome, request);
        });
    }

    /** Call this in the transaction that locked the record. */
    private static async saveDecision(
        record: JudicialRecord,
        outcome: JudicialRecordReviewDecision,
        request: JudicialRecordReviewRequestWithReviewer,
    ): Promise<void> {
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

        const needsComment = JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT.includes(outcome);

        if (needsComment && comment.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'This outcome needs a comment',
                human: $t('%aAm'),
                field: 'comment',
                statusCode: 400,
            });
        }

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

        record.file = JudicialRecordFile.create({
            reference: null,
            removedAt: new Date(),
            removedReason: JudicialRecordFileRemovedReason.Reviewed,
        });

        record.reviewDecision = outcome;
        record.reviewedAt = new Date();
        record.reviewDetails = JudicialRecordReviewDetails.create({
            userId: request.reviewer.id,
            name: request.reviewer.name,
            email: request.reviewer.email,
            organizationId: request.reviewer.organizationId,
            // An approval says all it has to say; a comment on one would be a note about the member that nobody
            // asked for and that the member then reads about themselves
            comment: needsComment ? comment : null,
        });

        await record.save();

        await this.removeDocument(record.id, reference);
    }

    /**
     * The document of a record that waits for a review turns out to be gone from the bucket. Nobody can decide on
     * it any more, so the member is asked for a new one, like after the retention period.
     */
    static async handleMissingDocument(member: Member, reference: string): Promise<void> {
        await this.transaction(async () => {
            const record = await this.getCurrentRecord(member, { lock: true });

            if (record.file?.reference !== reference) {
                // Reviewed or replaced since the document was read
                return;
            }

            record.file = JudicialRecordFile.create({
                reference: null,
                removedAt: new Date(),
                removedReason: JudicialRecordFileRemovedReason.Reviewed,
            });
            await record.save();
            await this.removeDocument(record.id, null);
        });
    }

    /** Re-evaluate the member without the extract before removing it and all review data. */
    private static async removeIfNoLongerRequired(member: Member): Promise<void> {
        const records = await MemberResponsibilityRecord.where({ memberId: member.id });
        const organizations = await this.getOrganizations(records);
        const { status } = await this.getStatus(member, null, { records, organizations });

        if (status !== JudicialRecordStatus.NotRequired) {
            throw new SimpleError({
                code: 'judicial_record_still_required',
                message: 'The member still holds a responsibility that requires a judicial record',
                human: $t(
                    `{name} heeft nog een functie waarvoor een uittreksel vereist is. Pas eerst de functies van {name} aan, en verwijder het uittreksel daarna.`,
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
    static async getCurrentRecord(
        member: Member,
        options: { lock?: boolean } = {},
    ): Promise<JudicialRecord> {
        const [record] = options.lock
            ? await this.lockRecords(member.id)
            : await JudicialRecord.select().where('memberId', member.id).fetch();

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
        await this.transaction(async () => {
            for (const record of await this.lockRecords(memberId)) {
                await record.delete();
                await this.removeDocument(record.id, record.file?.reference ?? null);
            }
        });
    }

    /** The record of the member, if any, that nobody else can decide on or replace until the transaction ends. */
    private static async lockRecords(memberId: string): Promise<JudicialRecord[]> {
        const [rows] = await Database.select(
            `SELECT * FROM \`${JudicialRecord.table}\` WHERE \`memberId\` = ? FOR UPDATE`,
            [memberId],
            { nestTables: false },
        );
        return rows.flatMap((row) => JudicialRecord.fromRow(row) ?? []);
    }

    /** A transaction inside another one is independent and could wait for its locks, so join the one of the caller. */
    private static async transaction<T>(handler: () => Promise<T>): Promise<T> {
        return Database.isInTransaction()
            ? await handler()
            : await Database.beginTransaction(handler);
    }

    /**
     * Call this before the member is deleted. The database deletes the record together with the member, and
     * with it the only reference to the document: it would stay in the bucket, with the keys to open it.
     */
    static async removeForDeletedMember(memberId: string): Promise<void> {
        await this.removeCurrentRecord(memberId);
    }

    /** The same for all members of an organization: call this before they are deleted. */
    static async removeForDeletedOrganization(organizationId: string): Promise<void> {
        const records = JudicialRecord.select()
            .join(
                SQL.innerJoin(SQL.table(Member.table)).where(
                    SQL.column(Member.table, 'id'),
                    SQL.column(JudicialRecord.table, 'memberId'),
                ),
            )
            .where(SQL.column(Member.table, 'organizationId'), organizationId);

        for await (const record of records.all()) {
            await this.removeCurrentRecord(record.memberId);
        }
    }

    /**
     * Whose security keys open the extracts of this member: those of the reviewers. On a platform only the
     * platform reviews.
     */
    private static getEncryptionLevel(member: Member): string | null {
        return STAMHOOFD.userMode === 'platform' ? null : member.organizationId;
    }

    /**
     * Asked before anything is checked, also for an extract the checks would approve: whether an upload is
     * accepted may not depend on what is in the document.
     */
    private static async assertCanEncrypt(member: Member): Promise<void> {
        if (await EncryptionKey.hasActiveForLevel(this.getEncryptionLevel(member))) {
            return;
        }

        throw new SimpleError({
            code: 'no_active_encryption_key',
            message: 'There is no active security key to encrypt the extract for',
            human: $t(
                'Je kan nog geen uittreksel uploaden, omdat we het nog niet versleuteld kunnen bewaren. Vraag een hoofdbeheerder om een beveiligingssleutel toe te voegen.',
            ),
            statusCode: 400,
        });
    }

    /**
     * A responsibility can only start to ask for an extract once the extracts can be encrypted. Otherwise
     * members are asked for something they cannot upload.
     */
    static async assertCanAskExtracts(options: {
        before: MemberResponsibility[];
        after: MemberResponsibility[];
        organizationId: string | null;
    }): Promise<void> {
        const alreadyAsked = new Set(
            options.before.filter((r) => r.judicialRecordMinimumAge !== null).map((r) => r.id),
        );
        const startsAsking = options.after.some(
            (r) => r.judicialRecordMinimumAge !== null && !alreadyAsked.has(r.id),
        );

        if (!startsAsking || (await EncryptionKey.hasActiveForLevel(options.organizationId))) {
            return;
        }

        throw new SimpleError({
            code: 'no_active_encryption_key',
            message: 'There is no active security key to encrypt the extracts for',
            human: $t(
                'Voeg eerst een beveiligingssleutel toe. Zonder sleutel kunnen we de uittreksels niet versleuteld bewaren.',
            ),
            field: 'judicialRecordMinimumAge',
            statusCode: 400,
        });
    }

    /**
     * Call this last in the transaction that updates or deletes the record. A rollback brings the keys back but
     * not the document, so the document is only removed once everything else succeeded.
     */
    private static async removeDocument(recordId: string, reference: string | null): Promise<void> {
        await EncryptedDataService.delete([recordId], { allowPlatform: true });
        if (reference !== null) {
            await JudicialRecordFileStore.remove(reference);
        }
    }

    private static async assertExtractRequired(member: Member): Promise<void> {
        const records = await MemberResponsibilityRecord.where({ memberId: member.id });
        const platform = await Platform.getSharedStruct();
        const organizations = await this.getOrganizations(records);

        this.assertFeatureEnabled(platform, organizations);

        const stored =
            (await JudicialRecord.select().where('memberId', member.id).fetch())[0] ?? null;

        const { status, description } = await this.getStatus(member, stored, {
            records,
            organizations,
        });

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
        {
            records,
            organizations,
        }: { records: MemberResponsibilityRecord[]; organizations: Organization[] },
    ): Promise<JudicialRecordForMember> {
        const minimumAges = await getJudicialRecordMinimumAges(organizations);

        return JudicialRecordHelper.getForMember({
            firstName: member.details.firstName,
            birthDay: member.details.birthDay,
            responsibilities: records.map((record) => ({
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
