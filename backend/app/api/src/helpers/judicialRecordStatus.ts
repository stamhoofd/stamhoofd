import type { Organization } from '@stamhoofd/models';
import { JudicialRecord, MemberResponsibilityRecord, Platform } from '@stamhoofd/models';
import type { SQLExpression, SQLWhere } from '@stamhoofd/node-sql';
import {
    SQL,
    SQLCount,
    SQLDateAddYears,
    SQLNow,
    SQLNull,
    SQLScalar,
    SQLSubQuery,
    SQLWhereSign,
} from '@stamhoofd/node-sql';
import {
    JudicialRecordHelper,
    JudicialRecordReviewDecision,
    JudicialRecordReviewedBy,
    JudicialRecordStatus,
} from '@stamhoofd/structures';

/**
 * Minimum age per responsibility, for the responsibilities that ask for a judicial record extract.
 *
 * Organizations can define their own responsibilities next to the platform ones, so the responsibilities of the
 * organization in scope are included when there is one.
 */
export async function getJudicialRecordMinimumAges(
    organization: Organization | null,
): Promise<Map<string, number>> {
    const platform = await Platform.getSharedStruct();

    const responsibilities = [
        ...platform.config.responsibilities,
        ...(organization?.privateMeta.responsibilities ?? []),
    ];

    const minimumAges = new Map<string, number>();

    for (const responsibility of responsibilities) {
        if (responsibility.judicialRecordMinimumAge !== null) {
            minimumAges.set(responsibility.id, responsibility.judicialRecordMinimumAge);
        }
    }

    return minimumAges;
}

/**
 * Who gave this record its outcome, as much of it as every reader of the status may know.
 *
 * Null while nobody has decided. A reviewer always acted for an organization or for the platform, which is
 * what `reviewDetails.organizationId` records; without reviewer details nobody looked, so it was the checks.
 */
export function judicialRecordReviewedBy(record: {
    reviewedAt: Date | null;
    reviewDetails: { userId: string | null; organizationId: string | null } | null;
}): JudicialRecordReviewedBy | null {
    if (record.reviewedAt === null) {
        return null;
    }

    if (record.reviewDetails?.userId == null) {
        return JudicialRecordReviewedBy.Automatic;
    }

    return record.reviewDetails.organizationId === null
        ? JudicialRecordReviewedBy.Platform
        : JudicialRecordReviewedBy.Organization;
}

/** The status of a member that matches none of the conditions below. */
const fallbackStatus = JudicialRecordStatus.NotRequired;

/** Marks the one status in the map that is the fallback, instead of a condition of its own. */
const otherwise = 'otherwise';

/**
 * Whether the member's current judicial record matches `condition`.
 *
 * A member has one record, so it is found by an indexed equality rather than a max(createdAt) subquery per
 * member. A record whose identity hash no longer matches the member is not found at all: it was granted to a
 * different name or birth date, so it says nothing about who they are now.
 *
 * Everything about the record is asked inside this subquery, because `judicial_records` is not joined into the
 * query this expression ends up in - the outer query is over `members`.
 */
function currentRecordMatches(condition: SQLWhere): SQLWhere {
    const records = new SQLSubQuery(
        SQL.select(new SQLCount())
            .from(SQL.table(JudicialRecord.table))
            .where(SQL.column(JudicialRecord.table, 'memberId'), SQL.column('members', 'id'))
            .where(
                SQL.column(JudicialRecord.table, 'identityHash'),
                SQL.column('members', 'identityHash'),
            )
            .where(condition),
    );

    return SQL.where(records, SQLWhereSign.Greater, 0);
}

/** The review outcomes a record may carry. */
function reviewDecisionIs(...statuses: JudicialRecordReviewDecision[]): SQLWhere {
    return SQL.where(SQL.column(JudicialRecord.table, 'reviewDecision'), statuses);
}

/**
 * A decision this old no longer stands, so the member is back to having to deliver one.
 *
 * The boundary comes from `JudicialRecordHelper.getEarliestReviewedAtStillStanding` rather than being computed
 * here: `hasExpired` reads the Brussels day a decision was taken, which the database cannot work out on its own
 * (its time zone is whatever it is, and its time zone tables need not even be loaded). Validity runs from the
 * review and not from the document, because the document is deleted as soon as a decision is made and nothing
 * can be recomputed from it.
 */
function decisionStillStands(): SQLWhere {
    const reviewedAt = SQL.column(JudicialRecord.table, 'reviewedAt');

    return SQL.where(reviewedAt, null).or(
        reviewedAt,
        SQLWhereSign.GreaterEqual,
        JudicialRecordHelper.getEarliestReviewedAtStillStanding(),
    );
}

/** The extract is still stored, so a review can still be carried out. The mirror of `MemberJudicialRecord.hasDocument`. */
function hasDocument(): SQLWhere {
    return SQL.where(
        SQL.jsonValue(SQL.column(JudicialRecord.table, 'file'), '$.value.reference', 'CHAR'),
        SQLWhereSign.NotEqual,
        null,
    );
}

/**
 * At least one responsibility requires the member to have an extract checked today.
 *
 * The SQL mirror of `JudicialRecordHelper.requiresExtract` (`shared/structures/src/helpers/`), condition by
 * condition, as an EXISTS over the member's responsibility records. Keep the two in the same order, and keep
 * `backend/app/api/tests/filters/judicial-record.test.ts` green: it runs both over the same members.
 */
function requiresExtract(minimumAges: Map<string, number>): SQLWhere {
    const startDate = SQL.column(MemberResponsibilityRecord.table, 'startDate');
    const endDate = SQL.column(MemberResponsibilityRecord.table, 'endDate');
    const birthDay = SQL.column('members', 'birthDay');

    // The minimum age of the responsibility this record points to
    let minimumAge: SQLExpression = new SQLNull();
    for (const [responsibilityId, age] of minimumAges) {
        minimumAge = SQL.if(
            SQL.column(MemberResponsibilityRecord.table, 'responsibilityId'),
            responsibilityId,
        )
            .then(age)
            .else(minimumAge);
    }

    const records = new SQLSubQuery(
        SQL.select(new SQLCount())
            .from(SQL.table(MemberResponsibilityRecord.table))
            .where(
                SQL.column(MemberResponsibilityRecord.table, 'memberId'),
                SQL.column('members', 'id'),
            )
            // 1. the responsibility asks for an extract
            .where(SQL.column(MemberResponsibilityRecord.table, 'responsibilityId'), [
                ...minimumAges.keys(),
            ])
            // 2. the member holds it today
            .where(startDate, SQLWhereSign.LessEqual, new SQLNow())
            .where(SQL.where(endDate, null).or(endDate, SQLWhereSign.Greater, new SQLNow()))
            // 3. and has reached its minimum age (no birth day means adult)
            .where(
                SQL.where(birthDay, null).or(
                    new SQLDateAddYears(birthDay, minimumAge),
                    SQLWhereSign.LessEqual,
                    new SQLNow(),
                ),
            ),
    );

    return SQL.where(records, SQLWhereSign.Greater, 0);
}

/** The mirror of `judicialRecordReviewedBy`, condition by condition. */
function reviewDetail(path: string): SQLExpression {
    return SQL.jsonValue(SQL.column(JudicialRecord.table, 'reviewDetails'), path, 'CHAR');
}

/** The record carries a decision a person took, rather than one the checks reached on their own. */
function decidedByPerson(): SQLWhere {
    return SQL.where(reviewDetail('$.value.userId'), SQLWhereSign.NotEqual, null);
}

/** That person acted for the platform rather than for an organization. */
function decidedForThePlatform(): SQLWhere {
    return SQL.where(reviewDetail('$.value.organizationId'), null);
}

/**
 * Who gave the member's standing record its outcome today, or null when no outcome of theirs stands.
 *
 * Asked of the same record and under the same conditions as the status, so the two can only disagree about a
 * member whose record changed between the two expressions of one query.
 */
export function judicialRecordReviewedByExpression(
    minimumAges: Map<string, number>,
): SQLExpression {
    if (minimumAges.size === 0) {
        return new SQLNull();
    }

    // The same conditions the status map puts on each decided outcome: a temporary rejection does not expire,
    // every other decision does, and an expired one says nothing about who checked.
    const decided = reviewDecisionIs(JudicialRecordReviewDecision.TemporarilyRejected).or(
        reviewDecisionIs(
            JudicialRecordReviewDecision.Ok,
            JudicialRecordReviewDecision.ConditionallyAccepted,
            JudicialRecordReviewDecision.PermanentlyRejected,
        ).and(decisionStillStands()),
    );

    const required = requiresExtract(minimumAges);

    const byPerson = decided.and(decidedByPerson());

    return SQL.if(currentRecordMatches(byPerson.and(decidedForThePlatform())).and(required))
        .then(JudicialRecordReviewedBy.Platform)
        .else(
            SQL.if(currentRecordMatches(byPerson).and(required))
                .then(JudicialRecordReviewedBy.Organization)
                .else(
                    SQL.if(currentRecordMatches(decided).and(required))
                        .then(JudicialRecordReviewedBy.Automatic)
                        .else(new SQLNull()),
                ),
        );
}

/**
 * The judicial record status of a member today, as one of the `JudicialRecordStatus` values.
 *
 * The status is derived instead of stored, so it stays correct when the age of a responsibility changes or when a
 * member gains or loses a responsibility.
 */
export function judicialRecordStatusExpression(minimumAges: Map<string, number>): SQLExpression {
    if (minimumAges.size === 0) {
        // No responsibility asks for an extract, so no condition can match
        return new SQLScalar(fallbackStatus);
    }

    // A delivered outcome only says anything while an extract is actually required, so every stored condition
    // is ANDed with the requirement: a member who no longer holds a responsibility that asks for one is
    // NotRequired, whatever they delivered before. Mirrors what JudicialRecordHelper.getStatus does.
    const required = requiresExtract(minimumAges);

    // One entry per status: a new JudicialRecordStatus does not compile until SQL decides it too. The first
    // matching condition wins; the status marked `otherwise` is the one left over.
    const conditions: Record<JudicialRecordStatus, SQLWhere | typeof otherwise> = {
        // Retention takes the document from a record nobody got to, which leaves a review that can no longer
        // be carried out, so the member falls back to Required and delivers again.
        [JudicialRecordStatus.UnderReview]: currentRecordMatches(
            reviewDecisionIs(JudicialRecordReviewDecision.UnderReview).and(hasDocument()),
        ).and(required),

        // A temporary rejection already asks the member to deliver again, so there is nothing for an expiry
        // to change. Every other decision lapses, which is what sends the member back to Required.
        [JudicialRecordStatus.TemporarilyRejected]: currentRecordMatches(
            reviewDecisionIs(JudicialRecordReviewDecision.TemporarilyRejected),
        ).and(required),

        [JudicialRecordStatus.PermanentlyRejected]: currentRecordMatches(
            reviewDecisionIs(JudicialRecordReviewDecision.PermanentlyRejected).and(
                decisionStillStands(),
            ),
        ).and(required),

        [JudicialRecordStatus.ConditionallyAccepted]: currentRecordMatches(
            reviewDecisionIs(JudicialRecordReviewDecision.ConditionallyAccepted).and(
                decisionStillStands(),
            ),
        ).and(required),

        [JudicialRecordStatus.Ok]: currentRecordMatches(
            reviewDecisionIs(JudicialRecordReviewDecision.Ok).and(decisionStillStands()),
        ).and(required),

        [JudicialRecordStatus.Required]: required,
        [JudicialRecordStatus.NotRequired]: otherwise,
    };

    let expression: SQLExpression | null = null;

    // Reverse order: the last condition is the innermost else of the IF chain, so the first one wins
    for (const status of Object.keys(conditions).reverse() as JudicialRecordStatus[]) {
        const condition = conditions[status];

        if (condition === otherwise) {
            if (expression !== null) {
                throw new Error('Only the last judicial record status can be the fallback');
            }
            expression = new SQLScalar(status);
            continue;
        }

        if (expression === null) {
            throw new Error('The last judicial record status has to be the fallback');
        }

        expression = SQL.if(condition).then(status).else(expression);
    }

    if (expression === null) {
        throw new Error('No judicial record statuses defined');
    }

    return expression;
}
