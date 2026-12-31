import { Request } from '@stamhoofd/node-endpoints';
import {
    EventFactory,
    EventNotificationFactory,
    OrganizationFactory,
    UserFactory,
} from '@stamhoofd/models';
import {
    CountFilteredRequest,
    LimitedFilteredRequest,
    Permissions,
    PermissionsResourceKey,
    ResourcePermissions,
    SortItemDirection,
    TranslatedString,
} from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { Language } from '@stamhoofd/types/Language';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetEventNotificationsCountEndpoint } from './GetEventNotificationsCountEndpoint.js';
import { GetEventNotificationsEndpoint } from './GetEventNotificationsEndpoint.js';

const baseUrl = '/event-notifications';
const endpoint = new GetEventNotificationsEndpoint();
const countEndpoint = new GetEventNotificationsCountEndpoint();

const reviewerPermissions = Permissions.create({
    resources: new Map([
        [
            PermissionsResourceType.OrganizationTags,
            new Map([
                [
                    PermissionsResourceKey.All,
                    ResourcePermissions.create({
                        accessRights: [AccessRight.OrganizationEventNotificationReviewer],
                    }),
                ],
            ]),
        ],
    ]),
});

describe('Endpoint.GetEventNotificationsEndpoint', () => {
    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    describe('Organization context', () => {
        test('A user without permissions cannot count the event notifications of an organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            await new EventNotificationFactory({ organization }).create();

            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl + '/count',
                host: organization.getApiHost(),
                query: new CountFilteredRequest({}),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            await expect(testServer.test(countEndpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('A user without permissions cannot use the count filters to probe which events have a notification', async () => {
            const organization = await new OrganizationFactory({}).create();
            const event = await new EventFactory({ organization }).create();
            await new EventNotificationFactory({ organization, events: [event] }).create();

            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl + '/count',
                host: organization.getApiHost(),
                query: new CountFilteredRequest({
                    filter: {
                        events: {
                            $elemMatch: {
                                id: event.id,
                            },
                        },
                    },
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            await expect(testServer.test(countEndpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('A user without permissions cannot list the event notifications of an organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            await new EventNotificationFactory({ organization }).create();

            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({ limit: 100 }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('A reviewer can count and list the event notifications of the organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const notification = await new EventNotificationFactory({ organization }).create();

            const user = await new UserFactory({ globalPermissions: reviewerPermissions }).create();
            const token = await SessionService.createSession(user);

            const countRequest = Request.get({
                path: baseUrl + '/count',
                host: organization.getApiHost(),
                query: new CountFilteredRequest({}),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const countResponse = await testServer.test(countEndpoint, countRequest);
            expect(countResponse.status).toBe(200);
            expect(countResponse.body.count).toBe(1);

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({ limit: 100 }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toEqual([
                expect.objectContaining({ id: notification.id }),
            ]);
        });
    });

    test('Pages through all event notifications sorted on organization number when long uris start with the same characters', async () => {
        const uris = [
            '7',
            'speelclub-aalst',
            'speelclub-berchem',
            'speelclub-deinze',
            'speelclub-eeklo',
        ];
        const ids: string[] = [];
        for (const uri of uris) {
            const organization = await new OrganizationFactory({ uri }).create();
            ids.push((await new EventNotificationFactory({ organization }).create()).id);
        }
        const user = await new UserFactory({ globalPermissions: reviewerPermissions }).create();
        const token = await SessionService.createSession(user);

        const found: string[] = [];
        let query: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
            filter: { id: { $in: ids } },
            sort: [{ key: 'organization.uriPadded', order: SortItemDirection.ASC }],
            limit: 2,
        });
        for (let page = 0; query && page < 10; page++) {
            const request = Request.get({
                path: baseUrl,
                host: '',
                query,
                headers: { authorization: 'Bearer ' + token.accessToken },
            });
            const { body } = await testServer.test(endpoint, request);
            found.push(...body.results.map((n) => n.id));
            query = body.next;
        }
        expect(found).toEqual(ids);
    });

    test('Searches the name of the event in every language', async () => {
        const organization = await new OrganizationFactory({}).create();
        const suffix = Math.random().toString(36).slice(2);
        const event = await new EventFactory({
            organization,
            name: new TranslatedString({
                [Language.Dutch]: `Zomerkamp${suffix}`,
                [Language.English]: `Summercamp${suffix}`,
            }),
        }).create();
        const notification = await new EventNotificationFactory({
            organization,
            events: [event],
        }).create();
        const user = await new UserFactory({ globalPermissions: reviewerPermissions }).create();
        const token = await SessionService.createSession(user);

        // One of both is never the language of the request
        for (const search of [`Zomerkamp${suffix}`, `Summercamp${suffix}`]) {
            const request = Request.get({
                path: baseUrl,
                host: '',
                query: new LimitedFilteredRequest({ search, limit: 10 }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });
            const { body } = await testServer.test(endpoint, request);
            expect(body.results.map((n) => n.id)).toEqual([notification.id]);
        }
    });
});
