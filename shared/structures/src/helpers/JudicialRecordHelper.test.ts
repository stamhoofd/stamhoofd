import { readFileSync } from 'node:fs';
import { TestUtils } from '@stamhoofd/test-utils';
import { Formatter } from '@stamhoofd/utility';
import { afterEach, beforeEach, vi } from 'vitest';
import { MemberResponsibility } from '../MemberResponsibility.js';
import { Organization } from '../Organization.js';
import { OrganizationPrivateMetaData } from '../OrganizationPrivateMetaData.js';
import { Platform, PlatformConfig } from '../Platform.js';
import { UmbrellaOrganization } from '../UmbrellaOrganization.js';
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

const dutchMessages = JSON.parse(
    readFileSync(new URL('../../../locales/src/nl.json', import.meta.url), 'utf8'),
) as Record<string, string>;

function getDutchMessage(key: string): string {
    return dutchMessages[key] ?? key;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('JudicialRecordHelper.getForMember', () => {
    const atDate = new Date(2026, 5, 15);
    const birthDay = new Date(2000, 2, 10); // turns 20 on 2020-03-10, 30 on 2030-03-10
    const firstName = 'Nora';

    beforeEach(() => {
        vi.stubGlobal('$t', getDutchMessage);
    });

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
            'Verplicht sinds {date}, toen {name} deze functie kreeg.',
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
            `Verplicht sinds {date}, {name}'s {ordinal} verjaardag.`,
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
            `Verplicht vanaf {date}, {name}'s {ordinal} verjaardag.`,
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
            `Verplicht vanaf {date}, {name}'s {ordinal} verjaardag.`,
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
            'Verplicht sinds {date}, toen {name} deze functie kreeg.',
        );
    });

    test('required from one month before the member reaches the age', () => {
        const responsibilities = [createResponsibility({ minimumAge: 30 })];

        expect(
            JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities,
                atDate: new Date(2030, 1, 9),
            }).status,
        ).toBe(JudicialRecordStatus.NotRequired);

        expect(
            JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities,
                atDate: new Date(2030, 1, 10),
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
            'Verplicht sinds {date}, toen {name} deze functie kreeg.',
        );
    });

    test('an expired approval explains the renewal instead of the responsibility', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.Ok,
                deliveredAt: new Date(2025, 11, 20),
                identityMatches: true,
                hasDocument: false,
                reviewedAt: new Date(2026, 5, 14 - 365 * JUDICIAL_RECORD_VALIDITY_YEARS),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            'Opnieuw verplicht sinds {date}, toen de vorige beoordeling verliep.',
        );
    });

    test('a changed name explains the renewal without blaming the member', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.Ok,
                deliveredAt: new Date(2025, 11, 20),
                identityMatches: false,
                hasDocument: false,
                reviewedAt: new Date(2026, 0, 1),
            },
            atDate,
        });

        expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
        expect(judicialRecord.description).toBe(
            'Opnieuw verplicht omdat de naam of geboortedatum van {name} gewijzigd is sinds het vorige uittreksel.',
        );
    });

    test('a mismatching identity is explained before an expiry, so one record gives one answer', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility()],
            record: {
                reviewDecision: JudicialRecordReviewDecision.Ok,
                deliveredAt: new Date(2025, 11, 20),
                identityMatches: false,
                hasDocument: false,
                reviewedAt: new Date(2026, 5, 14 - 365 * JUDICIAL_RECORD_VALIDITY_YEARS),
            },
            atDate,
        });

        expect(judicialRecord.description).toBe(
            'Opnieuw verplicht omdat de naam of geboortedatum van {name} gewijzigd is sinds het vorige uittreksel.',
        );
    });

    test('a member who no longer needs an extract is not asked to renew one', () => {
        const judicialRecord = JudicialRecordHelper.getForMember({
            firstName,
            birthDay,
            responsibilities: [createResponsibility({ minimumAge: null })],
            record: {
                reviewDecision: JudicialRecordReviewDecision.Ok,
                deliveredAt: new Date(2025, 11, 20),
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
            'Verplicht sinds {date}, toen {name} deze functie kreeg.',
        );
    });
});

/**
 * The descriptions above are compared as Dutch templates, which cannot tell one date from another. These
 * fill the placeholders in, so they check which date each status names.
 */
describe('JudicialRecordHelper.getForMember names the date that fits the status', () => {
    // Noon in UTC is the same day in Brussels, so the formatted days do not depend on where the test runs
    const day = (year: number, month: number, date: number) =>
        new Date(Date.UTC(year, month, date, 12));
    const format = (date: Date) => Formatter.date(date, true);

    const atDate = day(2026, 5, 15);
    const birthDay = day(2000, 2, 10);
    const firstName = 'Nora';

    beforeEach(() => {
        vi.stubGlobal('$t', (key: string, replace?: Record<string, string>) =>
            getDutchMessage(key).replace(
                /\{(\w+)\}/g,
                (match, name: string) => replace?.[name] ?? match,
            ),
        );
    });

    test('the start of the responsibility, for a member who was old enough when they got it', () => {
        const startDate = day(2024, 0, 1);

        expect(
            JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities: [{ startDate, endDate: null, minimumAge: 20 }],
                atDate,
            }).description,
        ).toBe(`Verplicht sinds ${format(startDate)}, toen Nora deze functie kreeg.`);
    });

    test('the birthday that made the member old enough, once it has passed', () => {
        expect(
            JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities: [{ startDate: day(2015, 0, 1), endDate: null, minimumAge: 20 }],
                atDate,
            }).description,
        ).toBe(
            `Verplicht sinds ${format(day(2020, 2, 10))}, Nora's ${Formatter.ordinalNumber(20)} verjaardag.`,
        );
    });

    test('the coming birthday, once the extract is already asked for', () => {
        const responsibilities = [
            { startDate: day(2015, 0, 1), endDate: null, minimumAge: 20 },
            { startDate: day(2015, 0, 1), endDate: null, minimumAge: 30 },
        ];
        const on = (atDate: Date) =>
            JudicialRecordHelper.getForMember({ firstName, birthDay, responsibilities, atDate });
        const birthday = `${format(day(2020, 2, 10))}, Nora's ${Formatter.ordinalNumber(20)} verjaardag.`;

        expect(on(day(2020, 1, 9))).toEqual({
            status: JudicialRecordStatus.NotRequired,
            description: `Verplicht vanaf ${birthday}`,
        });
        for (const atDate of [day(2020, 1, 10), day(2020, 2, 9)]) {
            expect(on(atDate)).toEqual({
                status: JudicialRecordStatus.Required,
                description: `Binnenkort verplicht: vanaf ${birthday}`,
            });
        }
        expect(on(day(2020, 2, 10))).toEqual({
            status: JudicialRecordStatus.Required,
            description: `Verplicht sinds ${birthday}`,
        });
    });

    test('the birthday that will make the member old enough, before it comes', () => {
        expect(
            JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities: [{ startDate: day(2024, 0, 1), endDate: null, minimumAge: 30 }],
                atDate,
            }).description,
        ).toBe(
            `Verplicht vanaf ${format(day(2030, 2, 10))}, Nora's ${Formatter.ordinalNumber(30)} verjaardag.`,
        );
    });

    describe('for a status the record decided', () => {
        const responsibilities = [{ startDate: day(2024, 0, 1), endDate: null, minimumAge: 20 }];
        const deliveredAt = day(2025, 11, 20);
        const reviewedAt = day(2026, 0, 15);

        /** The first day the decision no longer stands. */
        const expiryDate = day(2026 + JUDICIAL_RECORD_VALIDITY_YEARS, 0, 15);

        function getForRecord(
            reviewDecision: JudicialRecordReviewDecision,
            recordReviewedAt: Date | null = reviewedAt,
        ) {
            return JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities,
                record: {
                    reviewDecision,
                    identityMatches: true,
                    deliveredAt,
                    reviewedAt: recordReviewedAt,
                    // A decision removes the document, so only an extract nobody looked at still has one
                    hasDocument: recordReviewedAt === null,
                },
                atDate,
            });
        }

        test('an extract nobody looked at yet names the day it was uploaded', () => {
            const judicialRecord = getForRecord(JudicialRecordReviewDecision.UnderReview, null);

            expect(judicialRecord.status).toBe(JudicialRecordStatus.UnderReview);
            expect(judicialRecord.description).toBe(`Geüpload op ${format(deliveredAt)}.`);
        });

        test('an approval names the day it was checked and the day it stops holding', () => {
            const judicialRecord = getForRecord(JudicialRecordReviewDecision.Ok);

            expect(judicialRecord.status).toBe(JudicialRecordStatus.Ok);
            expect(judicialRecord.description).toBe(
                `Gecontroleerd op ${format(reviewedAt)}, geldig tot ${format(expiryDate)}.`,
            );
        });

        test('a rejection for now asks for another extract', () => {
            const judicialRecord = getForRecord(JudicialRecordReviewDecision.TemporarilyRejected);

            expect(judicialRecord.status).toBe(JudicialRecordStatus.TemporarilyRejected);
            expect(judicialRecord.description).toBe(
                `Foutief document, beoordeeld op ${format(reviewedAt)}. Nora moet een nieuw uittreksel uploaden.`,
            );
        });

        test('a record is not described once the member no longer needs an extract', () => {
            const judicialRecord = JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities: [{ ...responsibilities[0], minimumAge: null }],
                record: {
                    reviewDecision: JudicialRecordReviewDecision.Ok,
                    identityMatches: true,
                    deliveredAt,
                    reviewedAt,
                    hasDocument: false,
                },
                atDate,
            });

            expect(judicialRecord.status).toBe(JudicialRecordStatus.NotRequired);
            expect(judicialRecord.description).toBe(
                'Geen enkele functie van Nora vraagt een uittreksel uit het strafregister.',
            );
        });
    });

    describe('for a member who has to deliver again', () => {
        const deliveredAt = day(2025, 11, 20);

        function getForRecord(
            record: Partial<JudicialRecordCurrentRecord>,
            startDate: Date = day(2024, 0, 1),
        ) {
            return JudicialRecordHelper.getForMember({
                firstName,
                birthDay,
                responsibilities: [{ startDate, endDate: null, minimumAge: 20 }],
                record: {
                    reviewDecision: JudicialRecordReviewDecision.Ok,
                    identityMatches: true,
                    deliveredAt,
                    reviewedAt: day(2026, 0, 15),
                    hasDocument: false,
                    ...record,
                },
                atDate,
            });
        }

        test('a changed name asks for a new extract, whatever happened to the previous one', () => {
            for (const record of [
                { reviewDecision: JudicialRecordReviewDecision.Ok },
                {
                    reviewDecision: JudicialRecordReviewDecision.UnderReview,
                    reviewedAt: null,
                    hasDocument: true,
                },
                { reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected },
            ]) {
                const judicialRecord = getForRecord({ ...record, identityMatches: false });

                expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
                expect(judicialRecord.description).toBe(
                    'Opnieuw verplicht omdat de naam of geboortedatum van Nora gewijzigd is sinds het vorige uittreksel.',
                );
            }
        });

        test('an extract retention removed before anybody looked at it names the day it was uploaded', () => {
            const judicialRecord = getForRecord({
                reviewDecision: JudicialRecordReviewDecision.UnderReview,
                reviewedAt: null,
                hasDocument: false,
            });

            expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
            expect(judicialRecord.description).toBe(
                `Opnieuw verplicht omdat het uittreksel dat op ${format(deliveredAt)} geüpload werd, verwijderd is voordat het beoordeeld werd.`,
            );
        });

        test('an expired decision names the day it stopped holding', () => {
            const judicialRecord = getForRecord({ reviewedAt: day(2023, 0, 15) });

            expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
            expect(judicialRecord.description).toBe(
                `Opnieuw verplicht sinds ${format(day(2026, 0, 15))}, toen de vorige beoordeling verliep.`,
            );
        });

        test('a decision that expired before the responsibility started is not what asks for an extract', () => {
            const startDate = day(2026, 2, 1);
            const judicialRecord = getForRecord({ reviewedAt: day(2022, 0, 15) }, startDate);

            expect(judicialRecord.status).toBe(JudicialRecordStatus.Required);
            expect(judicialRecord.description).toBe(
                `Verplicht sinds ${format(startDate)}, toen Nora deze functie kreeg.`,
            );
        });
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
        TestUtils.setEnvironment('userMode', 'platform');
        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(18)]),
                organization: createOrganization([createResponsibility(null)]),
            }),
        ).toBe(true);
    });

    test('true in organization mode when a responsibility the organization defined itself has an age', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(null)], []),
                organization: createOrganization(
                    [createResponsibility(18)],
                    [judicialRecordFeatureFlag],
                ),
            }),
        ).toBe(true);
    });

    test('false on a platform when only a responsibility the organization defined itself has an age', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(null)]),
                organization: createOrganization([createResponsibility(18)]),
            }),
        ).toBe(false);
    });

    test('the organization is optional', () => {
        TestUtils.setEnvironment('userMode', 'platform');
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

    test.each([
        ['organization', false],
        ['platform', true],
    ] as const)(
        'in userMode %s the platform turning the feature on gives %s',
        (userMode, expected) => {
            TestUtils.setEnvironment('userMode', userMode);

            expect(
                JudicialRecordHelper.asksForExtract({
                    platform: createPlatform([createResponsibility(18)]),
                    organization: createOrganization([createResponsibility(18)]),
                }),
            ).toBe(expected);
        },
    );

    test.each([
        ['organization', true],
        ['platform', false],
    ] as const)(
        'in userMode %s an organization turning the feature on for itself gives %s',
        (userMode, expected) => {
            TestUtils.setEnvironment('userMode', userMode);

            expect(
                JudicialRecordHelper.asksForExtract({
                    platform: createPlatform([createResponsibility(18)], []),
                    organization: createOrganization(
                        [createResponsibility(null)],
                        [judicialRecordFeatureFlag],
                    ),
                }),
            ).toBe(expected);
        },
    );

    test.each([
        [UmbrellaOrganization.KSA, false],
        [UmbrellaOrganization.FOS, false],
        [UmbrellaOrganization.ScoutsEnGidsenVlaanderen, false],
        [UmbrellaOrganization.ChiroNationaal, true],
        [null, true],
    ])(
        'in organization mode a group of umbrella organization %s that turned the feature on gives %s',
        (umbrellaOrganization, expected) => {
            TestUtils.setEnvironment('userMode', 'organization');

            const organization = createOrganization(
                [createResponsibility(18)],
                [judicialRecordFeatureFlag],
            );
            organization.meta.umbrellaOrganization = umbrellaOrganization;

            expect(
                JudicialRecordHelper.asksForExtract({
                    platform: createPlatform([], []),
                    organization,
                }),
            ).toBe(expected);
        },
    );

    test('on a platform the umbrella organization of an organization does not matter', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const organization = createOrganization([]);
        organization.meta.umbrellaOrganization = UmbrellaOrganization.KSA;

        expect(
            JudicialRecordHelper.asksForExtract({
                platform: createPlatform([createResponsibility(18)]),
                organization,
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
            deliveredAt: new Date(2025, 11, 20),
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
            JudicialRecordReviewDecision.TemporarilyRejected,
            JudicialRecordStatus.TemporarilyRejected,
        ],
    ];

    test.each(mapping)('%s gives the member %s', (reviewDecision, expected) => {
        expect(JudicialRecordHelper.getStoredStatus(record(reviewDecision), atDate)).toBe(expected);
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

    test('only NotRequired and Ok let a member act', () => {
        const permitted = Object.values(JudicialRecordStatus).filter(
            (status) =>
                status === JudicialRecordStatus.NotRequired || status === JudicialRecordStatus.Ok,
        );

        expect(permitted).toHaveLength(2);
        expect(Object.values(JudicialRecordStatus)).toHaveLength(5);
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
