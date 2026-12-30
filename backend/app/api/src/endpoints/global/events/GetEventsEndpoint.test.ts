import { Request } from '@stamhoofd/node-endpoints';
import { EventFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import {
    EventMeta,
    LimitedFilteredRequest,
    Permissions,
    PermissionsResourceKey,
    ResourcePermissions,
} from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetEventsEndpoint } from './GetEventsEndpoint.js';

const baseUrl = '/events';
const endpoint = new GetEventsEndpoint();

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
        test('Returns running events only while members can still answer', async () => {
            const organization = await new OrganizationFactory({}).create();
            const day = 24 * 60 * 60 * 1000;
            const createEvent = async (startsIn: number, meta: Partial<EventMeta> = {}) =>
                await new EventFactory({
                    organization,
                    startDate: new Date(Date.now() + startsIn * day),
                    endDate: new Date(Date.now() + (startsIn + 2) * day),
                    meta: EventMeta.create({ visible: true, ...meta }),
                }).create();
            const upcoming = await createEvent(1);
            const untilEnd = { attendanceEnabled: true, attendanceDaysBefore: null };
            const running = await createEvent(-1, untilEnd);
            await createEvent(-1);
            await createEvent(-1, { attendanceEnabled: true });
            await createEvent(-1, { ...untilEnd, attendanceEnabled: false });
            await createEvent(-1, { ...untilEnd, attendanceByMembers: false });
            await createEvent(-3, untilEnd);

            const token = await SessionService.createSession(await new UserFactory({}).create());
            // The filter that the events in the member portal build
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        organizationId: organization.id,
                        'meta.visible': true,
                        $or: [
                            { startDate: { $gt: new Date() } },
                            {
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
                [upcoming.id, running.id].sort(),
            );
        });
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
});
