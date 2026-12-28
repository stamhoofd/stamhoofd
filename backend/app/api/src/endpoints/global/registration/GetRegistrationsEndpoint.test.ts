import { Request } from '@stamhoofd/node-endpoints';
import type { Group, Registration, RegistrationPeriod, Token } from '@stamhoofd/models';
import {
    CachedBalance,
    EventFactory,
    GroupFactory,
    Member,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    Organization,
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    Platform,
    PlatformResponsibilityFactory,
    RegistrationFactory,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import type { MemberResponsibility, SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    CountFilteredRequest,
    EventMeta,
    GroupCategory,
    GroupCategorySettings,
    GroupPrice,
    GroupStatus,
    GroupType,
    JudicialRecordStatus,
    LimitedFilteredRequest,
    MemberDetails,
    NamedObject,
    OrganizationTag,
    PermissionRoleDetailed,
    Permissions,
    PermissionsResourceKey,
    ReceivableBalanceType,
    RecordCategory,
    RecordCheckboxAnswer,
    RecordSettings,
    RecordType,
    ResourcePermissions,
    SortItemDirection,
    TranslatedString,
} from '@stamhoofd/structures';
import { GroupPriceOrder } from '@stamhoofd/structures/GroupPriceOrder.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { GetRegistrationsCountEndpoint } from './GetRegistrationsCountEndpoint.js';
import { GetRegistrationsEndpoint } from './GetRegistrationsEndpoint.js';
import { SessionService } from '../../../services/SessionService.js';
import { Formatter } from '@stamhoofd/utility';

const baseUrl = '/registrations';
const endpoint = new GetRegistrationsEndpoint();

describe('Endpoint.GetRegistrationsEndpoint', () => {
    let period: RegistrationPeriod;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    beforeAll(async () => {
        period = await new RegistrationPeriodFactory({
            startDate: new Date(2023, 0, 1),
            endDate: new Date(2023, 11, 31),
        }).create();
    });

    describe('Permission checking', () => {
        test('Allowed: Can fetch registrations for a given group', async () => {
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const group = await new GroupFactory({ organization, period }).create();

            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            await user.save();

            const registration1 = await new RegistrationFactory({
                member: member1,
                group,
            }).create();
            const registration2 = await new RegistrationFactory({
                member: member2,
                group,
            }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: group.id,
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toHaveLength(2);

            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: registration1.id }),
                expect.objectContaining({ id: registration2.id }),
            ]);
        });

        test('Not allowed: Cannot fetch registrations for a given group', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const group = await new GroupFactory({ organization, period }).create();
            const group2 = await new GroupFactory({ organization, period }).create();

            // Give permission to a different group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group2.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            await user.save();

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: group.id,
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('Allowed: Can fetch registrations for multiple groups at the same time', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const group = await new GroupFactory({ organization, period }).create();
            const group2 = await new GroupFactory({ organization, period }).create();

            // Give permission to a different group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                    [
                        group2.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            await user.save();

            const registration1 = await new RegistrationFactory({
                member: member1,
                group,
            }).create();
            const registration2 = await new RegistrationFactory({
                member: member2,
                group: group2,
            }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: {
                            $in: [group.id, group2.id],
                        },
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: registration1.id }),
                expect.objectContaining({ id: registration2.id }),
            ]);
        });

        test('Not allowed: Cannot fetch registrations for multiple groups at the same time if no permissions for one of them', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const group = await new GroupFactory({ organization, period }).create();
            const group2 = await new GroupFactory({ organization, period }).create();

            // Only give permissions for one group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            await user.save();

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group: group2 }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: {
                            $in: [group.id, group2.id],
                        },
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('Allowed: Can fetch all registrations if permissions for at least one group', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const member3 = await new MemberFactory({}).create();
            const group = await new GroupFactory({ organization, period }).create();
            const group2 = await new GroupFactory({ organization, period }).create();
            const group3 = await new GroupFactory({ organization, period }).create();

            // Give permission for 2 / 3 groups
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                    [
                        group2.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            await user.save();

            const registration1 = await new RegistrationFactory({
                member: member1,
                group,
            }).create();
            const registration2 = await new RegistrationFactory({
                member: member2,
                group: group2,
            }).create();
            await new RegistrationFactory({ member: member3, group: group3 }).create();

            // Try to request registrations for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: registration1.id }),
                expect.objectContaining({ id: registration2.id }),
            ]);
        });

        test('Not allowed: Cannot fetch all registrations if no permissions for a single group', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [AccessRight.WebshopScanTickets],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const member3 = await new MemberFactory({}).create();
            const group = await new GroupFactory({ organization, period }).create();
            const group2 = await new GroupFactory({ organization, period }).create();
            const group3 = await new GroupFactory({ organization, period }).create();

            await user.save();

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group: group2 }).create();
            await new RegistrationFactory({ member: member3, group: group3 }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('Allowed: A user inherits permissions for an event', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();

            const defaultGroup = await new GroupFactory({ organization, period }).create();
            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
            }).create();
            await new EventFactory({
                organization,
                group,
                startDate: period.startDate,
                endDate: period.endDate,
                meta: EventMeta.create({
                    groups: [
                        NamedObject.create({
                            id: defaultGroup.id,
                            name: defaultGroup.settings.name.toString(),
                        }),
                    ],
                }),
            }).create();

            // Give the user write permissions to all events targeted to the default group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        defaultGroup.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.None,
                            accessRights: [AccessRight.EventWrite],
                        }),
                    ],
                ]),
            );

            await user.save();

            const registration1 = await new RegistrationFactory({
                member: member1,
                group,
            }).create();
            const registration2 = await new RegistrationFactory({
                member: member2,
                group,
            }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: group.id,
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: registration1.id }),
                expect.objectContaining({ id: registration2.id }),
            ]);
        });

        test('Allowed: A user with a grant on an event of a previous period can fetch its registrations', async () => {
            const previousPeriod = await new RegistrationPeriodFactory({
                startDate: new Date(2022, 0, 1),
                endDate: new Date(2022, 11, 31),
            }).create();

            // The organization already moved on to `period`
            const organization = await new OrganizationFactory({ period }).create();

            const group = await new GroupFactory({
                organization,
                period: previousPeriod,
                type: GroupType.EventRegistration,
            }).create();
            const event = await new EventFactory({
                organization,
                group,
                startDate: previousPeriod.startDate,
                endDate: previousPeriod.endDate,
            }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Events,
                            new Map([
                                [
                                    event.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Write }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member = await new MemberFactory({}).create();
            const registration = await new RegistrationFactory({ member, group }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    // The shape RegistrationsTableView sends for a group
                    // mergeFilters combines the table's required filters into an $and as soon
                    // as there is more than one part, which hides the group ids from the root
                    filter: {
                        $and: [
                            {
                                groupId: group.id,
                                deactivatedAt: null,
                            },
                            {
                                registeredAt: { $neq: null },
                            },
                        ],
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: registration.id }),
            ]);
        });

        test('Allowed: A category grant does not filter away the registrations of a granted event', async () => {
            // Reported from organization mode, but the scoping this covers is the same in both
            const previousPeriod = await new RegistrationPeriodFactory({
                startDate: new Date(2022, 0, 1),
                endDate: new Date(2022, 11, 31),
            }).create();

            const organization = await new OrganizationFactory({ period }).create();

            // A membership group in a granted category of the previous period
            const membershipGroup = await new GroupFactory({
                organization,
                period: previousPeriod,
            }).create();
            const category = GroupCategory.create({
                settings: GroupCategorySettings.create({ name: 'Takken' }),
                groupIds: [membershipGroup.id],
            });

            const organizationPeriod = await new OrganizationRegistrationPeriodFactory({
                organization,
                period: previousPeriod,
            }).create();
            organizationPeriod.settings.categories.push(category);
            organizationPeriod.settings.rootCategory?.categoryIds.push(category.id);
            await organizationPeriod.save();

            // The event, in the same previous period, with a participant who is not a member of
            // any group of the granted category
            const eventGroup = await new GroupFactory({
                organization,
                period: previousPeriod,
                type: GroupType.EventRegistration,
            }).create();
            const event = await new EventFactory({
                organization,
                group: eventGroup,
                startDate: previousPeriod.startDate,
                endDate: previousPeriod.endDate,
            }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.GroupCategories,
                            new Map([
                                [
                                    category.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Write }),
                                ],
                            ]),
                        ],
                        [
                            PermissionsResourceType.Events,
                            new Map([
                                [
                                    event.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Write }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const participant = await new MemberFactory({}).create();
            const registration = await new RegistrationFactory({
                member: participant,
                group: eventGroup,
            }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    // The shape the table sends once a UI filter is active: mergeFilters puts the
                    // built UI filter (itself an $and) next to the required group filter
                    filter: {
                        $and: [
                            {
                                $and: [{ registeredAt: { $neq: null } }, { deactivatedAt: null }],
                            },
                            {
                                groupId: eventGroup.id,
                                deactivatedAt: null,
                            },
                        ],
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: registration.id }),
            ]);
        });

        test('Not allowed: An event only role gets a clear error instead of an empty list without a group filter', async () => {
            const previousPeriod = await new RegistrationPeriodFactory({
                startDate: new Date(2022, 0, 1),
                endDate: new Date(2022, 11, 31),
            }).create();

            const organization = await new OrganizationFactory({ period }).create();
            const eventGroup = await new GroupFactory({
                organization,
                period: previousPeriod,
                type: GroupType.EventRegistration,
            }).create();
            const event = await new EventFactory({
                organization,
                group: eventGroup,
                startDate: previousPeriod.startDate,
                endDate: previousPeriod.endDate,
            }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Events,
                            new Map([
                                [
                                    event.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Write }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, group: eventGroup }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({ limit: 10 }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            // The scope filter only covers membership groups, so there is nothing to show: that
            // has to surface as an error, never as a silently empty list.
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('Allowed: A user inherits permissions for the waiting list of an event', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const member3 = await new MemberFactory({}).create();

            const defaultGroup = await new GroupFactory({ organization, period }).create();
            const waitingList = await new GroupFactory({
                organization,
                period,
                type: GroupType.WaitingList,
            }).create();
            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
                waitingListId: waitingList.id,
            }).create();

            await new EventFactory({
                organization,
                group,
                startDate: period.startDate,
                endDate: period.endDate,
                meta: EventMeta.create({
                    groups: [
                        NamedObject.create({
                            id: defaultGroup.id,
                            name: defaultGroup.settings.name.toString(),
                        }),
                    ],
                }),
            }).create();

            // Give the user write permissions to all events targeted to the default group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        defaultGroup.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.None,
                            accessRights: [AccessRight.EventWrite],
                        }),
                    ],
                ]),
            );

            await user.save();

            const registration1 = await new RegistrationFactory({
                member: member1,
                group: waitingList,
            }).create();
            const registration2 = await new RegistrationFactory({
                member: member2,
                group: waitingList,
            }).create();
            await new RegistrationFactory({ member: member3, group }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: waitingList.id,
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: registration1.id }),
                expect.objectContaining({ id: registration2.id }),
            ]);
        });

        test('Not allowed: A user cannot request registrations of an event if no permission to events', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();

            const defaultGroup = await new GroupFactory({ organization, period }).create();
            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
            }).create();
            await new EventFactory({
                organization,
                group,
                startDate: period.startDate,
                endDate: period.endDate,
                meta: EventMeta.create({
                    groups: [
                        NamedObject.create({
                            id: defaultGroup.id,
                            name: defaultGroup.settings.name.toString(),
                        }),
                    ],
                }),
            }).create();

            // The user can read registrations for default group, but not events for default group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        defaultGroup.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                            accessRights: [],
                        }),
                    ],
                ]),
            );

            await user.save();

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group }).create();

            // Try to request registrations for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: group.id,
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('Not allowed: A user cannot request all registrations if only access to events for a single group', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();

            const defaultGroup = await new GroupFactory({ organization, period }).create();
            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
            }).create();

            // Event for all members of the organization (so no permission to this event)
            await new EventFactory({
                organization,
                group,
                startDate: period.startDate,
                endDate: period.endDate,
            }).create();

            // The user can read members registered for default group, but not events for default group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        defaultGroup.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                            accessRights: [AccessRight.EventWrite],
                        }),
                    ],
                ]),
            );

            await user.save();

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group }).create();

            // Try to request registrations for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: group.id,
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('Not allowed: A user cannot request registrations for the waiting list of an event if no permissions for event', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const member3 = await new MemberFactory({}).create();

            const defaultGroup = await new GroupFactory({ organization, period }).create();
            const waitingList = await new GroupFactory({
                organization,
                period,
                type: GroupType.WaitingList,
            }).create();
            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
                waitingListId: waitingList.id,
            }).create();

            await new EventFactory({
                organization,
                group,
                startDate: period.startDate,
                endDate: period.endDate,
                meta: EventMeta.create({
                    groups: [
                        NamedObject.create({
                            id: defaultGroup.id,
                            name: defaultGroup.settings.name.toString(),
                        }),
                    ],
                }),
            }).create();

            // The user can read members registered for default group, but not events for default group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        defaultGroup.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                            accessRights: [],
                        }),
                    ],
                ]),
            );

            await user.save();

            await new RegistrationFactory({ member: member1, group: waitingList }).create();
            await new RegistrationFactory({ member: member2, group: waitingList }).create();
            await new RegistrationFactory({ member: member3, group }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: waitingList.id,
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('A platform role on a national event grants access to the registrations of its group and waiting list', async () => {
            const organization = await new OrganizationFactory({ period }).create();
            const waitingList = await new GroupFactory({
                organization,
                period,
                type: GroupType.WaitingList,
            }).create();
            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
                waitingListId: waitingList.id,
            }).create();
            const event = await new EventFactory({
                group,
                startDate: period.startDate,
                endDate: period.endDate,
            }).create();
            expect(event.organizationId).toBeNull();

            const registration = await new RegistrationFactory({
                member: await new MemberFactory({}).create(),
                group,
            }).create();
            const waitingListRegistration = await new RegistrationFactory({
                member: await new MemberFactory({}).create(),
                group: waitingList,
            }).create();

            const role = PermissionRoleDetailed.create({
                name: 'National event role',
                resources: new Map([
                    [
                        PermissionsResourceType.Events,
                        new Map([
                            [event.id, ResourcePermissions.create({ level: PermissionLevel.Read })],
                        ]),
                    ],
                ]),
            });
            const platform = await Platform.getForEditing();
            platform.privateConfig.roles.push(role);
            await platform.save();

            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                }),
            }).create();
            const userWithoutRole = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.None }),
            }).create();

            const fetchRegistrations = async (token: Token, groupId: string) =>
                await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        query: new LimitedFilteredRequest({ filter: { groupId }, limit: 10 }),
                        headers: {
                            authorization: 'Bearer ' + token.accessToken,
                        },
                    }),
                );

            const token = await SessionService.createSession(user);
            const response = await fetchRegistrations(token, group.id);
            expect(response.body.results.registrations.map((r) => r.id)).toEqual([registration.id]);

            const waitingListResponse = await fetchRegistrations(token, waitingList.id);
            expect(waitingListResponse.body.results.registrations.map((r) => r.id)).toEqual([
                waitingListRegistration.id,
            ]);

            const tokenWithoutRole = await SessionService.createSession(userWithoutRole);
            await expect(fetchRegistrations(tokenWithoutRole, group.id)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('Not allowed: An organization role on a national event does not grant access to its registrations', async () => {
            const role = PermissionRoleDetailed.create({
                name: 'Organization role with national event',
            });
            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
            }).create();
            const event = await new EventFactory({
                group,
                startDate: period.startDate,
                endDate: period.endDate,
            }).create();
            expect(event.organizationId).toBeNull();
            await new RegistrationFactory({
                member: await new MemberFactory({}).create(),
                group,
            }).create();

            role.resources.set(
                PermissionsResourceType.Events,
                new Map([[event.id, ResourcePermissions.create({ level: PermissionLevel.Full })]]),
            );
            organization.privateMeta.roles = [role];
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.None, roles: [role] }),
            }).create();
            const token = await SessionService.createSession(user);

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({ filter: { groupId: group.id }, limit: 10 }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });
    });

    describe('Tag-scoped platform admins', () => {
        const tags = {
            platform: OrganizationTag.create({ name: 'Tag-scoped registrations (platform)' }),
            organization: OrganizationTag.create({
                name: 'Tag-scoped registrations (organization)',
            }),
        };
        let originalTags: OrganizationTag[];

        beforeAll(async () => {
            const platform = await Platform.getForEditing();
            originalTags = platform.config.tags;
            platform.config.tags = [...originalTags, tags.platform, tags.organization];
            await platform.save();
        });

        afterAll(async () => {
            const platform = await Platform.getForEditing();
            platform.config.tags = originalTags;
            await platform.save();
        });

        test.each(['platform', 'organization'] as const)(
            'Lists registrations of every period of tagged organizations only (userMode %s)',
            async (userMode) => {
                TestUtils.setEnvironment('userMode', userMode);
                const tag = tags[userMode];

                const organization = await new OrganizationFactory({ tags: [tag.id] }).create();
                const otherOrganization = await new OrganizationFactory({}).create();
                const previousPeriod = await new RegistrationPeriodFactory({
                    organization: userMode === 'organization' ? organization : undefined,
                    startDate: new Date(2023, 0, 1),
                    endDate: new Date(2023, 11, 31),
                }).create();

                const currentGroup = await new GroupFactory({ organization }).create();
                const previousPeriodGroup = await new GroupFactory({
                    organization,
                    period: previousPeriod,
                }).create();
                const otherGroup = await new GroupFactory({
                    organization: otherOrganization,
                }).create();

                const member = await new MemberFactory({}).create();
                const currentRegistration = await new RegistrationFactory({
                    member,
                    group: currentGroup,
                }).create();
                const previousPeriodRegistration = await new RegistrationFactory({
                    member,
                    group: previousPeriodGroup,
                }).create();
                await new RegistrationFactory({ member, group: otherGroup }).create();

                // Archived groups require full access to the organization
                const archivedGroup = await new GroupFactory({ organization }).create();
                archivedGroup.status = GroupStatus.Archived;
                await archivedGroup.save();
                await new RegistrationFactory({ member, group: archivedGroup }).create();

                const user = await new UserFactory({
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
                const token = await SessionService.createSession(user);

                const response = await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        query: new LimitedFilteredRequest({ limit: 10 }),
                        headers: {
                            authorization: 'Bearer ' + token.accessToken,
                        },
                    }),
                );

                expect(response.status).toBe(200);
                expect(response.body.results.registrations.map((r) => r.id)).toIncludeSameMembers([
                    currentRegistration.id,
                    previousPeriodRegistration.id,
                ]);
            },
        );
    });

    describe('Default filtering', () => {
        test('A user without read permissions for all groups will only see registrations of membership groups', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const member3 = await new MemberFactory({}).create();
            const member4 = await new MemberFactory({}).create();
            const group = await new GroupFactory({ organization, period }).create();
            const group2 = await new GroupFactory({ organization, period }).create();
            const group3 = await new GroupFactory({ organization, period }).create();

            const group4 = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
            }).create();

            // Give permission for 2 / 3 groups + one event group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                    [
                        group2.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                    [
                        group4.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            await user.save();

            const registration1 = await new RegistrationFactory({
                member: member1,
                group,
            }).create();
            const registration2 = await new RegistrationFactory({
                member: member2,
                group: group2,
            }).create();
            await new RegistrationFactory({ member: member3, group: group3 }).create();
            await new RegistrationFactory({ member: member4, group: group4 }).create();

            // Try to request all registrations
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            // Response only includes registrations for a membership group, not the event group
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: registration1.id }),
                expect.objectContaining({ id: registration2.id }),
            ]);
        });

        test('A user with read permissions for all groups will also see registrations for event groups', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();
            const member3 = await new MemberFactory({}).create();
            const member4 = await new MemberFactory({}).create();
            const group = await new GroupFactory({ organization, period }).create();
            const group2 = await new GroupFactory({ organization, period }).create();
            const group3 = await new GroupFactory({ organization, period }).create();

            const group4 = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
            }).create();

            // Give permission to all groups
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        PermissionsResourceKey.CurrentPeriod,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            await user.save();

            const registration1 = await new RegistrationFactory({
                member: member1,
                group,
            }).create();
            const registration2 = await new RegistrationFactory({
                member: member2,
                group: group2,
            }).create();
            const registration3 = await new RegistrationFactory({
                member: member3,
                group: group3,
            }).create();
            const registration4 = await new RegistrationFactory({
                member: member4,
                group: group4,
            }).create();

            // Try to request all members
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            // Response only includes members registered in a membership group, not the event group
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toHaveLength(4);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: registration1.id }),
                expect.objectContaining({ id: registration2.id }),
                expect.objectContaining({ id: registration3.id }),
                expect.objectContaining({ id: registration4.id }),
            ]);
        });
    });

    describe('Sorting', () => {
        /**
         * Creates one event registration per passed price name, all in the same event group,
         * and returns an admin with full access to that organization.
         */
        async function setupEventRegistrations(priceNames: string[]) {
            const organization = await new OrganizationFactory({ period }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
            }).create();

            group.settings.prices = [...new Set(priceNames)].map((name) =>
                GroupPrice.create({
                    name: new TranslatedString(name),
                }),
            );
            await group.save();

            const registrations: Registration[] = [];

            for (const priceName of priceNames) {
                const member = await new MemberFactory({}).create();
                const groupPrice = group.settings.prices.find(
                    (p) => p.name.toString() === priceName,
                )!;
                registrations.push(
                    await new RegistrationFactory({ member, group, groupPrice }).create(),
                );
            }

            return { host: organization.getApiHost(), token, group, registrations };
        }

        function getPriceSortKey(group: Group) {
            return new GroupPriceOrder(group.settings.prices.map((price) => price.id)).sortKey;
        }

        /**
         * Requests every page by following the 'next' request the endpoint returns, exactly like the frontend does.
         * That next request is built from the sorter's getValue, so this covers the full sort + pagination flow:
         * getValue -> page filter -> encoded in the query -> decoded -> compiled back to SQL.
         *
         * Returns the ids of all registrations across all pages, in the order they were received.
         */
        async function fetchAllPages({
            host,
            token,
            groupId,
            filter,
            sort,
            limit,
            afterPage,
        }: {
            host: string;
            token: Token;
            groupId: string;
            filter?: StamhoofdFilter;
            sort: SortList;
            limit: number;
            afterPage?: () => Promise<void>;
        }) {
            const ids: string[] = [];
            let query: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
                filter: filter ? [{ groupId }, filter] : { groupId },
                sort,
                limit,
            });
            let pages = 0;

            while (query) {
                const request = Request.get({
                    path: baseUrl,
                    host,
                    query,
                    headers: {
                        authorization: 'Bearer ' + token.accessToken,
                    },
                });

                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);

                ids.push(...response.body.results.registrations.map((r) => r.id));
                query = response.body.next;
                pages += 1;
                await afterPage?.();

                if (pages > 10) {
                    throw new Error('Pagination did not terminate');
                }
            }

            return ids;
        }

        test.each([SortItemDirection.ASC, SortItemDirection.DESC])(
            'Paginates registrations by tracked birth year %s',
            async (order) => {
                const { host, token, group, registrations } = await setupEventRegistrations([
                    'A',
                    'B',
                    'C',
                    'D',
                ]);
                const [unknown, tracked, zero, tied] = registrations;
                for (const registration of registrations) {
                    const member = (await Member.getByID(registration.memberId))!;
                    member.details.birthDay =
                        registration === unknown ? null : new Date('2014-12-31T23:00:00Z');
                    member.details.trackingYear = registration === tracked ? 2014 : 0;
                    await member.save();
                    registration.registeredAt = new Date('2025-01-01T10:00:00Z');
                    await registration.save();
                }

                const ids = await fetchAllPages({
                    host,
                    token,
                    groupId: group.id,
                    sort: [
                        { key: 'member.birthYear', order },
                        { key: 'registeredAt', order: SortItemDirection.DESC },
                    ],
                    limit: 1,
                });
                const ascending = [unknown.id, tracked.id, ...[zero.id, tied.id].sort()];
                expect(ids).toEqual(
                    order === SortItemDirection.ASC ? ascending : ascending.reverse(),
                );
            },
        );

        async function setupPriceOrder() {
            const { host, token, group, registrations } = await setupEventRegistrations([
                'A',
                'B',
                'C',
                'A',
                'B',
                'C',
                'C',
                'D',
            ]);
            // Neither the id nor the name of the prices matches the order of the settings
            const ids: Record<string, string> = {
                A: 'Price-3',
                B: 'Price-1',
                C: 'price-9',
                D: 'unknown',
            };
            const day = 24 * 60 * 60 * 1000;
            for (const [index, registration] of registrations.entries()) {
                registration.groupPrice = registration.groupPrice.patch({
                    id: ids[registration.groupPrice.name.toString()],
                });
                registration.registeredAt = new Date(Date.UTC(2025, 0, 1) + index * day);
                await registration.save();
            }
            // B is removed. D has the id of registrations from before prices were stored.
            group.settings.prices = ['C', 'A'].map((name) =>
                GroupPrice.create({ id: ids[name], name: new TranslatedString(name) }),
            );
            await group.save();

            const [a1, b1, c1, a2, b2, c2, c3, d] = registrations.map((r) => r.id);
            const groups = [[c3, c2, c1], [a2, a1], [b2, b1], [d]];
            return { host, token, group, groups };
        }

        test.each([
            [SortItemDirection.ASC, 1],
            [SortItemDirection.ASC, 2],
            [SortItemDirection.DESC, 1],
            [SortItemDirection.DESC, 2],
        ])(
            'Paginates prices %s in the order of the group settings with %i per page',
            async (order, limit) => {
                const { host, token, group, groups } = await setupPriceOrder();
                const ids = await fetchAllPages({
                    host,
                    token,
                    groupId: group.id,
                    sort: [
                        { key: getPriceSortKey(group), order },
                        { key: 'registeredAt', order: SortItemDirection.DESC },
                    ],
                    limit,
                });
                expect(ids).toEqual(
                    (order === SortItemDirection.ASC ? groups : [...groups].reverse()).flat(),
                );
            },
        );

        test('Keeps the order of the prices when the group settings change between two pages', async () => {
            const { host, token, group, groups } = await setupPriceOrder();
            const ids = await fetchAllPages({
                host,
                token,
                groupId: group.id,
                sort: [
                    { key: getPriceSortKey(group), order: SortItemDirection.ASC },
                    { key: 'registeredAt', order: SortItemDirection.DESC },
                ],
                limit: 2,
                afterPage: async () => {
                    group.settings.prices.reverse();
                    await group.save();
                },
            });
            expect(ids).toEqual(groups.flat());
        });

        test.each([SortItemDirection.ASC, SortItemDirection.DESC])(
            'Paginates missing member numbers inside a price %s',
            async (order) => {
                const { host, token, group, registrations } = await setupEventRegistrations([
                    'A',
                    'A',
                    'A',
                ]);
                const ids = await fetchAllPages({
                    host,
                    token,
                    groupId: group.id,
                    sort: [
                        { key: getPriceSortKey(group), order },
                        { key: 'member.memberNumber', order },
                    ],
                    limit: 1,
                });
                const expected = registrations.map((registration) => registration.id).sort();
                expect(ids).toEqual(
                    order === SortItemDirection.ASC ? expected : expected.reverse(),
                );
            },
        );

        test('Requires a single group in either order of the mandatory filters', async () => {
            const { host, token, group } = await setupEventRegistrations(['A']);
            const other = await new GroupFactory({
                organization: (await Organization.getByID(group.organizationId))!,
                period,
            }).create();
            const one = { groupId: group.id };
            const multiple = { groupId: { $in: [group.id, other.id] } };
            const fetch = (filter: StamhoofdFilter) =>
                testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        host,
                        query: new LimitedFilteredRequest({
                            filter,
                            sort: [{ key: getPriceSortKey(group), order: SortItemDirection.ASC }],
                            limit: 10,
                        }),
                        headers: { authorization: 'Bearer ' + token.accessToken },
                    }),
                );
            await expect(fetch(multiple)).rejects.toThrow(STExpect.errorWithCode('invalid_sort'));
            expect((await fetch({ $and: [one, multiple] })).status).toBe(200);
            expect((await fetch({ $and: [multiple, one] })).status).toBe(200);
        });

        test('Rejects grouping by price without a single required group', async () => {
            const { host, token, group } = await setupEventRegistrations(['A']);
            const request = Request.get({
                path: baseUrl,
                host,
                query: new LimitedFilteredRequest({
                    sort: [{ key: getPriceSortKey(group), order: SortItemDirection.ASC }],
                    limit: 10,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('invalid_sort'),
            );
        });

        test('Registrations are sorted by group price ascending across all pages', async () => {
            // Deliberately not in alphabetical order, so a passing test cannot be explained by insertion order
            const { host, token, group, registrations } = await setupEventRegistrations([
                'Weekend',
                'Dagtarief',
                'Kampprijs',
                'Broer of zus',
                'Dagtarief',
            ]);
            const [weekend, day1, camp, sibling, day2] = registrations;

            // A limit lower than the total forces the endpoint to build a next page filter from getValue
            const ids = await fetchAllPages({
                host,
                token,
                groupId: group.id,
                sort: [{ key: 'groupPrice', order: SortItemDirection.ASC }],
                limit: 2,
            });

            expect(ids).toEqual([sibling.id, ...[day1.id, day2.id].sort(), camp.id, weekend.id]);
        });

        test('Registrations are sorted by group price descending across all pages', async () => {
            const { host, token, group, registrations } = await setupEventRegistrations([
                'Weekend',
                'Dagtarief',
                'Kampprijs',
                'Broer of zus',
                'Dagtarief',
            ]);
            const [weekend, day1, camp, sibling, day2] = registrations;

            const ids = await fetchAllPages({
                host,
                token,
                groupId: group.id,
                sort: [{ key: 'groupPrice', order: SortItemDirection.DESC }],
                limit: 2,
            });

            expect(ids).toEqual([
                weekend.id,
                camp.id,
                ...[day1.id, day2.id].sort().reverse(),
                sibling.id,
            ]);
        });

        test('Registrations are sorted by the group price name in the language of the request', async () => {
            const { host, token, group, registrations } = await setupEventRegistrations([
                'Beta',
                'Mango',
                'Zebra',
            ]);
            const [beta, mango, zebra] = registrations;

            // A translated name has to be sorted (and paginated) on the value the requester sees, not on another language
            const translated = new TranslatedString({ nl: 'Aap', en: 'Zulu' });
            group.settings.prices[2].name = translated;
            await group.save();

            zebra.groupPrice = zebra.groupPrice.patch({ name: translated });
            await zebra.save();

            const ids = await fetchAllPages({
                host,
                token,
                groupId: group.id,
                sort: [{ key: 'groupPrice', order: SortItemDirection.ASC }],
                limit: 1,
            });

            expect(ids).toEqual([zebra.id, beta.id, mango.id]);
        });

        describe('Balances', () => {
            /**
             * Registrations with equal amounts, without a balance, and of members that also have a balance at
             * another organization
             */
            async function setupBalances() {
                const setup = await setupEventRegistrations(new Array(6).fill('Prijs'));
                const otherOrganization = await new OrganizationFactory({ period }).create();

                const saveBalance = async (
                    organizationId: string,
                    objectType: ReceivableBalanceType,
                    objectId: string,
                    amounts: { open: number; paid: number; pending: number },
                ) => {
                    const balance = new CachedBalance();
                    balance.organizationId = organizationId;
                    balance.objectType = objectType;
                    balance.objectId = objectId;
                    balance.amountOpen = amounts.open;
                    balance.amountPaid = amounts.paid;
                    balance.amountPending = amounts.pending;
                    await balance.save();
                };

                const amounts = [
                    { open: 10, paid: 0, pending: 0, memberOpen: 5 },
                    { open: 5, paid: 100, pending: 5, memberOpen: 30 },
                    { open: 0, paid: 50, pending: 0, memberOpen: 0 },
                    { open: 20, paid: 0, pending: 0, memberOpen: 5 },
                    { open: -5, paid: 15, pending: 0, memberOpen: -5 },
                ];
                const rows = setup.registrations.map((registration, index) => ({
                    registration,
                    // The last registration has no balances
                    ...(amounts[index] ?? { open: 0, paid: 0, pending: 0, memberOpen: 0 }),
                }));

                for (const { registration, memberOpen, ...registrationAmounts } of rows.slice(
                    0,
                    amounts.length,
                )) {
                    await saveBalance(
                        registration.organizationId,
                        ReceivableBalanceType.registration,
                        registration.id,
                        registrationAmounts,
                    );
                    await saveBalance(
                        registration.organizationId,
                        ReceivableBalanceType.member,
                        registration.memberId,
                        { open: memberOpen, paid: 0, pending: 0 },
                    );
                }

                for (const { registration } of rows) {
                    await saveBalance(
                        otherOrganization.id,
                        ReceivableBalanceType.member,
                        registration.memberId,
                        { open: 1000, paid: 0, pending: 0 },
                    );
                }

                return { ...setup, rows };
            }

            type Row = Awaited<ReturnType<typeof setupBalances>>['rows'][number];

            test.each<[string, string, (row: Row) => number]>([
                ['registrationCachedBalance', 'toPay', (r) => r.open + r.pending],
                ['registrationCachedBalance', 'price', (r) => r.open + r.paid + r.pending],
                ['memberCachedBalance', 'amountOpen', (r) => r.memberOpen],
            ])(
                'Registrations are sorted and filtered on %s.%s across all pages',
                async (relation, field, getAmount) => {
                    const { host, token, group, rows } = await setupBalances();
                    const ascending = [...rows].sort(
                        (a, b) =>
                            getAmount(a) - getAmount(b) ||
                            (a.registration.id < b.registration.id ? -1 : 1),
                    );
                    const toIds = (list: Row[]) => list.map((r) => r.registration.id);
                    const request = { host, token, groupId: group.id, limit: 1 };
                    const key = `${relation}.${field}`;

                    expect(
                        await fetchAllPages({
                            ...request,
                            sort: [{ key, order: SortItemDirection.ASC }],
                        }),
                    ).toEqual(toIds(ascending));

                    expect(
                        await fetchAllPages({
                            ...request,
                            sort: [{ key, order: SortItemDirection.DESC }],
                        }),
                    ).toEqual(toIds([...ascending].reverse()));

                    const filter = { [relation]: { [field]: { $gt: 0 } } };
                    const filtered = ascending.filter((r) => getAmount(r) > 0);

                    expect(
                        await fetchAllPages({
                            ...request,
                            filter,
                            sort: [{ key, order: SortItemDirection.ASC }],
                        }),
                    ).toEqual(toIds(filtered));

                    const countResponse = await testServer.test(
                        new GetRegistrationsCountEndpoint(),
                        Request.get({
                            path: `${baseUrl}/count`,
                            host,
                            query: new CountFilteredRequest({
                                filter: [{ groupId: group.id }, filter],
                            }),
                            headers: { authorization: 'Bearer ' + token.accessToken },
                        }),
                    );
                    expect(countResponse.body.count).toBe(filtered.length);
                },
            );

            test('Filtering on the member balance and sorting on the registration balance can be combined', async () => {
                const { host, token, group, rows } = await setupBalances();
                const [open10, openAndPending10, , open20] = rows;

                const ids = await fetchAllPages({
                    host,
                    token,
                    groupId: group.id,
                    filter: { memberCachedBalance: { amountOpen: { $gt: 0 } } },
                    sort: [
                        { key: 'registrationCachedBalance.toPay', order: SortItemDirection.ASC },
                    ],
                    limit: 1,
                });

                expect(ids).toEqual([
                    ...[open10.registration.id, openAndPending10.registration.id].sort(),
                    open20.registration.id,
                ]);
            });
        });

        test('Filtering on a group price id keeps working', async () => {
            const { host, token, group, registrations } = await setupEventRegistrations([
                'Weekend',
                'Dagtarief',
                'Kampprijs',
            ]);
            const [, dayRegistration] = registrations;

            const request = Request.get({
                path: baseUrl,
                host,
                query: new LimitedFilteredRequest({
                    filter: {
                        groupId: group.id,
                        groupPrice: {
                            id: {
                                $in: [dayRegistration.groupPrice.id],
                            },
                        },
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: dayRegistration.id }),
            ]);
        });
    });

    describe('Handcrafted filters', () => {
        // A user with read access to a single group. The validator may skip the scope filter only when
        // the request filter is guaranteed to narrow the results to that group.
        let organization: Organization;
        let allowedGroup: Group;
        let forbiddenGroup: Group;
        let allowedRegistration: Registration;
        let headers: { authorization: string };

        beforeAll(async () => {
            organization = await new OrganizationFactory({ period }).create();
            allowedGroup = await new GroupFactory({
                organization,
                period,
                name: new TranslatedString({ nl: 'Kapoenen', en: 'Beavers' }),
            }).create();
            forbiddenGroup = await new GroupFactory({
                organization,
                period,
                name: new TranslatedString({ nl: 'Welpen', en: 'Cubs' }),
            }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    allowedGroup.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            const token = await SessionService.createSession(user);
            headers = { authorization: 'Bearer ' + token.accessToken };

            const allowedMember = await new MemberFactory({
                firstName: 'Allowed',
                lastName: 'Member',
            }).create();
            const hiddenMember = await new MemberFactory({
                firstName: 'Hidden',
                lastName: 'Member',
            }).create();

            allowedRegistration = await new RegistrationFactory({
                member: allowedMember,
                group: allowedGroup,
            }).create();
            await new RegistrationFactory({ member: hiddenMember, group: forbiddenGroup }).create();
        });

        const fetchIds = async (filter: StamhoofdFilter) => {
            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host: organization.getApiHost(),
                    query: new LimitedFilteredRequest({ filter, limit: 10 }),
                    headers,
                }),
            );
            expect(response.status).toBe(200);
            return response.body.results.registrations.map((r) => r.id);
        };

        const count = async (filter: StamhoofdFilter) => {
            const response = await testServer.test(
                new GetRegistrationsCountEndpoint(),
                Request.get({
                    path: `${baseUrl}/count`,
                    host: organization.getApiHost(),
                    query: new CountFilteredRequest({ filter }),
                    headers,
                }),
            );
            return response.body.count;
        };

        const expectDenied = async (filter: StamhoofdFilter) => {
            await expect(fetchIds(filter)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
            await expect(count(filter)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        };

        const expectVisible = async (filter: StamhoofdFilter, registrationIds: string[]) => {
            expect(await fetchIds(filter)).toIncludeSameMembers(registrationIds);
            expect(await count(filter)).toBe(registrationIds.length);
        };

        test('A group filter wrapped in a top-level array or $and returns the same registrations as the plain object', async () => {
            const expected = [allowedRegistration.id];
            await expectVisible({ groupId: allowedGroup.id }, expected);
            await expectVisible([{ groupId: allowedGroup.id }], expected);
            await expectVisible([{ groupId: allowedGroup.id, deactivatedAt: null }], expected);
            await expectVisible({ $and: [{ groupId: allowedGroup.id }] }, expected);
            await expectVisible({ $and: [[{ groupId: allowedGroup.id }]] }, expected);
            await expectVisible(
                [
                    { $and: [{ groupId: allowedGroup.id }] },
                    { member: { $elemMatch: { lastName: 'Member' } } },
                ],
                expected,
            );
            await expectVisible(
                [{ groupId: { $: '$rel', value: allowedGroup.id, name: 'Allowed' } }],
                expected,
            );
        });

        test('A group filter inside an $or does not lift the scope filter', async () => {
            const orFilter: StamhoofdFilter = {
                $or: [
                    { groupId: allowedGroup.id },
                    { member: { $elemMatch: { firstName: 'Hidden' } } },
                ],
            };
            const expected = [allowedRegistration.id];

            await expectVisible(orFilter, expected);
            await expectVisible([orFilter], expected);
            await expectVisible({ $and: [orFilter] }, expected);
            await expectVisible({ $and: [[orFilter]] }, expected);
            await expectVisible(
                {
                    $or: [
                        { $and: [{ groupId: allowedGroup.id }] },
                        { member: { $elemMatch: { firstName: 'Hidden' } } },
                    ],
                },
                expected,
            );
            await expectVisible([{ member: { $elemMatch: { firstName: 'Hidden' } } }], []);
        });

        test('A negated group filter does not lift the scope filter', async () => {
            await expectVisible({ $not: { groupId: allowedGroup.id } }, []);
            await expectVisible({ $and: [{ $not: { groupId: allowedGroup.id } }] }, []);
            await expectVisible([{ $not: { groupId: allowedGroup.id } }], []);
            await expectVisible({ $not: { member: { $elemMatch: { firstName: 'Hidden' } } } }, [
                allowedRegistration.id,
            ]);
        });

        test('An $and object is applied as a normal conjunction', async () => {
            await expectVisible({ $and: { groupId: allowedGroup.id } }, [allowedRegistration.id]);
            await expectDenied({ $and: { groupId: forbiddenGroup.id } });
        });

        test('Extra conditions next to the group filter can only narrow the result', async () => {
            await expectVisible(
                {
                    $and: [{ groupId: allowedGroup.id }],
                    $or: [
                        { member: { $elemMatch: { firstName: 'Hidden' } } },
                        { member: { $elemMatch: { firstName: 'Allowed' } } },
                    ],
                },
                [allowedRegistration.id],
            );
            await expectVisible(
                [{ groupId: allowedGroup.id }, { member: { $elemMatch: { firstName: 'Hidden' } } }],
                [],
            );
            await expectVisible(
                [{ groupId: { $in: [allowedGroup.id], $neq: allowedGroup.id } }],
                [],
            );
        });

        test('groupId only accepts a plain id or an $in list', async () => {
            await expect(
                fetchIds([{ groupId: allowedGroup.id }, { groupId: { $neq: allowedGroup.id } }]),
            ).rejects.toThrow(STExpect.errorWithCode('invalid_field'));
            await expect(fetchIds([{ groupId: { $eq: forbiddenGroup.id } }])).rejects.toThrow(
                STExpect.errorWithCode('invalid_field'),
            );
            await expect(fetchIds([{ groupId: { $in: [] } }])).rejects.toThrow(
                STExpect.errorWithCode('invalid_field'),
            );
        });

        test('Registrations can be filtered on the id and translated name of their group', async () => {
            await expectVisible({ group: { id: allowedGroup.id } }, [allowedRegistration.id]);
            await expectVisible({ group: { name: 'Kapoenen' } }, [allowedRegistration.id]);
            await expectVisible({ group: { name: 'Welpen' } }, []);
        });

        test('A forbidden group anywhere in the filter is rejected', async () => {
            await expectDenied({ group: { id: forbiddenGroup.id } });
            await expectDenied([{ groupId: forbiddenGroup.id }]);
            await expectDenied([{ groupId: allowedGroup.id }, { groupId: forbiddenGroup.id }]);
            await expectDenied({
                $and: [{ groupId: allowedGroup.id }, { groupId: forbiddenGroup.id }],
            });
            await expectDenied({
                $and: [{ groupId: allowedGroup.id }],
                $or: [{ groupId: forbiddenGroup.id }, { groupId: allowedGroup.id }],
            });
            await expectDenied({
                $or: [{ groupId: allowedGroup.id }, { groupId: forbiddenGroup.id }],
            });
            await expectDenied([
                { $or: [{ groupId: allowedGroup.id }, { groupId: forbiddenGroup.id }] },
            ]);
            await expectDenied({ $not: { groupId: forbiddenGroup.id } });
            await expectDenied([{ groupId: { $in: [allowedGroup.id, forbiddenGroup.id] } }]);
            await expectDenied([
                { groupId: { $: '$rel', value: forbiddenGroup.id, name: 'Forbidden' } },
            ]);
            await expectDenied([
                { groupId: { $in: [{ $: '$rel', value: forbiddenGroup.id, name: 'Forbidden' }] } },
            ]);
            await expectDenied([
                { groupId: allowedGroup.id },
                {
                    member: {
                        $elemMatch: {
                            registrations: { $elemMatch: { groupId: forbiddenGroup.id } },
                        },
                    },
                },
            ]);
        });

        test('A user without any group access cannot use a wrapped filter to see registrations', async () => {
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.None }),
            }).create();
            const token = await SessionService.createSession(user);
            const noAccessHeaders = { authorization: 'Bearer ' + token.accessToken };

            const filters: StamhoofdFilter[] = [
                [{ groupId: allowedGroup.id }],
                { $or: [{ groupId: allowedGroup.id }] },
                [
                    {
                        $or: [
                            { groupId: allowedGroup.id },
                            { member: { $elemMatch: { firstName: 'Hidden' } } },
                        ],
                    },
                ],
                { $not: { groupId: allowedGroup.id } },
            ];
            for (const filter of filters) {
                await expect(
                    testServer.test(
                        endpoint,
                        Request.get({
                            path: baseUrl,
                            host: organization.getApiHost(),
                            query: new LimitedFilteredRequest({ filter, limit: 10 }),
                            headers: noAccessHeaders,
                        }),
                    ),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
            }
        });
    });

    describe('Judicial record extracts', () => {
        /** A member only needs an extract once they hold a responsibility that asks for one and reach its age. */
        let withAge: MemberResponsibility;
        let withoutAge: MemberResponsibility;
        let originalResponsibilities: MemberResponsibility[];

        // Whether a member reached the age of a responsibility depends on today's date in Brussels, which is a day
        // ahead of UTC from 23:00 or 22:00 UTC. Run at 23:30 UTC, so that hour is always covered.
        beforeAll(() => {
            const now = new Date();
            now.setUTCHours(23, 30, 0, 0);
            vi.useFakeTimers({ now, toFake: ['Date'], shouldAdvanceTime: true });
        });

        afterAll(() => {
            vi.useRealTimers();
        });

        beforeAll(async () => {
            const platform = await Platform.getForEditing();
            originalResponsibilities = platform.config.responsibilities;

            withAge = await new PlatformResponsibilityFactory({
                name: 'Judicial record needed',
                judicialRecordMinimumAge: 20,
            }).create();
            withoutAge = await new PlatformResponsibilityFactory({
                name: 'No judicial record needed',
            }).create();
        });

        afterAll(async () => {
            const platform = await Platform.getForEditing();
            platform.config.responsibilities = originalResponsibilities;
            await platform.save();
        });

        const responsibilityStart = new Date(2024, 0, 1);

        /** The birth day of a member that turns `age` one month and `extraDays` from now, counted in Brussels like the API does. */
        function birthDayOfSomeoneTurningInOneMonth(
            age: number,
            extraDays: number,
        ): { year: number; month: number; day: number } {
            const date = Formatter.luxon().plus({ months: 1, days: extraDays });

            return {
                year: date.year - age,
                month: date.month,
                day: date.day,
            };
        }

        /**
         * Creates one registration per scenario in the same group, all for members with a responsibility in that
         * organization, and returns a platform admin to fetch them with.
         */
        async function setupRegistrations() {
            const organization = await new OrganizationFactory({ period }).create();
            const group = await new GroupFactory({ organization, period }).create();

            async function createRegistration(options: {
                birthDay?: { year: number; month: number; day: number };
                responsibility: MemberResponsibility;
                endDate?: Date | null;
            }) {
                const member = options.birthDay
                    ? await new MemberFactory({ birthDay: options.birthDay }).create()
                    : await new MemberFactory({
                          details: MemberDetails.create({ firstName: 'No birth day' }),
                          generateData: false,
                      }).create();

                await new MemberResponsibilityRecordFactory({
                    member,
                    organizationId: organization.id,
                    responsibility: options.responsibility,
                    startDate: responsibilityStart,
                    endDate: options.endDate ?? null,
                }).create();

                return await new RegistrationFactory({ member, group }).create();
            }

            const registrations = {
                // Turned 20 long before the responsibility started
                adult: await createRegistration({
                    birthDay: { year: 1990, month: 3, day: 10 },
                    responsibility: withAge,
                }),
                // Turns 20 on 2035-06-15, well after the responsibility started
                child: await createRegistration({
                    birthDay: { year: 2015, month: 6, day: 15 },
                    responsibility: withAge,
                }),
                // Turns 20 in exactly one month, which is the first day an extract is required
                turnsTwentyInOneMonth: await createRegistration({
                    birthDay: birthDayOfSomeoneTurningInOneMonth(20, 0),
                    responsibility: withAge,
                }),
                // Turns 20 a day later than that, so not required yet
                turnsTwentyInOneMonthAndADay: await createRegistration({
                    birthDay: birthDayOfSomeoneTurningInOneMonth(20, 1),
                    responsibility: withAge,
                }),
                // Treated as an adult, just like MemberDetails.defaultAge does
                withoutBirthDay: await createRegistration({ responsibility: withAge }),
                // Their only responsibility never asks for an extract
                otherResponsibility: await createRegistration({
                    birthDay: { year: 1990, month: 3, day: 10 },
                    responsibility: withoutAge,
                }),
                // No longer holds the responsibility
                former: await createRegistration({
                    birthDay: { year: 1990, month: 3, day: 10 },
                    responsibility: withAge,
                    endDate: new Date(2025, 0, 1),
                }),
            };

            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            return {
                token,
                organization,
                registrations,
                registrationIds: Object.values(registrations).map((r) => r.id),
            };
        }

        function judicialRecordStatusFilter(
            registrationIds: string[],
            statuses: JudicialRecordStatus[],
        ): StamhoofdFilter {
            return {
                id: { $in: registrationIds },
                member: { $elemMatch: { judicialRecordStatus: { $in: statuses } } },
            };
        }

        async function fetchRegistrationIds({
            token,
            organization,
            filter,
            limit = 100,
        }: {
            token: Token;
            organization: Organization;
            filter?: StamhoofdFilter;
            limit?: number;
        }) {
            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host: organization.getApiHost(),
                    query: new LimitedFilteredRequest({
                        filter,
                        sort: [{ key: 'id', order: SortItemDirection.ASC }],
                        limit,
                    }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                }),
            );
            expect(response.status).toBe(200);
            return response.body.results.registrations.map((r) => r.id);
        }

        test('Lists the registrations of members that need an extract', async () => {
            const { token, organization, registrations, registrationIds } =
                await setupRegistrations();

            const ids = await fetchRegistrationIds({
                token,
                organization,
                filter: judicialRecordStatusFilter(registrationIds, [
                    JudicialRecordStatus.Required,
                ]),
            });

            expect(ids).toIncludeSameMembers([
                registrations.adult.id,
                registrations.withoutBirthDay.id,
                registrations.turnsTwentyInOneMonth.id,
            ]);
        });

        test('Lists the registrations of members that do not need an extract', async () => {
            const { token, organization, registrations, registrationIds } =
                await setupRegistrations();

            const ids = await fetchRegistrationIds({
                token,
                organization,
                filter: judicialRecordStatusFilter(registrationIds, [
                    JudicialRecordStatus.NotRequired,
                ]),
            });

            expect(ids).toIncludeSameMembers([
                registrations.child.id,
                registrations.turnsTwentyInOneMonthAndADay.id,
                registrations.otherResponsibility.id,
                registrations.former.id,
            ]);
        });

        test('Lists the registrations of several statuses at once', async () => {
            const { token, organization, registrationIds } = await setupRegistrations();

            const ids = await fetchRegistrationIds({
                token,
                organization,
                filter: judicialRecordStatusFilter(registrationIds, [
                    JudicialRecordStatus.Required,
                    JudicialRecordStatus.NotRequired,
                ]),
            });

            expect(ids).toIncludeSameMembers(registrationIds);
        });

        /** An administrator of the organization who reads every registration, with or without the status. */
        async function createOrganizationReaderToken(
            organization: Organization,
            accessRights: AccessRight[],
        ) {
            const role = PermissionRoleDetailed.create({ name: 'Leiding', accessRights });
            organization.privateMeta.roles.push(role);
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Read, roles: [role] }),
            }).create();

            return await SessionService.createSession(user);
        }

        /** Filtering on the status would reveal it for every member in the result. */
        test('Refuses to filter or count on the status without the right to read it', async () => {
            const { organization, registrationIds } = await setupRegistrations();
            const token = await createOrganizationReaderToken(organization, []);
            const filter = judicialRecordStatusFilter(registrationIds, [
                JudicialRecordStatus.Required,
            ]);

            await expect(fetchRegistrationIds({ token, organization, filter })).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );

            await expect(
                testServer.test(
                    new GetRegistrationsCountEndpoint(),
                    Request.get({
                        path: `${baseUrl}/count`,
                        host: organization.getApiHost(),
                        query: new CountFilteredRequest({ filter }),
                        headers: { authorization: 'Bearer ' + token.accessToken },
                    }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
        });

        test('Filters on the status for an administrator who holds the right to read it', async () => {
            const { organization, registrations, registrationIds } = await setupRegistrations();
            const token = await createOrganizationReaderToken(organization, [
                AccessRight.MemberViewJudicialRecord,
            ]);

            const ids = await fetchRegistrationIds({
                token,
                organization,
                filter: judicialRecordStatusFilter(registrationIds, [
                    JudicialRecordStatus.NotRequired,
                ]),
            });

            expect(ids).toIncludeSameMembers([
                registrations.child.id,
                registrations.turnsTwentyInOneMonthAndADay.id,
                registrations.otherResponsibility.id,
                registrations.former.id,
            ]);
        });
    });

    describe('Questionnaire answers', () => {
        // A group with a questionnaire, and an admin who can only read that group
        let organization: Organization;
        let group: Group;
        let otherGroup: Group;
        let allergies: RecordSettings;
        let otherRecord: RecordSettings;
        let withAllergies: Registration;
        let withoutAllergies: Registration;
        let readerHeaders: { authorization: string };

        async function createHeaders(groupIds: string[]) {
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map(
                                groupIds.map((id) => [
                                    id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ]),
                            ),
                        ],
                    ]),
                }),
            }).create();
            const token = await SessionService.createSession(user);
            return { authorization: 'Bearer ' + token.accessToken };
        }

        async function createGroupWithQuestion(record: RecordSettings) {
            const created = await new GroupFactory({ organization, period }).create();
            created.settings.recordCategories = [
                RecordCategory.create({
                    name: TranslatedString.create('Medische fiche'),
                    records: [record],
                }),
            ];
            await created.save();
            return created;
        }

        async function createRegistration(
            registrationGroup: Group,
            record: RecordSettings,
            selected: boolean,
        ) {
            const member = await new MemberFactory({}).create();
            const registration = await new RegistrationFactory({
                member,
                group: registrationGroup,
            }).create();
            registration.recordAnswers = new Map([
                [record.id, RecordCheckboxAnswer.create({ settings: record, selected })],
            ]);
            await registration.save();
            return registration;
        }

        const fetchIds = async (filter: StamhoofdFilter, headers = readerHeaders) => {
            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host: organization.getApiHost(),
                    query: new LimitedFilteredRequest({ filter, limit: 10 }),
                    headers,
                }),
            );
            return response.body.results.registrations.map((r) => r.id);
        };

        const count = async (filter: StamhoofdFilter) => {
            const response = await testServer.test(
                new GetRegistrationsCountEndpoint(),
                Request.get({
                    path: `${baseUrl}/count`,
                    host: organization.getApiHost(),
                    query: new CountFilteredRequest({ filter }),
                    headers: readerHeaders,
                }),
            );
            return response.body.count;
        };

        const checked = (record: RecordSettings): StamhoofdFilter => ({
            recordAnswers: { [record.id]: { selected: { $in: [true] } } },
        });

        beforeAll(async () => {
            // The beforeEach that sets the user mode only runs after this beforeAll
            TestUtils.setEnvironment('userMode', 'platform');
            organization = await new OrganizationFactory({ period }).create();

            allergies = RecordSettings.create({
                name: TranslatedString.create('Allergieën'),
                type: RecordType.Checkbox,
            });
            otherRecord = RecordSettings.create({
                name: TranslatedString.create('Foto’s'),
                type: RecordType.Checkbox,
            });
            group = await createGroupWithQuestion(allergies);
            otherGroup = await createGroupWithQuestion(otherRecord);

            withAllergies = await createRegistration(group, allergies, true);
            withoutAllergies = await createRegistration(group, allergies, false);
            await createRegistration(otherGroup, otherRecord, true);

            readerHeaders = await createHeaders([group.id]);
        });

        test('An admin who can read the group filters its registrations on an answer', async () => {
            const filter: StamhoofdFilter = [
                { groupId: group.id, deactivatedAt: null },
                checked(allergies),
            ];

            expect(await fetchIds(filter)).toEqual([withAllergies.id]);
            expect(await count(filter)).toBe(1);
            expect(await fetchIds([{ groupId: group.id }, { $not: checked(allergies) }])).toEqual([
                withoutAllergies.id,
            ]);
        });

        test('An admin who cannot read the group cannot filter on its answers, even when its registrations are visible to every admin', async () => {
            group.settings.allowViewRegistrations = true;
            await group.save();
            try {
                const headers = await createHeaders([otherGroup.id]);

                await expect(
                    fetchIds([{ groupId: group.id }, checked(allergies)], headers),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
            } finally {
                group.settings.allowViewRegistrations = false;
                await group.save();
            }
        });

        test('Filtering on an answer requires that the admin can read every filtered group', async () => {
            otherGroup.settings.allowViewRegistrations = true;
            await otherGroup.save();
            try {
                await expect(
                    fetchIds([{ groupId: { $in: [group.id, otherGroup.id] } }, checked(allergies)]),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
            } finally {
                otherGroup.settings.allowViewRegistrations = false;
                await otherGroup.save();
            }

            const headers = await createHeaders([group.id, otherGroup.id]);
            expect(
                await fetchIds(
                    [{ groupId: { $in: [group.id, otherGroup.id] } }, checked(allergies)],
                    headers,
                ),
            ).toEqual([withAllergies.id]);
        });

        test('Filtering on an answer requires a filter on groups the admin can read', async () => {
            await expect(fetchIds(checked(allergies))).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
            await expect(
                fetchIds({ $or: [{ groupId: group.id }, checked(allergies)] }),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
        });

        test('Only the questions of the questionnaires of the filtered groups are accepted', async () => {
            await expect(fetchIds([{ groupId: group.id }, checked(otherRecord)])).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });
    });
});
