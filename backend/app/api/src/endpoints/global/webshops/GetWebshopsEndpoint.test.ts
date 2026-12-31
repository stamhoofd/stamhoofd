import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import { Database } from '@stamhoofd/node-database';
import type { User, Webshop } from '@stamhoofd/models';
import {
    MemberFactory,
    OrderFactory,
    OrganizationFactory,
    OrganizationTagFactory,
    RegistrationFactory,
    Token,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    CountFilteredRequest,
    LimitedFilteredRequest,
    OrderStatus,
    Permissions,
    ResourcePermissions,
    SeatingPlan,
    SortItemDirection,
    TranslatedString,
    Webshop as WebshopStruct,
    WebshopMetaData,
    WebshopStatus,
    WebshopTicketType,
    WebshopType,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { GetWebshopsCountEndpoint } from './GetWebshopsCountEndpoint.js';
import { GetWebshopsEndpoint } from './GetWebshopsEndpoint.js';
import { SessionService } from '../../../services/SessionService.js';

const baseUrl = '/webshops';
const endpoint = new GetWebshopsEndpoint();
const countEndpoint = new GetWebshopsCountEndpoint();
type EndpointType = typeof endpoint;
type Body = EndpointType extends Endpoint<any, any, infer B, any> ? B : never;

describe('Endpoint.GetWebshopsEndpoint', () => {
    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    describe('Organization context', () => {
        test('An org admin with full access can fetch all webshops in their organization', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
            }).create();

            const token = await SessionService.createSession(user);

            const webshop1 = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Webshop A',
            }).create();
            const webshop2 = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Webshop B',
            }).create();

            // Create a webshop in a different organization - should not appear
            const otherOrg = await new OrganizationFactory({}).create();
            await new WebshopFactory({
                organizationId: otherOrg.id,
                name: 'Other Webshop',
            }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({ limit: 100 }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(2);
            expect(response.body.results).toIncludeSameMembers([
                expect.objectContaining({ id: webshop1.id }),
                expect.objectContaining({ id: webshop2.id }),
            ]);
        });

        test('Order counts are not returned in organization context', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
            }).create();

            const token = await SessionService.createSession(user);

            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
            await new OrderFactory({ webshop }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({ limit: 100 }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toEqual([
                expect.objectContaining({ id: webshop.id, orderCount: null }),
            ]);
        });

        test('An org admin with access to a specific webshop only sees that webshop', async () => {
            const organization = await new OrganizationFactory({}).create();

            const webshop1 = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Accessible Webshop',
            }).create();
            const webshop2 = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Inaccessible Webshop',
            }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop1.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({ limit: 100 }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(1);
            expect(response.body.results[0].id).toBe(webshop1.id);
        });

        test('A user with empty permissions in the organization cannot count its webshops', async () => {
            const organization = await new OrganizationFactory({}).create();
            await new WebshopFactory({ organizationId: organization.id }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                }),
            }).create();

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

        test('Unauthenticated request is rejected', async () => {
            const organization = await new OrganizationFactory({}).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({ limit: 10 }),
            });

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('not_authenticated'),
            );
        });
    });

    describe('Platform context', () => {
        test('A platform admin with full access can fetch all webshops across organizations', async () => {
            const org1 = await new OrganizationFactory({}).create();
            const org2 = await new OrganizationFactory({}).create();

            const webshop1 = await new WebshopFactory({ organizationId: org1.id }).create();
            const webshop2 = await new WebshopFactory({ organizationId: org2.id }).create();

            const platformAdmin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(platformAdmin);

            const request = Request.get({
                path: baseUrl,
                host: 'platform.stamhoofd.app',
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [webshop1.id, webshop2.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(2);
            expect(response.body.results).toIncludeSameMembers([
                expect.objectContaining({ id: webshop1.id }),
                expect.objectContaining({ id: webshop2.id }),
            ]);
        });

        test('Returns the number of orders per webshop, excluding deleted and unfinished orders', async () => {
            const org1 = await new OrganizationFactory({}).create();
            const org2 = await new OrganizationFactory({}).create();

            const webshop1 = await new WebshopFactory({ organizationId: org1.id }).create();
            const webshop2 = await new WebshopFactory({ organizationId: org2.id }).create();
            const webshop3 = await new WebshopFactory({ organizationId: org2.id }).create();

            await new OrderFactory({ webshop: webshop1 }).create();
            await new OrderFactory({ webshop: webshop1, status: OrderStatus.Completed }).create();
            await new OrderFactory({ webshop: webshop1, status: OrderStatus.Canceled }).create();
            await new OrderFactory({ webshop: webshop1, status: OrderStatus.Deleted }).create();

            const unfinishedOrder = await new OrderFactory({ webshop: webshop1 }).create();
            unfinishedOrder.number = null;
            await unfinishedOrder.save();

            await new OrderFactory({ webshop: webshop2 }).create();

            const platformAdmin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(platformAdmin);

            const request = Request.get({
                path: baseUrl,
                host: 'platform.stamhoofd.app',
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [webshop1.id, webshop2.id, webshop3.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toIncludeSameMembers([
                expect.objectContaining({ id: webshop1.id, orderCount: 3 }),
                expect.objectContaining({ id: webshop2.id, orderCount: 1 }),
                expect.objectContaining({ id: webshop3.id, orderCount: 0 }),
            ]);
        });

        test('A platform user with no platform access is rejected', async () => {
            const platformUser = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.None }),
            }).create();

            const token = await SessionService.createSession(platformUser);

            const request = Request.get({
                path: baseUrl,
                host: 'platform.stamhoofd.app',
                query: new LimitedFilteredRequest({ limit: 10 }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('A platform admin with tag-based access only sees webshops of organizations with that tag', async () => {
            const tag = await new OrganizationTagFactory({}).create();

            // Organization WITH the tag
            const orgWithTag = await new OrganizationFactory({ tags: [tag.id] }).create();
            // Organization WITHOUT the tag
            const orgWithoutTag = await new OrganizationFactory({}).create();

            const webshopInTaggedOrg = await new WebshopFactory({
                organizationId: orgWithTag.id,
            }).create();
            const webshopInUntaggedOrg = await new WebshopFactory({
                organizationId: orgWithoutTag.id,
            }).create();

            // Platform user with read access to organizations with the specific tag
            const platformUser = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    tag.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const token = await SessionService.createSession(platformUser);

            const request = Request.get({
                path: baseUrl,
                host: 'platform.stamhoofd.app',
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [webshopInTaggedOrg.id, webshopInUntaggedOrg.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);

            // Only the webshop from the tagged organization should be visible
            expect(response.body.results).toHaveLength(1);
            expect(response.body.results[0].id).toBe(webshopInTaggedOrg.id);
        });

        test('A platform admin with tag-based access to multiple tags sees webshops from all matching organizations', async () => {
            const tag1 = await new OrganizationTagFactory({}).create();
            const tag2 = await new OrganizationTagFactory({}).create();

            const orgTag1 = await new OrganizationFactory({ tags: [tag1.id] }).create();
            const orgTag2 = await new OrganizationFactory({ tags: [tag2.id] }).create();
            const orgNoTag = await new OrganizationFactory({}).create();

            const webshop1 = await new WebshopFactory({ organizationId: orgTag1.id }).create();
            const webshop2 = await new WebshopFactory({ organizationId: orgTag2.id }).create();
            const webshopNoTag = await new WebshopFactory({ organizationId: orgNoTag.id }).create();

            const platformUser = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    tag1.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                                [
                                    tag2.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const token = await SessionService.createSession(platformUser);

            const request = Request.get({
                path: baseUrl,
                host: 'platform.stamhoofd.app',
                query: new LimitedFilteredRequest({
                    filter: {
                        id: { $in: [webshop1.id, webshop2.id, webshopNoTag.id] },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(2);
            expect(response.body.results).toIncludeSameMembers([
                expect.objectContaining({ id: webshop1.id }),
                expect.objectContaining({ id: webshop2.id }),
            ]);
        });
    });

    describe('Filtering', () => {
        test('Can filter webshops by id', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            const webshop1 = await new WebshopFactory({ organizationId: organization.id }).create();
            const webshop2 = await new WebshopFactory({ organizationId: organization.id }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: { id: { $eq: webshop1.id } },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(1);
            expect(response.body.results[0].id).toBe(webshop1.id);
        });

        test('Can search webshops by name', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            const webshop1 = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Summer Sale',
            }).create();
            const webshop2 = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Winter Collection',
            }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    search: 'Summer',
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(1);
            expect(response.body.results[0].id).toBe(webshop1.id);
        });

        test('Can search with status filter when collation_connection differs', async () => {
            await Database.statement("SET collation_connection = 'utf8mb4_general_ci'");

            try {
                const organization = await new OrganizationFactory({}).create();

                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();

                const token = await SessionService.createSession(user);

                const closedWebshop = await new WebshopFactory({
                    organizationId: organization.id,
                    name: 'Testwebshop 5',
                    meta: WebshopMetaData.patch({ status: WebshopStatus.Closed }),
                }).create();

                await new WebshopFactory({
                    organizationId: organization.id,
                    name: 'Andere webshop',
                    meta: WebshopMetaData.patch({ status: WebshopStatus.Closed }),
                }).create();

                const request = Request.get({
                    path: baseUrl,
                    host: organization.getApiHost(),
                    query: new LimitedFilteredRequest({
                        search: 'Testwebshop 5',
                        filter: {
                            status: {
                                $eq: WebshopStatus.Closed,
                            },
                        },
                        limit: 100,
                    }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                });

                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);
                expect(response.body.results).toHaveLength(1);
                expect(response.body.results[0].id).toBe(closedWebshop.id);
            } finally {
                await Database.statement('SET collation_connection = DEFAULT');
            }
        });
    });

    describe('Sorting and pagination stability', () => {
        test('Sorting by id is stable across pages', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            // Create 5 webshops
            const webshops = await Promise.all(
                Array.from({ length: 5 }, (_, i) =>
                    new WebshopFactory({
                        organizationId: organization.id,
                        name: `Webshop ${i}`,
                    }).create(),
                ),
            );

            // Fetch page 1 (limit 2)
            const page1Request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    sort: [{ key: 'id', order: SortItemDirection.ASC }],
                    limit: 2,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const page1 = await testServer.test(endpoint, page1Request);
            expect(page1.body.results).toHaveLength(2);
            expect(page1.body.next).toBeDefined();

            // Fetch page 2 using the next cursor
            const page2Request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: page1.body.next!,
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const page2 = await testServer.test(endpoint, page2Request);
            expect(page2.body.results).toHaveLength(2);
            expect(page2.body.next).toBeDefined();

            // Fetch page 3
            const page3Request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: page2.body.next!,
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const page3 = await testServer.test(endpoint, page3Request);
            expect(page3.body.results).toHaveLength(1);
            expect(page3.body.next).toBeUndefined();

            // All pages combined should equal all webshops (no duplicates, no missing)
            const allIds = [
                ...page1.body.results.map((w) => w.id),
                ...page2.body.results.map((w) => w.id),
                ...page3.body.results.map((w) => w.id),
            ];
            expect(allIds).toHaveLength(5);
            expect(allIds).toIncludeSameMembers(webshops.map((w) => w.id));

            // Check ordering is stable: each page's ids should be in ascending order
            const allSorted = [...allIds].sort();
            expect(allIds).toEqual(allSorted);
        });

        test('Filters and sorts on the name in the language of the request', async () => {
            TestUtils.setEnvironment('locales', {
                [Country.Belgium]: [Language.Dutch, Language.English],
            });

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const party = await new WebshopFactory({ organizationId: organization.id }).create();
            party.meta.name = TranslatedString.create({ nl: 'Zomerfeest', en: 'Annual party' });
            await party.save();
            const dinner = await new WebshopFactory({ organizationId: organization.id }).create();
            dinner.meta.name = TranslatedString.create({ nl: 'Avondmaal', en: 'Winter dinner' });
            await dinner.save();

            const getIds = async (language: Language, query: LimitedFilteredRequest) => {
                const ids: string[] = [];
                let next: LimitedFilteredRequest | undefined = query;
                while (next) {
                    const request = Request.get({
                        path: baseUrl,
                        host: organization.getApiHost(),
                        query: next,
                        headers: {
                            authorization: 'Bearer ' + token.accessToken,
                            'accept-language': language,
                        },
                    });
                    const response = await testServer.test(endpoint, request);
                    ids.push(...response.body.results.map((w: { id: string }) => w.id));
                    next = response.body.next;
                }
                return ids;
            };
            const sorted = new LimitedFilteredRequest({
                sort: [
                    { key: 'name', order: SortItemDirection.ASC },
                    { key: 'id', order: SortItemDirection.ASC },
                ],
                limit: 1,
            });
            const search = new LimitedFilteredRequest({
                filter: { name: { $contains: 'zomer' } },
                limit: 10,
            });

            expect(await getIds(Language.Dutch, sorted)).toEqual([dinner.id, party.id]);
            expect(await getIds(Language.English, sorted)).toEqual([party.id, dinner.id]);
            expect(await getIds(Language.Dutch, search)).toEqual([party.id]);
        });

        test('Sorting by name is stable across pages', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            // Create webshops with deterministic names for ordering
            const names = [
                'Apple Shop',
                'Banana Market',
                'Cherry Stand',
                'Date Store',
                'Elderberry Emporium',
            ];
            const webshops = await Promise.all(
                names.map((name) =>
                    new WebshopFactory({ organizationId: organization.id, name }).create(),
                ),
            );

            // Fetch all in pages of 2 sorted by name ASC
            const allResults: string[] = [];
            let currentQuery: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
                sort: [
                    { key: 'name', order: SortItemDirection.ASC },
                    { key: 'id', order: SortItemDirection.ASC },
                ],
                limit: 2,
            });

            while (currentQuery) {
                const request = Request.get({
                    path: baseUrl,
                    host: organization.getApiHost(),
                    query: currentQuery,
                    headers: { authorization: 'Bearer ' + token.accessToken },
                });

                const response = await testServer.test(endpoint, request);
                allResults.push(...response.body.results.map((w: { id: string }) => w.id));
                currentQuery = response.body.next;
            }

            expect(allResults).toHaveLength(5);
            expect(allResults).toIncludeSameMembers(webshops.map((w) => w.id));

            // Verify sorted order matches expected alphabetical order
            const expectedOrder = webshops
                .sort((a, b) => a.meta.name.toString().localeCompare(b.meta.name.toString()))
                .map((w) => w.id);
            expect(allResults).toEqual(expectedOrder);
        });
    });

    describe('Count endpoint', () => {
        test('Returns correct count for organization context', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            await new WebshopFactory({ organizationId: organization.id }).create();
            await new WebshopFactory({ organizationId: organization.id }).create();
            await new WebshopFactory({ organizationId: organization.id }).create();

            const request = Request.get({
                path: baseUrl + '/count',
                host: organization.getApiHost(),
                query: new CountFilteredRequest({}),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(countEndpoint, request);
            expect(response.status).toBe(200);
            // Count includes all webshops in the org (the query doesn't filter by permission)
            expect(response.body.count).toBeGreaterThanOrEqual(3);
        });

        test('Count matches number of results from list endpoint', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            const webshop1 = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Alpha',
            }).create();
            const webshop2 = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Beta',
            }).create();

            const nameFilter = { name: { $contains: 'Alpha' } };

            // List request
            const listRequest = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({ filter: nameFilter, limit: 100 }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            // Count request
            const countRequest = Request.get({
                path: baseUrl + '/count',
                host: organization.getApiHost(),
                query: new CountFilteredRequest({ filter: nameFilter }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const [listResponse, countResponse] = await Promise.all([
                testServer.test(endpoint, listRequest),
                testServer.test(countEndpoint, countRequest),
            ]);

            expect(listResponse.body.results).toHaveLength(1);
            expect(countResponse.body.count).toBe(1);
        });
    });

    describe('Pagination with post-query permission filtering', () => {
        test('Paginating through 100 webshops where only 1 is accessible eventually returns the accessible webshop without looping infinitely', async () => {
            const organization = await new OrganizationFactory({}).create();

            // Create 99 inaccessible webshops and 1 accessible one. Their UUIDs are random,
            // so the accessible webshop can end up anywhere in the sort order (sort key: id).
            // The test verifies that pagination still finds it regardless of position.
            const inaccessibleWebshops = await Promise.all(
                Array.from({ length: 99 }, () =>
                    new WebshopFactory({ organizationId: organization.id }).create(),
                ),
            );

            const accessibleWebshop = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Accessible Webshop',
            }).create();

            // User only has explicit access to the one accessible webshop.
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    accessibleWebshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const token = await SessionService.createSession(user);

            // Use a small page size (10) so we exercise multiple pages.
            const pageSize = 10;
            let currentRequest: LimitedFilteredRequest | null = new LimitedFilteredRequest({
                limit: pageSize,
                sort: [],
            });

            const allResults: string[] = [];
            let pageCount = 0;
            const maxPages = 20; // safety cap — 100 webshops / 10 per page = at most 10 pages

            while (currentRequest !== null) {
                expect(pageCount).toBeLessThan(maxPages); // guard against infinite loop

                const request = Request.get({
                    path: baseUrl,
                    host: organization.getApiHost(),
                    query: currentRequest,
                    headers: { authorization: 'Bearer ' + token.accessToken },
                });

                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);

                for (const result of response.body.results) {
                    allResults.push(result.id);
                }

                currentRequest = response.body.next ?? null;
                pageCount++;
            }

            // The accessible webshop must appear exactly once.
            expect(allResults).toContain(accessibleWebshop.id);
            expect(allResults.filter((id) => id === accessibleWebshop.id)).toHaveLength(1);

            // None of the inaccessible webshops should appear.
            const inaccessibleIds = new Set(inaccessibleWebshops.map((w) => w.id));
            for (const id of allResults) {
                expect(inaccessibleIds.has(id)).toBe(false);
            }
        });
    });

    describe('Status filtering', () => {
        test('Can filter webshops by closed status', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            await new WebshopFactory({
                organizationId: organization.id,
                name: 'Open Webshop',
            }).create();
            const closedWebshop = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Closed Webshop',
                meta: WebshopMetaData.patch({ status: WebshopStatus.Closed }),
            }).create();
            await new WebshopFactory({
                organizationId: organization.id,
                name: 'Archived Webshop',
                meta: WebshopMetaData.patch({ status: WebshopStatus.Archived }),
            }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: { status: { $eq: WebshopStatus.Closed } },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(1);
            expect(response.body.results[0].id).toBe(closedWebshop.id);
        });

        test('Can filter webshops by open status', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const openWebshop = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Open Webshop',
            }).create();
            await new WebshopFactory({
                organizationId: organization.id,
                name: 'Closed Webshop',
                meta: WebshopMetaData.patch({ status: WebshopStatus.Closed }),
            }).create();
            await new WebshopFactory({
                organizationId: organization.id,
                name: 'Archived Webshop',
                meta: WebshopMetaData.patch({ status: WebshopStatus.Archived }),
            }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: { status: { $eq: WebshopStatus.Open } },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(1);
            expect(response.body.results[0].id).toBe(openWebshop.id);
        });

        test('Can filter webshops by archived status', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            await new WebshopFactory({
                organizationId: organization.id,
                name: 'Open Webshop',
            }).create();
            await new WebshopFactory({
                organizationId: organization.id,
                name: 'Closed Webshop',
                meta: WebshopMetaData.patch({ status: WebshopStatus.Closed }),
            }).create();
            const archivedWebshop = await new WebshopFactory({
                organizationId: organization.id,
                name: 'Archived Webshop',
                meta: WebshopMetaData.patch({ status: WebshopStatus.Archived }),
            }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: { status: { $eq: WebshopStatus.Archived } },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(1);
            expect(response.body.results[0].id).toBe(archivedWebshop.id);
        });
    });

    describe('Filtering on dates, type and number of orders', () => {
        const setup = async () => {
            const organization = await new OrganizationFactory({}).create();
            const platformAdmin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(platformAdmin);

            const createWebshop = async (meta: Partial<WebshopMetaData> = {}) =>
                await new WebshopFactory({
                    organizationId: organization.id,
                    meta: WebshopMetaData.create(meta),
                }).create();

            const fetchIds = async (filter: StamhoofdFilter) => {
                const response = await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        host: 'platform.stamhoofd.app',
                        query: new LimitedFilteredRequest({
                            filter: { $and: [{ organizationId: organization.id }, filter] },
                            limit: 100,
                        }),
                        headers: { authorization: 'Bearer ' + token.accessToken },
                    }),
                );
                return response.body.results.map((r) => r.id);
            };

            return { organization, createWebshop, fetchIds };
        };

        const march = new Date('2026-03-15T12:00:00Z');
        const april = new Date('2026-04-15T12:00:00Z');
        const may = new Date('2026-05-15T12:00:00Z');

        test('Can filter webshops by opening date', async () => {
            const { createWebshop, fetchIds } = await setup();
            const opensInMarch = await createWebshop({ openAt: march });
            const opensInMay = await createWebshop({ openAt: may });
            const withoutOpeningDate = await createWebshop();

            expect(await fetchIds({ openAt: { $gt: april } })).toEqual([opensInMay.id]);
            // A webshop without an opening date is open from the start
            expect(await fetchIds({ openAt: { $lt: april } })).toIncludeSameMembers([
                opensInMarch.id,
                withoutOpeningDate.id,
            ]);
            expect(await fetchIds({ openAt: { $eq: null } })).toEqual([withoutOpeningDate.id]);
            expect(await fetchIds({ $not: { openAt: { $eq: null } } })).toIncludeSameMembers([
                opensInMarch.id,
                opensInMay.id,
            ]);
        });

        test('Can filter webshops by closing date', async () => {
            const { createWebshop, fetchIds } = await setup();
            const closesInMarch = await createWebshop({ availableUntil: march });
            const closesInMay = await createWebshop({ availableUntil: may });
            const withoutClosingDate = await createWebshop();

            // A webshop without a closing date never closes, so it is still open after any date
            expect(await fetchIds({ availableUntil: { $gt: april } })).toIncludeSameMembers([
                closesInMay.id,
                withoutClosingDate.id,
            ]);
            expect(await fetchIds({ availableUntil: { $lt: april } })).toEqual([closesInMarch.id]);
            expect(
                await fetchIds({ $not: { availableUntil: { $lt: april } } }),
            ).toIncludeSameMembers([closesInMay.id, withoutClosingDate.id]);

            // The filters that the date filter builds for 'is' and 'is not'
            const startOfDay = new Date('2026-03-15T00:00:00Z');
            const endOfDay = new Date('2026-03-15T23:59:59Z');
            expect(
                await fetchIds({
                    $and: [
                        { availableUntil: { $gte: startOfDay } },
                        { availableUntil: { $lte: endOfDay } },
                    ],
                }),
            ).toEqual([closesInMarch.id]);
            expect(
                await fetchIds({
                    $or: [
                        { availableUntil: { $lt: startOfDay } },
                        { availableUntil: { $gt: endOfDay } },
                    ],
                }),
            ).toIncludeSameMembers([closesInMay.id, withoutClosingDate.id]);

            expect(await fetchIds({ availableUntil: { $eq: null } })).toEqual([
                withoutClosingDate.id,
            ]);
            expect(
                await fetchIds({ $not: { availableUntil: { $eq: null } } }),
            ).toIncludeSameMembers([closesInMarch.id, closesInMay.id]);
        });

        test('Can filter webshops that are open right now', async () => {
            const { createWebshop, fetchIds } = await setup();
            const past = new Date(Date.now() - 60_000);
            const future = new Date(Date.now() + 60_000);

            const open = [
                await createWebshop(),
                await createWebshop({ openAt: past }),
                await createWebshop({ availableUntil: future }),
                await createWebshop({ openAt: past, availableUntil: future }),
            ];
            const closed = [
                await createWebshop({ openAt: future }),
                await createWebshop({ availableUntil: past }),
                await createWebshop({ openAt: future, availableUntil: future }),
                await createWebshop({
                    status: WebshopStatus.Closed,
                    openAt: past,
                    availableUntil: future,
                }),
                await createWebshop({ status: WebshopStatus.Archived }),
            ];

            // Webshops saved before the status existed don't have one in the database
            const withoutStatus = await createWebshop();
            await Database.update(
                "UPDATE webshops SET meta = JSON_REMOVE(meta, '$.value.status') WHERE id = ?",
                [withoutStatus.id],
            );
            open.push(withoutStatus);

            // The same as what customers see
            const isClosed = ({ meta }: Webshop) => WebshopStruct.create({ meta }).isClosed();
            expect(open.map(isClosed)).toEqual(open.map(() => false));
            expect(closed.map(isClosed)).toEqual(closed.map(() => true));

            // The default filter of the webshops in the administration portal
            const openFilter: StamhoofdFilter = {
                status: WebshopStatus.Open,
                openAt: { $lte: { $: '$now' } },
                availableUntil: { $gte: { $: '$now' } },
            };
            expect(await fetchIds(openFilter)).toIncludeSameMembers(open.map((w) => w.id));
            expect(await fetchIds({ $not: openFilter })).toIncludeSameMembers(
                closed.map((w) => w.id),
            );
        });

        test('Can filter webshops by creation date, also together with a filter on the organization', async () => {
            const { organization, createWebshop, fetchIds } = await setup();
            const createdInMarch = await createWebshop();
            createdInMarch.createdAt = march;
            await createdInMarch.save();
            const createdInMay = await createWebshop();
            createdInMay.createdAt = may;
            await createdInMay.save();

            expect(
                await fetchIds({
                    $and: [
                        { createdAt: { $lt: april } },
                        { organization: { $elemMatch: { id: organization.id } } },
                    ],
                }),
            ).toEqual([createdInMarch.id]);
        });

        test('Can filter webshops by type, also when the type is not stored yet', async () => {
            const { createWebshop, fetchIds } = await setup();
            const donations = await createWebshop({ type: WebshopType.Donations });
            const performance = await createWebshop({ type: WebshopType.Performance });

            // Webshops saved before the type existed
            const oldMeta = { ticketType: WebshopTicketType.Tickets };
            const oldPerformance = await createWebshop({
                ...oldMeta,
                seatingPlans: [SeatingPlan.create({ name: 'Zaal' })],
            });
            const oldEvent = await createWebshop(oldMeta);
            const oldWebshop = await createWebshop();
            for (const webshop of [oldPerformance, oldEvent, oldWebshop]) {
                await Database.update(
                    "UPDATE webshops SET meta = JSON_REMOVE(meta, '$.value.type') WHERE id = ?",
                    [webshop.id],
                );
            }

            expect(
                await fetchIds({ type: { $in: [WebshopType.Performance] } }),
            ).toIncludeSameMembers([performance.id, oldPerformance.id]);
            expect(await fetchIds({ type: { $in: [WebshopType.Event] } })).toEqual([oldEvent.id]);
            expect(
                await fetchIds({ type: { $in: [WebshopType.Webshop, WebshopType.Donations] } }),
            ).toIncludeSameMembers([oldWebshop.id, donations.id]);
        });

        test('Can filter webshops with and without a seating plan', async () => {
            const { createWebshop, fetchIds } = await setup();
            const withSeatingPlan = await createWebshop({
                seatingPlans: [SeatingPlan.create({ name: 'Zaal' })],
            });
            const withoutSeatingPlan = await createWebshop();

            expect(await fetchIds({ hasSeatingPlan: { $in: [1] } })).toEqual([withSeatingPlan.id]);
            expect(await fetchIds({ hasSeatingPlan: { $in: [0] } })).toEqual([
                withoutSeatingPlan.id,
            ]);
        });

        test('Can filter webshops by the same number of orders as the returned order count', async () => {
            const { createWebshop, fetchIds } = await setup();
            const withoutOrders = await createWebshop();
            const withOrders = await createWebshop();

            await new OrderFactory({ webshop: withOrders }).create();
            await new OrderFactory({ webshop: withOrders, status: OrderStatus.Canceled }).create();
            await new OrderFactory({ webshop: withOrders, status: OrderStatus.Deleted }).create();
            const unfinishedOrder = await new OrderFactory({ webshop: withoutOrders }).create();
            unfinishedOrder.number = null;
            await unfinishedOrder.save();

            expect(await fetchIds({ orderCount: { $eq: 0 } })).toEqual([withoutOrders.id]);
            expect(await fetchIds({ orderCount: { $eq: 2 } })).toEqual([withOrders.id]);
            expect(await fetchIds({ orderCount: { $gt: 2 } })).toEqual([]);
            expect(await fetchIds({ orderCount: { $lte: 2 } })).toIncludeSameMembers([
                withoutOrders.id,
                withOrders.id,
            ]);
        });

        test('An admin limited to a tag cannot derive the number of orders of other webshops', async () => {
            const tag = await new OrganizationTagFactory({}).create();
            // With a single tag in the platform, access to that tag equals access to all organizations
            await new OrganizationTagFactory({}).create();
            const orgWithTag = await new OrganizationFactory({ tags: [tag.id] }).create();
            const orgWithoutTag = await new OrganizationFactory({}).create();
            const accessible = await new WebshopFactory({ organizationId: orgWithTag.id }).create();
            const inaccessible = await new WebshopFactory({
                organizationId: orgWithoutTag.id,
            }).create();
            await new OrderFactory({ webshop: accessible }).create();
            await new OrderFactory({ webshop: inaccessible }).create();

            const tagAdmin = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    tag.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            const token = await SessionService.createSession(tagAdmin);
            const filter: StamhoofdFilter = {
                $and: [
                    { id: { $in: [accessible.id, inaccessible.id] } },
                    { orderCount: { $gt: 0 } },
                ],
            };
            const headers = { authorization: 'Bearer ' + token.accessToken };

            const list = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host: 'platform.stamhoofd.app',
                    query: new LimitedFilteredRequest({ filter, limit: 100 }),
                    headers,
                }),
            );
            expect(list.body.results.map((r) => r.id)).toEqual([accessible.id]);

            const count = await testServer.test(
                countEndpoint,
                Request.get({
                    path: baseUrl + '/count',
                    host: 'platform.stamhoofd.app',
                    query: new CountFilteredRequest({ filter }),
                    headers,
                }),
            );
            expect(count.body.count).toBe(1);
        });

        test('An organization admin cannot derive the number of orders of a webshop', async () => {
            const { organization, createWebshop } = await setup();
            const webshop = await createWebshop();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            const token = await SessionService.createSession(user);

            await expect(
                testServer.test(
                    countEndpoint,
                    Request.get({
                        path: baseUrl + '/count',
                        host: organization.getApiHost(),
                        query: new CountFilteredRequest({ filter: { orderCount: { $gt: 0 } } }),
                        headers: { authorization: 'Bearer ' + token.accessToken },
                    }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
        });
    });

    describe('Organization name filtering', () => {
        test('Can filter webshops by organization name in platform context', async () => {
            const orgA = await new OrganizationFactory({ name: 'Groep Blauw' }).create();
            const orgB = await new OrganizationFactory({ name: 'Groep Rood' }).create();

            const webshopA = await new WebshopFactory({
                organizationId: orgA.id,
                name: 'Webshop A',
            }).create();
            await new WebshopFactory({ organizationId: orgB.id, name: 'Webshop B' }).create();

            const platformUser = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(platformUser);

            const request = Request.get({
                path: baseUrl,
                host: 'platform.stamhoofd.app',
                query: new LimitedFilteredRequest({
                    filter: {
                        organization: {
                            name: { $contains: 'Blauw' },
                        },
                    },
                    limit: 100,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results).toHaveLength(1);
            expect(response.body.results[0].id).toBe(webshopA.id);
        });
    });

    describe('Filtering on organization data in platform context', () => {
        test('A tag admin can filter on organization fields and only gets webshops of organizations with an accessible tag', async () => {
            const tag = await new OrganizationTagFactory({}).create();
            // With a single tag in the platform, access to that tag equals access to all organizations
            await new OrganizationTagFactory({}).create();

            const name = 'Groep ' + tag.id;
            const orgWithTag = await new OrganizationFactory({
                name: name + ' A',
                tags: [tag.id],
            }).create();
            const orgWithoutTag = await new OrganizationFactory({ name: name + ' B' }).create();
            const webshopInTaggedOrg = await new WebshopFactory({
                organizationId: orgWithTag.id,
            }).create();
            const webshopInUntaggedOrg = await new WebshopFactory({
                organizationId: orgWithoutTag.id,
            }).create();

            const fetchWebshopIds = async (user: User, filter: StamhoofdFilter) => {
                const token = await SessionService.createSession(user);
                const response = await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        host: 'platform.stamhoofd.app',
                        query: new LimitedFilteredRequest({ filter, limit: 100 }),
                        headers: { authorization: 'Bearer ' + token.accessToken },
                    }),
                );
                return response.body.results.map((r) => r.id);
            };

            const nameFilter = { organization: { name: { $contains: name } } };

            const fullAdmin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            expect(await fetchWebshopIds(fullAdmin, nameFilter)).toIncludeSameMembers([
                webshopInTaggedOrg.id,
                webshopInUntaggedOrg.id,
            ]);

            const tagAdmin = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    tag.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            expect(await fetchWebshopIds(tagAdmin, nameFilter)).toEqual([webshopInTaggedOrg.id]);

            // Tag admins may use the relation filters; the result is still limited to organizations with an accessible tag
            const member = await new MemberFactory({ firstName: 'Member ' + tag.id }).create();
            await new RegistrationFactory({ member, organization: orgWithoutTag }).create();
            const memberFilter = {
                organization: { members: { $elemMatch: { firstName: member.firstName } } },
            };

            expect(await fetchWebshopIds(fullAdmin, memberFilter)).toEqual([
                webshopInUntaggedOrg.id,
            ]);
            expect(await fetchWebshopIds(tagAdmin, memberFilter)).toEqual([]);
        });
    });

    describe('Filtering on organization data in organization context', () => {
        test('An admin with only webshop access cannot filter on members or admins of the organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            const token = await SessionService.createSession(user);

            for (const key of ['members', 'admins']) {
                const request = Request.get({
                    path: baseUrl + '/count',
                    host: organization.getApiHost(),
                    query: new CountFilteredRequest({
                        filter: {
                            organization: { [key]: { $elemMatch: { email: { $contains: '@' } } } },
                        },
                    }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                });
                await expect(testServer.test(countEndpoint, request)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
            }
        });
    });
});
