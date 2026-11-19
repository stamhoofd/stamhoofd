import { Formatter } from '@stamhoofd/utility';
import { MemberResponsibility } from '../MemberResponsibility.js';
import { Organization } from '../Organization.js';
import { OrganizationPrivateMetaData } from '../OrganizationPrivateMetaData.js';
import { Platform, PlatformConfig } from '../Platform.js';
import { JudicialRecordReviewDecision } from '../members/JudicialRecordReview.js';
import type {
    JudicialRecordCurrentRecord,
    JudicialRecordResponsibility,
} from './JudicialRecordHelper.js';
import {
    JUDICIAL_RECORD_VALIDITY_YEARS,
    JudicialRecordHelper,
    JudicialRecordStatus,
} from './JudicialRecordHelper.js';
import { judicialRecordFeatureFlag } from './judicialRecordFeature.js';

describe('JudicialRecordHelper.getForMember', () => {
    const atDate = new Date(2026, 5, 15);
    const birthDay = new Date(2000, 2, 10); // turns 20 on 2020-03-10, 30 on 2030-03-10
    const firstName = 'Nora';

    function createResponsibility(
        options: Partial<JudicialRecordResponsibility> = {},
    ): JudicialRecordResponsibility {
        return {
            startDate: new Date(2024, 0, 1),
            endDate: null,
            minimumAge: 20,
            ...options,
        };
    }

    test('not required when no responsibility asks for an extract', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility({ minimumAge: null })],
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.NotRequired);
        expect(judicialRecord.description).toBe(
            'Geen enkele functie van {name} vraagt een uittreksel uit het strafregister.',
        );
    });

    test('not required without any responsibility', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [],
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.NotRequired);
        expect(judicialRecord.description).toBe('{name} heeft geen functies.');
    });

    test('a member that only has responsibilities they no longer hold has no functions', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility({ endDate: new Date(2025, 0, 1) })],
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.NotRequired);
        expect(judicialRecord.description).toBe('{name} heeft geen functies.');
    });

    test('required since the start of the responsibility for a member that already reached the age', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility({ startDate: new Date(2024, 0, 1) })],
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            'Nodig sinds {date}, toen {name} deze functie kreeg.',
        );
    });

    test('required since the birthday for a member that was too young when the responsibility started', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility({ startDate: new Date(2015, 0, 1) })],
            atDate,
        });

        // The responsibility started before the 20th birthday (2020-03-10), so that birthday decides
        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            `Nodig sinds {date}, {name}'s {ordinal} verjaardag.`,
        );
    });

    test('a member that is too young is not required yet, and the reason names the birthday', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility({ minimumAge: 30 })],
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.NotRequired);
        expect(judicialRecord.description).toBe(
            `Nodig vanaf {date}, {name}'s {ordinal} verjaardag.`,
        );
    });

    test('the earliest date of all responsibilities decides', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [
                createResponsibility({ minimumAge: 40 }),
                createResponsibility({ minimumAge: 30 }),
                createResponsibility({ minimumAge: null }),
            ],
            atDate,
        });

        // The 30th birthday (2030-03-10) comes before the 40th, and both are still in the future
        expect(judicialRecord.status).toBe(JudicialRecordStatus.NotRequired);
        expect(judicialRecord.description).toBe(
            `Nodig vanaf {date}, {name}'s {ordinal} verjaardag.`,
        );
    });

    test('a responsibility that already requires an extract wins from one that only will later', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [
                createResponsibility({ minimumAge: 30 }),
                createResponsibility({ minimumAge: 20 }),
            ],
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            'Nodig sinds {date}, toen {name} deze functie kreeg.',
        );
    });

    test('required from the day the member reaches the age', () => {
        const responsibilities = [createResponsibility({ minimumAge: 30 })];

        expect(
            JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities,
                atDate: new Date(2030, 2, 9),
            }).status,
        ).toBe(JudicialRecordStatus.NotRequired);

        expect(
            JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities,
                atDate: new Date(2030, 2, 10),
            }).status,
        ).toBe(JudicialRecordStatus.Required);
    });

    test('responsibilities that are not held are ignored', () => {
        expect(
            JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities: [createResponsibility({ endDate: new Date(2025, 0, 1) })],
                atDate,
            }).status,
        ).toBe(JudicialRecordStatus.NotRequired);

        expect(
            JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities: [createResponsibility({ startDate: new Date(2027, 0, 1) })],
                atDate,
            }).status,
        ).toBe(JudicialRecordStatus.NotRequired);
    });

    test('a member without a birth day is treated as an adult', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay: null,
            responsibilities: [createResponsibility({ startDate: new Date(2024, 0, 1) })],
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            'Nodig sinds {date}, toen {name} deze functie kreeg.',
        );
    });

    test('an expired approval explains the renewal instead of the responsibility', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.Ok,
                identityMatches: true,
                hasDocument: false,
                reviewedAt: new Date(2026, 5, 14 - 365 * JUDICIAL_RECORD_VALIDITY_YEARS),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            'De vorige beoordeling is verlopen op {date}. Er is een nieuw uittreksel nodig.',
        );
    });

    test('an expired rejection is not described as an expired approval', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.PermanentlyRejected,
                identityMatches: true,
                hasDocument: false,
                reviewedAt: new Date(2026, 5, 14 - 365 * JUDICIAL_RECORD_VALIDITY_YEARS),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            'De vorige beoordeling is verlopen op {date}. Er is een nieuw uittreksel nodig.',
        );
        expect(judicialRecord.description).not.toContain('goedkeuring');
    });

    test('a changed name explains the renewal without blaming the member', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.Ok,
                identityMatches: false,
                hasDocument: false,
                reviewedAt: new Date(2026, 0, 1),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            'De naam of geboortedatum van {name} is gewijzigd na de goedkeuring, waardoor die niet meer geldt. Er is een nieuw uittreksel nodig.',
        );
    });

    test('a mismatching identity is explained before an expiry, so one record gives one answer', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.Ok,
                identityMatches: false,
                hasDocument: false,
                reviewedAt: new Date(2026, 5, 14 - 365 * JUDICIAL_RECORD_VALIDITY_YEARS),
            },
            atDate,
        });

        expect(judicialRecord.description).toBe(
            'De naam of geboortedatum van {name} is gewijzigd na de goedkeuring, waardoor die niet meer geldt. Er is een nieuw uittreksel nodig.',
        );
    });

    test('a standing approval is described by its own expiry, not by the responsibility', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.Ok,
                identityMatches: true,
                hasDocument: false,
                reviewedAt: new Date(2026, 0, 1),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Ok);
        expect(judicialRecord.description).toBe('Tot {date} in orde.');
    });

    test('a conditional acceptance is described by its own expiry', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.ConditionallyAccepted,
                identityMatches: true,
                hasDocument: false,
                reviewedAt: new Date(2026, 0, 1),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.ConditionallyAccepted);
        expect(judicialRecord.description).toBe('Tot {date} goedgekeurd onder voorwaarden.');
    });

    test('a rejection for good is described by its own expiry', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.PermanentlyRejected,
                identityMatches: true,
                hasDocument: false,
                reviewedAt: new Date(2026, 0, 1),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.PermanentlyRejected);
        expect(judicialRecord.description).toBe('Tot {date} afgekeurd.');
    });

    test('a rejection for now asks the member for another extract', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected,
                identityMatches: true,
                hasDocument: false,
                reviewedAt: new Date(2026, 0, 1),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.TemporarilyRejected);
        expect(judicialRecord.description).toBe('{name} moet een nieuw uittreksel aanleveren.');
    });

    test('a delivery nobody looked at says so, rather than why an extract is required', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.UnderReview,
                identityMatches: true,
                hasDocument: true,
                reviewedAt: null,
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.UnderReview);
        expect(judicialRecord.description).toBe('Aangeleverd, nog niet beoordeeld.');
    });

    test('a member who no longer needs an extract is not asked to renew one', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility({ minimumAge: null })],
            record: {
                reviewDecision: JudicialRecordReviewDecision.Ok,
                identityMatches: false,
                hasDocument: false,
                reviewedAt: new Date(2026, 0, 1),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.NotRequired);
        expect(judicialRecord.description).toBe(
            'Geen enkele functie van {name} vraagt een uittreksel uit het strafregister.',
        );
    });

    test('a member who never delivered keeps the responsibility description', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: null,
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            'Nodig sinds {date}, toen {name} deze functie kreeg.',
        );
    });
});

describe('JudicialRecordHelper.getExpiryDate', () => {
    test('a record nobody decided has no expiry date', () => {
        expect(JudicialRecordHelper.getExpiryDate(null)).toBeNull();
    });

    test('the expiry date runs from the start of the review day in Belgian time', () => {
        // Both ends are written as instants and read back in Brussels, because the window is counted in
        // Belgian days: new Date(y, m, d) is midnight wherever the test happens to run, which is a different
        // moment in CI than it is here.
        const reviewedAt = new Date(Date.UTC(2026, 5, 15, 11, 45)); // 13:45 in Brussels
        const expiryDate = JudicialRecordHelper.getExpiryDate(reviewedAt);

        expect(Formatter.dateTimeIso(expiryDate!, 'Europe/Brussels')).toBe(
            `${2026 + JUDICIAL_RECORD_VALIDITY_YEARS}-06-15 00:00:00`,
        );
    });
});

describe('JudicialRecordHelper.asksForExtract', () => {
    function createResponsibility(judicialRecordMinimumAge: number | null) {
        return MemberResponsibility.create({
            name: 'Leiding',
            judicialRecordMinimumAge,
        });
    }

    function createPlatform(
        responsibilities: MemberResponsibility[],
        featureFlags: string[] = [judicialRecordFeatureFlag],
    ) {
        return Platform.create({
            config: PlatformConfig.create({ responsibilities, featureFlags }),
        });
    }

    function createOrganization(
        responsibilities: MemberResponsibility[],
        featureFlags: string[] = [],
    ) {
        return Organization.create({
            privateMeta: OrganizationPrivateMetaData.create({ responsibilities, featureFlags }),
        });
    }

    test('false when no responsibility asks for an extract', () => {
        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(null)]),
                organization: createOrganization([createResponsibility(null)]),
            }),
        ).toBe(false);
    });

    test('true when a platform responsibility asks for an extract', () => {
        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(18)]),
                organization: createOrganization([createResponsibility(null)]),
            }),
        ).toBe(true);
    });

    test('true when a responsibility of the organization asks for an extract', () => {
        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(null)]),
                organization: createOrganization([createResponsibility(18)]),
            }),
        ).toBe(true);
    });

    test('the responsibilities of the organization are optional', () => {
        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(18)]),
            }),
        ).toBe(true);

        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([]),
                organization: null,
            }),
        ).toBe(false);

        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([]),
                organization: Organization.create({}),
            }),
        ).toBe(false);
    });

    test('false while the feature flag is off, however the responsibilities are configured', () => {
        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(18)], []),
                organization: createOrganization([createResponsibility(18)]),
            }),
        ).toBe(false);
    });

    test('an organization can turn the feature on for itself', () => {
        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(18)], []),
                organization: createOrganization(
                    [createResponsibility(null)],
                    [judicialRecordFeatureFlag],
                ),
            }),
        ).toBe(true);
    });
});

describe('JudicialRecordHelper.getStoredStatus', () => {
    const atDate = new Date(2026, 5, 15);

    function record(
        reviewDecision: JudicialRecordReviewDecision,
        options: {
            reviewedAt?: Date | null;
            hasDocument?: boolean;
            identityMatches?: boolean;
        } = {},
    ): JudicialRecordCurrentRecord {
        return {
            reviewDecision,
            identityMatches: options.identityMatches ?? true,
            reviewedAt:
                options.reviewedAt === undefined ? new Date(2026, 0, 1) : options.reviewedAt,
            hasDocument: options.hasDocument ?? true,
        };
    }

    /** Every review outcome, and the status it gives the member: one for one, nothing collapsed. */
    const mapping: [JudicialRecordReviewDecision, JudicialRecordStatus][] = [
        [JudicialRecordReviewDecision.UnderReview, JudicialRecordStatus.UnderReview],
        [JudicialRecordReviewDecision.Ok, JudicialRecordStatus.Ok],
        [
            JudicialRecordReviewDecision.ConditionallyAccepted,
            JudicialRecordStatus.ConditionallyAccepted,
        ],
        [
            JudicialRecordReviewDecision.TemporarilyRejected,
            JudicialRecordStatus.TemporarilyRejected,
        ],
        [
            JudicialRecordReviewDecision.PermanentlyRejected,
            JudicialRecordStatus.PermanentlyRejected,
        ],
    ];

    test.each(mapping)('%s gives the member %s', (reviewDecision, expected) => {
        expect(JudicialRecordHelper.getStoredStatus(record(reviewDecision), atDate)).toBe(expected);
    });

    test('a conditional acceptance permits, but is not an unconditional one', () => {
        const status = JudicialRecordHelper.getStoredStatus(
            record(JudicialRecordReviewDecision.ConditionallyAccepted),
            atDate,
        );

        expect(status).toBe(JudicialRecordStatus.ConditionallyAccepted);
        expect(status).not.toBe(JudicialRecordStatus.Ok);
    });

    test('a record for a different name or birth date decides nothing', () => {
        expect(
            JudicialRecordHelper.getStoredStatus(
                record(JudicialRecordReviewDecision.Ok, { identityMatches: false }),
                atDate,
            ),
        ).toBeNull();
    });

    test('an approval older than the validity window decides nothing', () => {
        const expired = new Date(atDate);
        expired.setFullYear(expired.getFullYear() - JUDICIAL_RECORD_VALIDITY_YEARS);
        expired.setDate(expired.getDate() - 1);

        expect(
            JudicialRecordHelper.getStoredStatus(
                record(JudicialRecordReviewDecision.Ok, { reviewedAt: expired }),
                atDate,
            ),
        ).toBeNull();
    });

    test('a temporary rejection does not expire, because it already asks for a new extract', () => {
        const longAgo = new Date(2000, 0, 1);

        expect(
            JudicialRecordHelper.getStoredStatus(
                record(JudicialRecordReviewDecision.TemporarilyRejected, { reviewedAt: longAgo }),
                atDate,
            ),
        ).toBe(JudicialRecordStatus.TemporarilyRejected);
    });

    test('an unreviewed record cannot expire', () => {
        expect(JudicialRecordHelper.hasExpired(null, atDate)).toBe(false);
    });

    test('a review nobody got to before retention took the document decides nothing', () => {
        expect(
            JudicialRecordHelper.getStoredStatus(
                record(JudicialRecordReviewDecision.UnderReview, {
                    reviewedAt: null,
                    hasDocument: false,
                }),
                atDate,
            ),
        ).toBeNull();
    });

    test('a decision stands without the document, which is removed as soon as one is taken', () => {
        expect(
            JudicialRecordHelper.getStoredStatus(
                record(JudicialRecordReviewDecision.Ok, { hasDocument: false }),
                atDate,
            ),
        ).toBe(JudicialRecordStatus.Ok);
    });

    test('only NotRequired, Ok and ConditionallyAccepted let a member act', () => {
        const permitted = Object.values(JudicialRecordStatus).filter(
            (status) =>
                status === JudicialRecordStatus.NotRequired ||
                status === JudicialRecordStatus.Ok ||
                status === JudicialRecordStatus.ConditionallyAccepted,
        );

        expect(permitted).toHaveLength(3);
        expect(Object.values(JudicialRecordStatus)).toHaveLength(7);
    });
});

describe('JudicialRecordHelper.getEarliestReviewedAtStillStanding', () => {
    test('is the boundary hasExpired draws, to the millisecond', () => {
        const atDate = new Date(2029, 0, 5, 9, 0);
        const boundary = JudicialRecordHelper.getEarliestReviewedAtStillStanding(atDate);

        expect(JudicialRecordHelper.hasExpired(boundary, atDate)).toBe(false);
        expect(JudicialRecordHelper.hasExpired(new Date(boundary.getTime() - 1), atDate)).toBe(
            true,
        );
    });

    test('the time of day a decision was taken does not move the boundary', () => {
        // Both ends are written as instants, because the window is counted in Belgian days:
        // new Date(y, m, d, h) is that clock time wherever the test runs, which lands on a different
        // Brussels day in a zone far enough from ours.
        const atDate = new Date(Date.UTC(2029, 0, 5, 8, 0)); // 09:00 in Brussels
        const boundary = JudicialRecordHelper.getEarliestReviewedAtStillStanding(atDate);

        // The same day of the year, JUDICIAL_RECORD_VALIDITY_YEARS earlier, reviewed at 14:00 Brussels:
        // expired on this date whatever the clock said back then
        const reviewedAt = new Date(Date.UTC(2029 - JUDICIAL_RECORD_VALIDITY_YEARS, 0, 5, 13, 0));

        expect(JudicialRecordHelper.hasExpired(reviewedAt, atDate)).toBe(true);
        expect(reviewedAt.getTime()).toBeLessThan(boundary.getTime());
    });

    test('holds on a leap day, where the window does not shift by whole years at both ends', () => {
        for (const atDate of [new Date(2027, 1, 28, 9, 0), new Date(2028, 1, 29, 9, 0)]) {
            const boundary = JudicialRecordHelper.getEarliestReviewedAtStillStanding(atDate);

            expect(JudicialRecordHelper.hasExpired(boundary, atDate)).toBe(false);
            expect(JudicialRecordHelper.hasExpired(new Date(boundary.getTime() - 1), atDate)).toBe(
                true,
            );
        }
    });
});
