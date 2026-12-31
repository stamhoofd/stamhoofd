import { Request } from '@stamhoofd/node-endpoints';
import type { Event, Organization, Token } from '@stamhoofd/models';
import { EventFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import type { SortList, StamhoofdFilter } from '@stamhoofd/structures';
import {
    EventMeta,
    LimitedFilteredRequest,
    Permissions,
    PermissionsResourceKey,
    ResourcePermissions,
    SortItemDirection,
    TranslatedString,
} from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetEventsEndpoint } from './GetEventsEndpoint.js';

const baseUrl = '/events';
const endpoint = new GetEventsEndpoint();

type Scope = { host: string; token: Token };

const eventWritePermissions = Permissions.create({
    resources: new Map([
        [
            PermissionsResourceType.Groups,
            new Map([
                [
                    PermissionsResourceKey.CurrentPeriod,
                    ResourcePermissions.create({
                        accessRights: [AccessRight.EventWrite],
                    }),
                ],
            ]),
        ],
    ]),
});

const nationalEventWritePermissions = Permissions.create({
    resources: new Map([
        [
            PermissionsResourceType.OrganizationTags,
            new Map([
                [
                    PermissionsResourceKey.All,
                    ResourcePermissions.create({
                        accessRights: [AccessRight.EventWrite],
                    }),
                ],
            ]),
        ],
    ]),
});

describe('Endpoint.GetEventsEndpoint', () => {
    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        TestUtils.setEnvironment('locales', {
            [Country.Belgium]: [Language.Dutch, Language.English, Language.French],
        });
    });

    describe('Organization context', () => {
        test('A user without permissions does not receive the events that are hidden in the calendar', async () => {
            const organization = await new OrganizationFactory({}).create();
            const visibleEvent = await new EventFactory({ organization }).create();
            const hiddenEvent = await new EventFactory({
                organization,
                meta: EventMeta.create({ visible: false }),
            }).create();

            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [visibleEvent.id, hiddenEvent.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toEqual([
                expect.objectContaining({ id: visibleEvent.id }),
            ]);
        });

        test('An admin that can write events receives the events that are hidden in the calendar', async () => {
            const organization = await new OrganizationFactory({}).create();
            const visibleEvent = await new EventFactory({ organization }).create();
            const hiddenEvent = await new EventFactory({
                organization,
                meta: EventMeta.create({ visible: false }),
            }).create();

            const user = await new UserFactory({
                organization,
                permissions: eventWritePermissions,
            }).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [visibleEvent.id, hiddenEvent.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toIncludeSameMembers([
                expect.objectContaining({ id: visibleEvent.id }),
                expect.objectContaining({ id: hiddenEvent.id }),
            ]);
        });

        test('A user without permissions does not receive the hidden events of other organizations', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();
            const hiddenEvent = await new EventFactory({
                organization: otherOrganization,
                meta: EventMeta.create({ visible: false }),
            }).create();

            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [hiddenEvent.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(0);
        });
    });

    describe('Upcoming filter', () => {
        test('Returns running events, but not ended events or events that started more than a year ago', async () => {
            const organization = await new OrganizationFactory({}).create();
            const day = 24 * 60 * 60 * 1000;
            const now = Date.now();

            const running = await new EventFactory({
                organization,
                startDate: new Date(now - 7 * day),
                endDate: new Date(now + day),
            }).create();
            const future = await new EventFactory({
                organization,
                startDate: new Date(now + 5 * day),
                endDate: new Date(now + 7 * day),
            }).create();
            const ended = await new EventFactory({
                organization,
                startDate: new Date(now - 7 * day),
                endDate: new Date(now - 2 * day),
            }).create();
            const startedLongAgo = await new EventFactory({
                organization,
                startDate: new Date(now - 400 * day),
                endDate: new Date(now + day),
            }).create();

            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);

            // The filter that the upcoming tab of the events view builds
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [running.id, future.id, ended.id, startedLongAgo.id] },
                        endDate: { $gte: new Date(now - day) },
                        startDate: { $gte: new Date(now - 365 * day) },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.map((event) => event.id).sort()).toEqual(
                [running.id, future.id].sort(),
            );
        });
    });

    describe('Member portal filter', () => {
        test.each(['of the platform', 'of the organization'])(
            'Returns running events only while members can still answer, with the feature %s',
            async (feature) => {
                const organization = await new OrganizationFactory({}).create();
                const other = await new OrganizationFactory({}).create();
                const day = 24 * 60 * 60 * 1000;
                const ids: string[] = [];
                const createEvent = async (
                    startsIn: number,
                    meta: Partial<EventMeta> = {},
                    eventOrganization: Organization | undefined = organization,
                ) => {
                    const event = await new EventFactory({
                        organization: eventOrganization,
                        startDate: new Date(Date.now() + startsIn * day),
                        endDate: new Date(Date.now() + (startsIn + 2) * day),
                        meta: EventMeta.create({ visible: true, ...meta }),
                    }).create();
                    ids.push(event.id);
                    return event;
                };
                const upcoming = await createEvent(1);
                const untilEnd = { attendanceEnabled: true, attendanceDaysBefore: null };
                const running = await createEvent(-1, untilEnd);
                await createEvent(-1);
                await createEvent(-1, { attendanceEnabled: true });
                await createEvent(-1, { ...untilEnd, attendanceEnabled: false });
                await createEvent(-1, { ...untilEnd, attendanceByMembers: false });
                await createEvent(-3, untilEnd);
                const ofOther = await createEvent(-1, untilEnd, other);
                const national = await createEvent(-1, untilEnd);
                national.organizationId = null;
                await national.save();

                const token = await SessionService.createSession(
                    await new UserFactory({}).create(),
                );
                // The filter that the events in the member portal build
                const request = Request.get({
                    path: baseUrl,
                    // In a platform, members see the events of all organizations
                    host: '',
                    query: new LimitedFilteredRequest({
                        filter: {
                            id: { $in: ids },
                            'meta.visible': true,
                            $or: [
                                { startDate: { $gt: new Date() } },
                                {
                                    organizationId:
                                        feature === 'of the platform'
                                            ? { $neq: null }
                                            : { $in: [organization.id] },
                                    endDate: { $gt: new Date() },
                                    'meta.attendanceEnabled': true,
                                    'meta.attendanceByMembers': true,
                                    'meta.attendanceDaysBefore': null,
                                },
                            ],
                        },
                        limit: 10,
                    }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                });
                const response = await testServer.test(endpoint, request);
                expect(response.body.results.map((e) => e.id).sort()).toEqual(
                    [
                        upcoming.id,
                        running.id,
                        ...(feature === 'of the platform' ? [ofOther.id] : []),
                    ].sort(),
                );
            },
        );
    });

    describe('Age filter', () => {
        test('Returns the events that are open for the age, including events without a minimum or maximum age', async () => {
            const organization = await new OrganizationFactory({}).create();
            const createEvent = (minAge: number | null, maxAge: number | null) =>
                new EventFactory({
                    organization,
                    meta: EventMeta.create({ minAge, maxAge }),
                }).create();

            const withoutLimits = await createEvent(null, null);
            const withoutMinimum = await createEvent(null, 14);
            const withoutMaximum = await createEvent(10, null);
            const fromThisAge = await createEvent(12, 16);
            const untilThisAge = await createEvent(8, 12);
            const tooOld = await createEvent(6, 11);
            const tooYoung = await createEvent(13, 18);
            const tooYoungWithoutMaximum = await createEvent(13, null);
            const tooOldWithoutMinimum = await createEvent(null, 11);

            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);

            const allIds = [
                withoutLimits,
                withoutMinimum,
                withoutMaximum,
                fromThisAge,
                untilThisAge,
                tooOld,
                tooYoung,
                tooYoungWithoutMaximum,
                tooOldWithoutMinimum,
            ].map((e) => e.id);

            // The filter that the Leeftijd filter of the events table builds
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: allIds },
                        $and: [
                            { $or: [{ minAge: { $lte: 12 } }] },
                            { $or: [{ maxAge: null }, { maxAge: { $gte: 12 } }] },
                        ],
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.map((e) => e.id)).toIncludeSameMembers([
                withoutLimits.id,
                withoutMinimum.id,
                withoutMaximum.id,
                fromThisAge.id,
                untilThisAge.id,
            ]);
        });
    });

    describe('Platform context', () => {
        test('A user without permissions does not receive the hidden events of an organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const visibleEvent = await new EventFactory({ organization }).create();
            const hiddenEvent = await new EventFactory({
                organization,
                meta: EventMeta.create({ visible: false }),
            }).create();

            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl,
                host: 'platform.stamhoofd.app',
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [visibleEvent.id, hiddenEvent.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toEqual([
                expect.objectContaining({ id: visibleEvent.id }),
            ]);
        });

        test('A user without permissions does not receive the hidden national events', async () => {
            const visibleEvent = await new EventFactory({}).create();
            const hiddenEvent = await new EventFactory({
                meta: EventMeta.create({ visible: false }),
            }).create();

            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl,
                host: 'platform.stamhoofd.app',
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [visibleEvent.id, hiddenEvent.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toEqual([
                expect.objectContaining({ id: visibleEvent.id }),
            ]);
        });

        test('A platform admin that can write national events receives the hidden national events', async () => {
            const visibleEvent = await new EventFactory({}).create();
            const hiddenEvent = await new EventFactory({
                meta: EventMeta.create({ visible: false }),
            }).create();

            const user = await new UserFactory({
                globalPermissions: nationalEventWritePermissions,
            }).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl,
                host: 'platform.stamhoofd.app',
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [visibleEvent.id, hiddenEvent.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toIncludeSameMembers([
                expect.objectContaining({ id: visibleEvent.id }),
                expect.objectContaining({ id: hiddenEvent.id }),
            ]);
        });
    });

    /**
     * Events are listed in the scope of the organization of the request host, so every test gets its own organization.
     */
    async function createScope(): Promise<Scope & { organization: Organization }> {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const token = await SessionService.createSession(user);
        return { organization, host: organization.getApiHost(), token };
    }

    async function get(
        scope: Scope,
        {
            filter,
            sort,
            limit = 100,
            search,
            language = Language.Dutch,
        }: {
            filter?: StamhoofdFilter;
            sort?: SortList;
            limit?: number;
            search?: string;
            language?: Language;
        },
    ) {
        const request = Request.get({
            path: baseUrl,
            host: scope.host,
            query: new LimitedFilteredRequest({ filter, sort, limit, search }),
            headers: {
                authorization: 'Bearer ' + scope.token.accessToken,
                'x-locale': `${language}-BE`,
            },
        });
        return await testServer.test(endpoint, request);
    }

    /**
     * Follows the 'next' request of every page, like the frontend does. That request is built from the
     * sorter's getValue, so this covers getValue -> page filter -> query -> SQL for the name sorter.
     */
    async function fetchAllPages(
        scope: Scope,
        {
            filter,
            sort,
            limit,
            language,
        }: { filter: StamhoofdFilter; sort: SortList; limit: number; language?: Language },
    ) {
        const ids: string[] = [];
        let query: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
            filter,
            sort,
            limit,
        });
        let pages = 0;

        while (query) {
            const request = Request.get({
                path: baseUrl,
                host: scope.host,
                query,
                headers: {
                    authorization: 'Bearer ' + scope.token.accessToken,
                    'x-locale': `${language ?? Language.Dutch}-BE`,
                },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);

            ids.push(...response.body.results.map((e) => e.id));
            query = response.body.next;
            pages += 1;

            if (pages > 10) {
                throw new Error('Pagination did not terminate');
            }
        }

        return ids;
    }

    /**
     * Creates events with a mix of legacy (untranslated) and translated names for a fresh organization,
     * deliberately not in alphabetical order.
     */
    async function createMixedEvents() {
        const scope = await createScope();
        const events: Event[] = [];

        for (const name of [
            'Zomerkamp',
            new TranslatedString({ nl: 'Bosspel', en: 'Forest game' }),
            'Avondspel',
            new TranslatedString({ en: 'Dance night', fr: 'Soirée dansante' }),
            new TranslatedString({ nl: 'Weekend', en: 'Weekend' }),
        ]) {
            events.push(
                await new EventFactory({ organization: scope.organization, name }).create(),
            );
        }

        const [zomerkamp, bosspel, avondspel, danceNight, weekend] = events;
        return {
            scope,
            filter: { organizationId: scope.organization.id },
            zomerkamp,
            bosspel,
            avondspel,
            danceNight,
            weekend,
        };
    }

    describe('Name sorter', () => {
        test('Events are sorted by name ascending across all pages, mixing legacy and translated names', async () => {
            const { scope, filter, zomerkamp, bosspel, avondspel, danceNight, weekend } =
                await createMixedEvents();

            const ids = await fetchAllPages(scope, {
                filter,
                sort: [{ key: 'name', order: SortItemDirection.ASC }],
                limit: 2,
            });

            expect(ids).toEqual([
                avondspel.id,
                bosspel.id,
                danceNight.id,
                weekend.id,
                zomerkamp.id,
            ]);
        });

        test('Events are sorted by name descending across all pages', async () => {
            const { scope, filter, zomerkamp, bosspel, avondspel, danceNight, weekend } =
                await createMixedEvents();

            const ids = await fetchAllPages(scope, {
                filter,
                sort: [{ key: 'name', order: SortItemDirection.DESC }],
                limit: 2,
            });

            expect(ids).toEqual([
                zomerkamp.id,
                weekend.id,
                danceNight.id,
                bosspel.id,
                avondspel.id,
            ]);
        });

        test('Events are sorted on the name in the language of the request', async () => {
            const { scope, filter, zomerkamp, bosspel, avondspel, danceNight, weekend } =
                await createMixedEvents();

            const ids = await fetchAllPages(scope, {
                filter,
                sort: [{ key: 'name', order: SortItemDirection.ASC }],
                limit: 1,
                language: Language.English,
            });

            expect(ids).toEqual([
                avondspel.id,
                danceNight.id,
                bosspel.id,
                weekend.id,
                zomerkamp.id,
            ]);
        });

        test('Events with the same name are not skipped or duplicated between pages', async () => {
            const scope = await createScope();
            const events: Event[] = [];
            for (let i = 0; i < 5; i++) {
                events.push(
                    await new EventFactory({
                        organization: scope.organization,
                        name:
                            i % 2 === 0 ? 'Kamp' : new TranslatedString({ nl: 'Kamp', en: 'Camp' }),
                    }).create(),
                );
            }

            const ids = await fetchAllPages(scope, {
                filter: { organizationId: scope.organization.id },
                sort: [{ key: 'name', order: SortItemDirection.ASC }],
                limit: 2,
            });

            expect(ids).toIncludeSameMembers(events.map((e) => e.id));
        });
    });

    describe('Name filter', () => {
        test('Filters on a legacy name', async () => {
            const { scope, filter, zomerkamp } = await createMixedEvents();

            const response = await get(scope, { filter: { ...filter, name: 'Zomerkamp' } });
            expect(response.status).toBe(200);
            expect(response.body.results.map((e) => e.id)).toEqual([zomerkamp.id]);
        });

        test('Filters on a translated name in the language of the request', async () => {
            const { scope, filter, bosspel } = await createMixedEvents();

            const dutch = await get(scope, { filter: { ...filter, name: 'Bosspel' } });
            expect(dutch.body.results.map((e) => e.id)).toEqual([bosspel.id]);

            const english = await get(scope, {
                filter: { ...filter, name: 'Forest game' },
                language: Language.English,
            });
            expect(english.body.results.map((e) => e.id)).toEqual([bosspel.id]);

            const englishNameInDutchRequest = await get(scope, {
                filter: { ...filter, name: 'Forest game' },
            });
            expect(englishNameInDutchRequest.body.results).toHaveLength(0);
        });

        test('Falls back to another language when the name has no translation for the request language', async () => {
            const { scope, filter, danceNight } = await createMixedEvents();

            const response = await get(scope, { filter: { ...filter, name: 'Dance night' } });
            expect(response.body.results.map((e) => e.id)).toEqual([danceNight.id]);
        });

        test('Searching finds a name in every language, whatever the language of the request', async () => {
            const { scope, filter, bosspel, danceNight } = await createMixedEvents();

            for (const language of [Language.Dutch, Language.English, Language.French]) {
                for (const [search, event] of [
                    ['bosspel', bosspel],
                    ['forest', bosspel],
                    ['dance', danceNight],
                    ['soiree', danceNight],
                ] as const) {
                    const response = await get(scope, { filter, search, language });
                    expect(
                        response.body.results.map((e) => e.id),
                        `${search} in ${language}`,
                    ).toEqual([event.id]);
                }
            }
        });

        test('Searching does not match across two languages', async () => {
            const { scope, filter } = await createMixedEvents();

            const response = await get(scope, { filter, search: 'bosspel forest' });
            expect(response.body.results).toHaveLength(0);
        });

        test('Searching matches legacy and translated names', async () => {
            const { scope, filter, zomerkamp, bosspel, avondspel } = await createMixedEvents();

            const response = await get(scope, { filter, search: 'spel' });
            expect(response.body.results.map((e) => e.id)).toIncludeSameMembers([
                bosspel.id,
                avondspel.id,
            ]);

            const kamp = await get(scope, { filter, search: 'kamp' });
            expect(kamp.body.results.map((e) => e.id)).toEqual([zomerkamp.id]);
        });
    });
});
