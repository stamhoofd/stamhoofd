import type { Organization } from '@stamhoofd/models';
import {
    JudicialRecord,
    Member,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    Platform,
    PlatformResponsibilityFactory,
} from '@stamhoofd/models';
import { SQL, SQLAlias, SQLSelectAs, compileToSQLFilter } from '@stamhoofd/node-sql';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilterTypes';
import type {
    JudicialRecordCurrentRecord,
    JudicialRecordResponsibility,
    MemberResponsibility,
} from '@stamhoofd/structures';
import {
    JUDICIAL_RECORD_VALIDITY_YEARS,
    JudicialRecordFile,
    JudicialRecordHelper,
    JudicialRecordReviewDecision,
    JudicialRecordReviewDetails,
    JudicialRecordReviewedBy,
    JudicialRecordStatus,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import {
    judicialRecordReviewedByExpression,
    judicialRecordStatusExpression,
} from '../../src/helpers/judicialRecordStatus.js';
import { memberFilterCompilers } from '../../src/sql-filters/members.js';

/**
 * These tests pin `judicialRecordStatusExpression()` (the SQL the member list filters on) to
 * `JudicialRecordHelper.requiresExtract` (the rule the frontend shows in the member view). Both decide the same
 * question: does this member have to have a judicial record extract checked today?
 *
 * Every scenario below runs through both engines over the same members and both have to agree, so the two
 * implementations cannot drift apart without a test failing.
 */
describe('Judicial record status (structures helper vs backend SQL parity)', () => {
    let organization: Organization;

    /** Asks for an extract from 20, the age the scenarios move around */
    let withAge: MemberResponsibility;

    /** Never asks for an extract */
    let withoutAge: MemberResponsibility;

    let originalResponsibilities: MemberResponsibility[];
    let minimumAges: Map<string, number>;

    const longAgo = new Date(2020, 0, 1);

    beforeAll(async () => {
        organization = await new OrganizationFactory({}).create();

        const platform = await Platform.getForEditing();
        originalResponsibilities = platform.config.responsibilities;

        withAge = await new PlatformResponsibilityFactory({
            name: 'Judicial record needed',
            judicialRecordMinimumAge: 20,
        }).create();
        withoutAge = await new PlatformResponsibilityFactory({
            name: 'No judicial record needed',
        }).create();

        minimumAges = new Map([[withAge.id, 20]]);
    });

    afterAll(async () => {
        const platform = await Platform.getForEditing();
        platform.config.responsibilities = originalResponsibilities;
        await platform.save();
    });

    /** The birth day of a member that turns `age` in `inDays` days (negative = turned it that many days ago). */
    function birthDayOfSomeoneTurning(
        age: number,
        inDays: number,
    ): { year: number; month: number; day: number } {
        const date = new Date();
        date.setDate(date.getDate() + inDays);

        return { year: date.getFullYear() - age, month: date.getMonth() + 1, day: date.getDate() };
    }

    function daysFromNow(days: number): Date {
        const date = new Date();
        date.setDate(date.getDate() + days);
        return date;
    }

    type Scenario = {
        name: string;
        birthDay: { year: number; month: number; day: number } | null;
        responsibilities: {
            responsibility: MemberResponsibility;
            startDate?: Date;
            endDate?: Date | null;
        }[];

        /** A delivered extract, when the scenario has one. */
        record?: {
            reviewDecision: JudicialRecordReviewDecision;

            /** Null leaves it unreviewed, which is what UnderReview means. */
            reviewedAt?: Date | null;

            /** Whether the document is still stored. Removed once a reviewer decided, or by retention. */
            hasDocument?: boolean;

            /** Snapshots a different identity, as a rename or a corrected birth date does. */
            identityChanged?: boolean;
        };
    };

    /**
     * One member per scenario, each covering a condition of the rule or a boundary of it. No expected status is
     * written down: the point is that the helper and the SQL agree on all of them, whatever they decide.
     *
     * Built lazily, because the responsibilities only exist after beforeAll.
     */
    function buildScenarios(): Scenario[] {
        return [
            {
                name: 'adult who has held the responsibility for years',
                birthDay: { year: 1990, month: 3, day: 10 },
                responsibilities: [{ responsibility: withAge, startDate: longAgo }],
            },
            {
                name: 'child who is far from the minimum age',
                birthDay: { year: 2015, month: 6, day: 15 },
                responsibilities: [{ responsibility: withAge, startDate: longAgo }],
            },
            {
                name: 'turns 20 today',
                birthDay: birthDayOfSomeoneTurning(20, 0),
                responsibilities: [{ responsibility: withAge, startDate: longAgo }],
            },
            {
                name: 'turns 20 tomorrow',
                birthDay: birthDayOfSomeoneTurning(20, 1),
                responsibilities: [{ responsibility: withAge, startDate: longAgo }],
            },
            {
                name: 'turned 20 yesterday',
                birthDay: birthDayOfSomeoneTurning(20, -1),
                responsibilities: [{ responsibility: withAge, startDate: longAgo }],
            },
            {
                name: 'without a birth day, treated as an adult',
                birthDay: null,
                responsibilities: [{ responsibility: withAge, startDate: longAgo }],
            },
            {
                name: 'responsibility that never asks for an extract',
                birthDay: { year: 1990, month: 3, day: 10 },
                responsibilities: [{ responsibility: withoutAge, startDate: longAgo }],
            },
            {
                name: 'no responsibility at all',
                birthDay: { year: 1990, month: 3, day: 10 },
                responsibilities: [],
            },
            {
                name: 'responsibility that ended yesterday',
                birthDay: { year: 1990, month: 3, day: 10 },
                responsibilities: [
                    { responsibility: withAge, startDate: longAgo, endDate: daysFromNow(-1) },
                ],
            },
            {
                name: 'responsibility that ends tomorrow',
                birthDay: { year: 1990, month: 3, day: 10 },
                responsibilities: [
                    { responsibility: withAge, startDate: longAgo, endDate: daysFromNow(1) },
                ],
            },
            {
                name: 'responsibility that only starts tomorrow',
                birthDay: { year: 1990, month: 3, day: 10 },
                responsibilities: [{ responsibility: withAge, startDate: daysFromNow(1) }],
            },
            {
                name: 'responsibility that started today',
                birthDay: { year: 1990, month: 3, day: 10 },
                responsibilities: [{ responsibility: withAge, startDate: daysFromNow(0) }],
            },
            {
                name: 'one responsibility that asks and one that does not',
                birthDay: { year: 1990, month: 3, day: 10 },
                responsibilities: [
                    { responsibility: withoutAge, startDate: longAgo },
                    { responsibility: withAge, startDate: longAgo },
                ],
            },
            {
                name: 'too young for the one they hold, old enough for the one that ended',
                birthDay: birthDayOfSomeoneTurning(20, 10),
                responsibilities: [
                    { responsibility: withAge, startDate: longAgo },
                    { responsibility: withAge, startDate: longAgo, endDate: daysFromNow(-1) },
                ],
            },

            // Delivered extracts. The same adult who would otherwise be Required, so the record is the only
            // thing that moves the status.
            ...storedScenarios(),
        ];
    }

    /**
     * The adult of the first scenario, who is Required until a record says otherwise.
     *
     * A function and not a constant: the responsibilities only exist after beforeAll, the same reason
     * buildScenarios is lazy.
     */
    function requiredAdult() {
        return {
            birthDay: { year: 1990, month: 3, day: 10 },
            responsibilities: [{ responsibility: withAge, startDate: longAgo }],
        };
    }

    function yearsAgo(years: number, plusDays = 0): Date {
        const date = new Date();
        date.setFullYear(date.getFullYear() - years);
        date.setDate(date.getDate() + plusDays);
        return date;
    }

    /**
     * The same, but late in the Brussels day, which `yearsAgo` never is.
     *
     * The window runs from midnight of the day a decision was taken, so a scenario a whole day away from the
     * boundary cannot tell a mirror that keeps the time of day from one that drops it.
     */
    function yearsAgoLateInTheDay(years: number, plusDays = 0): Date {
        return Formatter.luxon(new Date())
            .startOf('day')
            .minus({ years })
            .plus({ days: plusDays })
            .set({ hour: 23 })
            .toJSDate();
    }

    /** One scenario per path through the stored half of the rule, including every review outcome. */
    function storedScenarios(): Scenario[] {
        const justReviewed = daysFromNow(-1);
        const expired = yearsAgo(JUDICIAL_RECORD_VALIDITY_YEARS, -1);
        const almostExpired = yearsAgo(JUDICIAL_RECORD_VALIDITY_YEARS, 1);

        return [
            {
                name: 'delivered, nobody has looked yet',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.UnderReview,
                    reviewedAt: null,
                    hasDocument: true,
                },
            },
            {
                name: 'delivered, but retention took the document before anyone looked',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.UnderReview,
                    reviewedAt: null,
                    hasDocument: false,
                },
            },
            {
                name: 'approved yesterday',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.Ok,
                    reviewedAt: justReviewed,
                },
            },
            {
                name: 'accepted under conditions',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.ConditionallyAccepted,
                    reviewedAt: justReviewed,
                },
            },
            {
                name: 'approved just inside the validity window',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.Ok,
                    reviewedAt: almostExpired,
                },
            },
            {
                name: 'approved just outside the validity window',
                ...requiredAdult(),
                record: { reviewDecision: JudicialRecordReviewDecision.Ok, reviewedAt: expired },
            },
            {
                name: 'approved late on the day the validity window runs out',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.Ok,
                    reviewedAt: yearsAgoLateInTheDay(JUDICIAL_RECORD_VALIDITY_YEARS),
                },
            },
            {
                name: 'approved late on the last day inside the validity window',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.Ok,
                    reviewedAt: yearsAgoLateInTheDay(JUDICIAL_RECORD_VALIDITY_YEARS, 1),
                },
            },
            {
                name: 'temporarily rejected',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected,
                    reviewedAt: justReviewed,
                },
            },
            {
                name: 'permanently rejected',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.PermanentlyRejected,
                    reviewedAt: justReviewed,
                },
            },
            {
                name: 'permanently rejected long enough ago to have lapsed',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.PermanentlyRejected,
                    reviewedAt: expired,
                },
            },
            {
                name: 'approved, but the member has been renamed since',
                ...requiredAdult(),
                record: {
                    reviewDecision: JudicialRecordReviewDecision.Ok,
                    reviewedAt: justReviewed,
                    identityChanged: true,
                },
            },
            {
                name: 'approved, but no responsibility asks for an extract any more',
                birthDay: { year: 1990, month: 3, day: 10 },
                responsibilities: [
                    { responsibility: withAge, startDate: longAgo, endDate: daysFromNow(-1) },
                ],
                record: {
                    reviewDecision: JudicialRecordReviewDecision.Ok,
                    reviewedAt: daysFromNow(-1),
                },
            },
        ];
    }

    /** The identity hash the database generated for this member, which a record snapshots verbatim. */
    async function selectIdentityHash(memberId: string): Promise<string> {
        const rows = await SQL.select(SQL.column('members', 'identityHash'))
            .from(SQL.table(Member.table))
            .where(SQL.column('members', 'id'), memberId)
            .fetch();

        return rows[0]['members']['identityHash'] as string;
    }

    /** Creates the member of a scenario and returns what both engines need to judge it */
    async function createScenarioMember(scenario: Scenario) {
        const member = scenario.birthDay
            ? await new MemberFactory({
                  organization,
                  firstName: scenario.name,
                  birthDay: scenario.birthDay,
              }).create()
            : await new MemberFactory({
                  organization,
                  firstName: scenario.name,
                  generateData: false,
              }).create();

        const responsibilities: JudicialRecordResponsibility[] = [];

        for (const record of scenario.responsibilities) {
            const created = await new MemberResponsibilityRecordFactory({
                member,
                organizationId: organization.id,
                responsibility: record.responsibility,
                startDate: record.startDate,
                endDate: record.endDate ?? null,
            }).create();

            responsibilities.push({
                startDate: created.startDate,
                endDate: created.endDate,
                minimumAge: record.responsibility.judicialRecordMinimumAge,
            });
        }

        let record: JudicialRecordCurrentRecord | null = null;

        if (scenario.record) {
            const hasDocument = scenario.record.hasDocument ?? false;

            const identityHash = await selectIdentityHash(member.id);

            // A changed identity is a snapshot of a hash that is not the member's any more. Written as a
            // different hash rather than by renaming the member, so the scenario stays a property of the row.
            const snapshot = scenario.record.identityChanged
                ? identityHash.replace(/^./, (character) => (character === 'a' ? 'b' : 'a'))
                : identityHash;

            const current = new JudicialRecord();
            current.memberId = member.id;
            current.reviewDecision = scenario.record.reviewDecision;
            current.reviewedAt = scenario.record.reviewedAt ?? null;
            current.identityHash = snapshot;
            current.file = JudicialRecordFile.create({
                reference: hasDocument ? `judicial-records/${member.id}.pdf` : null,
            });
            await current.save();

            record = {
                reviewDecision: scenario.record.reviewDecision,
                identityMatches: !scenario.record.identityChanged,
                reviewedAt: scenario.record.reviewedAt ?? null,
                hasDocument,
            };
        }

        return {
            scenario,
            id: member.id,
            // The same inputs PlatformMember passes to the helper in the frontend
            helperStatus: JudicialRecordHelper.getForMember({
                firstName: member.details.firstName,
                birthDay: member.details.birthDay,
                responsibilities,
                record,
            }).status,
        };
    }

    /** The status the database derives for every member, by the expression the filter uses */
    async function selectSQLStatuses(): Promise<Map<string, string>> {
        const rows = await SQL.select(
            SQL.column('members', 'id'),
            new SQLSelectAs(
                judicialRecordStatusExpression(minimumAges),
                new SQLAlias('data__status'),
            ),
        )
            .from(SQL.table(Member.table))
            .fetch();

        const statuses = new Map<string, string>();

        for (const row of rows) {
            statuses.set(row['members']['id'] as string, row['data']['status'] as string);
        }

        return statuses;
    }

    /** The member ids the SQL filter returns, the same way GetMembersEndpoint compiles it */
    async function runSQLFilter(filter: StamhoofdFilter): Promise<string[]> {
        const rows = await SQL.select(SQL.column('members', 'id'))
            .from(SQL.table(Member.table))
            .where(
                await compileToSQLFilter(
                    filter,
                    memberFilterCompilers(organization.id, {
                        judicialRecordMinimumAges: minimumAges,
                    }),
                ),
            )
            .fetch();

        return rows.map((row) => row['members']['id'] as string).sort();
    }

    test('the helper and the SQL expression agree on every member', async () => {
        const members: { scenario: Scenario; id: string; helperStatus: JudicialRecordStatus }[] =
            [];

        for (const scenario of buildScenarios()) {
            members.push(await createScenarioMember(scenario));
        }

        const sqlStatuses = await selectSQLStatuses();

        for (const member of members) {
            expect(
                sqlStatuses.get(member.id),
                `SQL and helper disagree about "${member.scenario.name}"`,
            ).toBe(member.helperStatus);
        }

        // Every status has to be reached by some member, otherwise agreeing would prove nothing about it
        expect(new Set(members.map((m) => m.helperStatus))).toEqual(
            new Set(Object.values(JudicialRecordStatus)),
        );
    });

    test('the reviewedBy expression names who gave the standing outcome, and nobody otherwise', async () => {
        const member = await new MemberFactory({
            organization,
            firstName: 'reviewed-by',
            birthDay: { year: 1990, month: 3, day: 10 },
        }).create();

        await new MemberResponsibilityRecordFactory({
            member,
            organizationId: organization.id,
            responsibility: withAge,
            startDate: longAgo,
        }).create();

        const identityHash = await selectIdentityHash(member.id);

        /** Writes the member's one record and answers what the expression makes of it. */
        async function reviewedBy(options: {
            reviewDecision: JudicialRecordReviewDecision;
            reviewedAt: Date | null;
            userId: string | null;
            reviewerOrganizationId?: string | null;
        }): Promise<string | null> {
            for (const existing of await JudicialRecord.select()
                .where('memberId', member.id)
                .fetch()) {
                await existing.delete();
            }

            const record = new JudicialRecord();
            record.memberId = member.id;
            record.identityHash = identityHash;
            record.reviewDecision = options.reviewDecision;
            record.reviewedAt = options.reviewedAt;
            record.reviewDetails =
                options.reviewedAt === null
                    ? null
                    : JudicialRecordReviewDetails.create({
                          userId: options.userId,
                          organizationId: options.reviewerOrganizationId ?? null,
                      });
            record.file = JudicialRecordFile.create({
                reference:
                    options.reviewDecision === JudicialRecordReviewDecision.UnderReview
                        ? `judicial-records/${member.id}.pdf`
                        : null,
            });
            await record.save();

            const rows = await SQL.select(
                new SQLSelectAs(
                    judicialRecordReviewedByExpression(minimumAges),
                    new SQLAlias('data__reviewedBy'),
                ),
            )
                .from(SQL.table(Member.table))
                .where(SQL.column('members', 'id'), member.id)
                .fetch();

            return rows[0]['data']['reviewedBy'] as string | null;
        }

        const yesterday = daysFromNow(-1);

        expect(
            await reviewedBy({
                reviewDecision: JudicialRecordReviewDecision.Ok,
                reviewedAt: yesterday,
                userId: null,
            }),
        ).toBe(JudicialRecordReviewedBy.Automatic);

        // A reviewer with no organization acted for the platform
        expect(
            await reviewedBy({
                reviewDecision: JudicialRecordReviewDecision.Ok,
                reviewedAt: yesterday,
                userId: 'some-user-id',
            }),
        ).toBe(JudicialRecordReviewedBy.Platform);

        expect(
            await reviewedBy({
                reviewDecision: JudicialRecordReviewDecision.Ok,
                reviewedAt: yesterday,
                userId: 'some-user-id',
                reviewerOrganizationId: organization.id,
            }),
        ).toBe(JudicialRecordReviewedBy.Organization);

        // A temporary rejection is one only a person can give, and it never lapses
        expect(
            await reviewedBy({
                reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected,
                reviewedAt: yearsAgo(JUDICIAL_RECORD_VALIDITY_YEARS, -1),
                userId: 'some-user-id',
                reviewerOrganizationId: organization.id,
            }),
        ).toBe(JudicialRecordReviewedBy.Organization);

        // An approval that lapsed says nothing about the member any more, so neither does who gave it
        expect(
            await reviewedBy({
                reviewDecision: JudicialRecordReviewDecision.Ok,
                reviewedAt: yearsAgo(JUDICIAL_RECORD_VALIDITY_YEARS, -1),
                userId: 'some-user-id',
            }),
        ).toBeNull();

        expect(
            await reviewedBy({
                reviewDecision: JudicialRecordReviewDecision.UnderReview,
                reviewedAt: null,
                userId: null,
            }),
        ).toBeNull();
    });

    test('filtering on a status returns exactly the members the helper puts in it', async () => {
        const members: { scenario: Scenario; id: string; helperStatus: JudicialRecordStatus }[] =
            [];

        for (const scenario of buildScenarios()) {
            members.push(await createScenarioMember(scenario));
        }

        for (const status of Object.values(JudicialRecordStatus)) {
            const expected = members
                .filter((m) => m.helperStatus === status)
                .map((m) => m.id)
                .sort();
            const found = await runSQLFilter({
                id: { $in: members.map((m) => m.id) },
                judicialRecordStatus: { $in: [status] },
            });

            expect(
                found,
                `the ${status} filter should return what the helper calls ${status}`,
            ).toEqual(expected);
        }
    });
});
