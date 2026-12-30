import { subscribeToExceptions } from '@stamhoofd/common-errors';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type {
    Group,
    Member,
    MemberWithUsersRegistrationsAndGroups,
    Organization,
    RegistrationPeriod,
    Token,
    User,
} from '@stamhoofd/models';
import {
    CachedBalance,
    EventFactory,
    GroupFactory,
    JudicialRecord,
    MemberFactory,
    MemberPlatformMembership,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    OrganizationTagFactory,
    Platform,
    PlatformResponsibilityFactory,
    RecordCategoryFactory,
    RegistrationFactory,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import type { SortList, StamhoofdFilter, MemberResponsibility } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    CountFilteredRequest,
    EventMeta,
    GroupStatus,
    GroupType,
    JudicialRecordReviewDecision,
    JudicialRecordReviewDetails,
    JudicialRecordStatus,
    LimitedFilteredRequest,
    MemberDetails,
    NamedObject,
    OrganizationTag,
    PermissionRoleDetailed,
    Permissions,
    PermissionsResourceKey,
    ReceivableBalanceType,
    RecordAnswer,
    RecordDateAnswer,
    RecordTextAnswer,
    RecordType,
    ResourcePermissions,
    SortItemDirection,
    STPackageBundle,
    STPackageType,
    TranslatedString,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { v4 as uuidv4 } from 'uuid';
import { GetMembersCountEndpoint } from './GetMembersCountEndpoint.js';
import { GetMembersEndpoint } from './GetMembersEndpoint.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initPlatformRecordCategory } from '../../../../tests/init/initPlatformRecordCategory.js';
import { SessionService } from '../../../services/SessionService.js';
import { Formatter } from '@stamhoofd/utility';

const baseUrl = '/members';
const endpoint = new GetMembersEndpoint();
type EndpointType = typeof endpoint;
type Body = EndpointType extends Endpoint<any, any, infer B, any> ? B : never;

describe('Endpoint.GetMembersEndpoint', () => {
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
        test('Allowed: Can fetch members for a given group', async () => {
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

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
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
            expect(response.body.results.members).toHaveLength(2);

            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
                expect.objectContaining({ id: member2.id }),
            ]);
        });

        test('Not allowed: Cannot fetch members for a given group', async () => {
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
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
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

        test('Allowed: Can fetch members for multiple groups at the same time', async () => {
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

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group: group2 }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: {
                                    $in: [group.id, group2.id],
                                },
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
            expect(response.body.results.members).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
                expect.objectContaining({ id: member2.id }),
            ]);
        });

        test('Not allowed: Cannot fetch members for multiple groups at the same time if no permissions for one of them', async () => {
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
                        registrations: {
                            $elemMatch: {
                                groupId: {
                                    $in: [group.id, group2.id],
                                },
                            },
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

        test('Allowed: Can fetch all members if permissions for at least one group', async () => {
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
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.members).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
                expect.objectContaining({ id: member2.id }),
            ]);
        });

        test('User can fetch members of previous period if has group access', async () => {
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const previousPeriod = await new RegistrationPeriodFactory({
                startDate: new Date(2022, 0, 1),
                endDate: new Date(2022, 11, 31),
            }).create();

            // The organization already moved on to period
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
            const previousPeriodGroup = await new GroupFactory({
                organization,
                period: previousPeriod,
            }).create();
            const otherPreviousPeriodGroup = await new GroupFactory({
                organization,
                period: previousPeriod,
            }).create();

            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        previousPeriodGroup.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            await user.save();

            await new RegistrationFactory({ member: member1, group: previousPeriodGroup }).create();
            await new RegistrationFactory({
                member: member2,
                group: otherPreviousPeriodGroup,
            }).create();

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
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
            ]);
        });

        describe('Period scoping', () => {
            /**
             * One organization on `period` with a group in the current period and two in a
             * previous one, each holding a single member.
             */
            async function setupPeriods() {
                const previousPeriod = await new RegistrationPeriodFactory({
                    startDate: new Date(2022, 0, 1),
                    endDate: new Date(2022, 11, 31),
                }).create();

                const organization = await new OrganizationFactory({ period }).create();

                const currentGroup = await new GroupFactory({ organization, period }).create();
                const previousGroup = await new GroupFactory({
                    organization,
                    period: previousPeriod,
                }).create();
                const otherPreviousGroup = await new GroupFactory({
                    organization,
                    period: previousPeriod,
                }).create();

                const currentMember = await new MemberFactory({}).create();
                const previousMember = await new MemberFactory({}).create();
                const otherPreviousMember = await new MemberFactory({}).create();

                await new RegistrationFactory({
                    member: currentMember,
                    group: currentGroup,
                }).create();
                await new RegistrationFactory({
                    member: previousMember,
                    group: previousGroup,
                }).create();
                await new RegistrationFactory({
                    member: otherPreviousMember,
                    group: otherPreviousGroup,
                }).create();

                return {
                    organization,
                    currentGroup,
                    previousGroup,
                    currentMember,
                    previousMember,
                    otherPreviousMember,
                };
            }

            async function fetchMembers(
                organization: Awaited<ReturnType<typeof setupPeriods>>['organization'],
                groupPermissions: [string, ResourcePermissions][],
                level: PermissionLevel = PermissionLevel.None,
            ) {
                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level,
                        resources: new Map([
                            [PermissionsResourceType.Groups, new Map(groupPermissions)],
                        ]),
                    }),
                }).create();

                const token = await SessionService.createSession(user);

                return await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        host: organization.getApiHost(),
                        query: new LimitedFilteredRequest({ limit: 100 }),
                        headers: { authorization: 'Bearer ' + token.accessToken },
                    }),
                );
            }

            const read = () => ResourcePermissions.create({ level: PermissionLevel.Read });

            test('A $currentPeriod grant does not reach previous periods', async () => {
                const { organization, currentMember } = await setupPeriods();

                const response = await fetchMembers(organization, [
                    [PermissionsResourceKey.CurrentPeriod, read()],
                ]);

                expect(response.status).toBe(200);
                expect(response.body.results.members).toIncludeSameMembers([
                    expect.objectContaining({ id: currentMember.id }),
                ]);
            });

            test('An explicit grant on a previous period group is not lost by adding $currentPeriod', async () => {
                const { organization, previousGroup, currentMember, previousMember } =
                    await setupPeriods();

                const response = await fetchMembers(organization, [
                    [PermissionsResourceKey.CurrentPeriod, read()],
                    [previousGroup.id, read()],
                ]);

                expect(response.status).toBe(200);
                expect(response.body.results.members).toIncludeSameMembers([
                    expect.objectContaining({ id: currentMember.id }),
                    expect.objectContaining({ id: previousMember.id }),
                ]);
            });

            test('An $all grant does not reach archived groups', async () => {
                const { organization, currentGroup, previousMember, otherPreviousMember } =
                    await setupPeriods();

                currentGroup.status = GroupStatus.Archived;
                await currentGroup.save();

                const response = await fetchMembers(organization, [
                    [PermissionsResourceKey.All, read()],
                ]);

                expect(response.status).toBe(200);
                expect(response.body.results.members).toIncludeSameMembers([
                    expect.objectContaining({ id: previousMember.id }),
                    expect.objectContaining({ id: otherPreviousMember.id }),
                ]);
            });

            test('A $currentPeriod grant does not reach an archived group of the current period', async () => {
                const { organization, currentGroup, previousGroup, currentMember, previousMember } =
                    await setupPeriods();

                currentGroup.status = GroupStatus.Archived;
                await currentGroup.save();

                // The explicit grant keeps the enumeration branch running alongside the period filter.
                const response = await fetchMembers(organization, [
                    [PermissionsResourceKey.CurrentPeriod, read()],
                    [previousGroup.id, read()],
                ]);

                expect(response.status).toBe(200);
                expect(response.body.results.members).toIncludeSameMembers([
                    expect.objectContaining({ id: previousMember.id }),
                ]);
                expect(response.body.results.members).not.toContainEqual(
                    expect.objectContaining({ id: currentMember.id }),
                );
            });

            test('Full access still reaches archived groups', async () => {
                const {
                    organization,
                    currentGroup,
                    currentMember,
                    previousMember,
                    otherPreviousMember,
                } = await setupPeriods();

                currentGroup.status = GroupStatus.Archived;
                await currentGroup.save();

                const response = await fetchMembers(organization, [], PermissionLevel.Full);

                expect(response.status).toBe(200);
                expect(response.body.results.members).toIncludeSameMembers([
                    expect.objectContaining({ id: currentMember.id }),
                    expect.objectContaining({ id: previousMember.id }),
                    expect.objectContaining({ id: otherPreviousMember.id }),
                ]);
            });

            test('An $all grant reaches every period', async () => {
                const { organization, currentMember, previousMember, otherPreviousMember } =
                    await setupPeriods();

                const response = await fetchMembers(organization, [
                    [PermissionsResourceKey.All, read()],
                ]);

                expect(response.status).toBe(200);
                expect(response.body.results.members).toIncludeSameMembers([
                    expect.objectContaining({ id: currentMember.id }),
                    expect.objectContaining({ id: previousMember.id }),
                    expect.objectContaining({ id: otherPreviousMember.id }),
                ]);
            });
        });

        test('Not allowed: Cannot combine an allowed group with a forbidden one in a conjunction', async () => {
            const organization = await new OrganizationFactory({ period }).create();

            const allowedGroup = await new GroupFactory({ organization, period }).create();
            const forbiddenGroup = await new GroupFactory({ organization, period }).create();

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

            // This member is in both groups: an $elemMatch on each does not narrow to one group,
            // so combining them would reveal who of the allowed group is also in the other one
            const memberInBoth = await new MemberFactory({}).create();
            await new RegistrationFactory({ member: memberInBoth, group: allowedGroup }).create();
            await new RegistrationFactory({ member: memberInBoth, group: forbiddenGroup }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        $and: [
                            { registrations: { $elemMatch: { groupId: allowedGroup.id } } },
                            { registrations: { $elemMatch: { groupId: forbiddenGroup.id } } },
                        ],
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

        test('Not allowed: Cannot fetch all members if no permissions for a single group', async () => {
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
            const event = await new EventFactory({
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

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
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
            expect(response.body.results.members).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
                expect.objectContaining({ id: member2.id }),
            ]);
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

            const event = await new EventFactory({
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

            await new RegistrationFactory({ member: member1, group: waitingList }).create();
            await new RegistrationFactory({ member: member2, group: waitingList }).create();
            await new RegistrationFactory({ member: member3, group }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: waitingList.id,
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
            expect(response.body.results.members).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
                expect.objectContaining({ id: member2.id }),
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
            const event = await new EventFactory({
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

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group }).create();

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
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

        test('Not allowed: A user cannot request registrations of an event for all members if only access to events for a single group', async () => {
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
            const event = await new EventFactory({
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

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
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

            const event = await new EventFactory({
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
                        registrations: {
                            $elemMatch: {
                                groupId: waitingList.id,
                            },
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

        test('Not allowed: A user cannot filter on record answer if no permission for that category', async () => {
            // Same test, but without giving the user permissions to read the group
            // Setup
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const recordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            await initPlatformRecordCategory({ recordCategory });
            const record = recordCategory.records[0];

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

            // Make sure member1 has answered the question
            const answer = RecordTextAnswer.create({ settings: record });
            answer.value = 'This has been answered';
            member1.details.recordAnswers.set(record.id, answer);
            await member1.save();

            const group = await new GroupFactory({ organization, period }).create();

            // The user can read members registered for default group, but not events for default group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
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

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
                        },
                        details: {
                            recordAnswers: {
                                [record.id]: {
                                    value: {
                                        $contains: 'has been',
                                    },
                                },
                            },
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

        test('Allowed: A user can filter on record answer if permission for that category', async () => {
            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [] }).create();

            const recordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            await initPlatformRecordCategory({ recordCategory });
            const record = recordCategory.records[0];

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();

            // Make sure member1 has answered the question
            const answer = RecordTextAnswer.create({ settings: record });
            answer.value = 'This has been answered';
            member1.details.recordAnswers.set(record.id, answer);
            await member1.save();

            const group = await new GroupFactory({ organization, period }).create();

            // The user can read members registered for default group, but not events for default group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                            accessRights: [],
                        }),
                    ],
                ]),
            );

            resources.set(
                PermissionsResourceType.RecordCategories,
                new Map([
                    [
                        recordCategory.id,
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

            // Try to request members for this group
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
                        },
                        details: {
                            recordAnswers: {
                                [record.id]: {
                                    value: {
                                        $contains: 'has been',
                                    },
                                },
                            },
                        },
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            // Response only includes members registered in a membership group, not the event group
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.members).toHaveLength(1);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
            ]);
        });

        test('Allowed: A platform admin can filter on record answer if permission for all members', async () => {
            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [] }).create();

            const recordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            await initPlatformRecordCategory({ recordCategory });
            const record = recordCategory.records[0];

            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();

            // Make sure member1 has answered the question
            const answer = RecordTextAnswer.create({ settings: record });
            answer.value = 'This has been answered';
            member1.details.recordAnswers.set(record.id, answer);
            await member1.save();

            const group = await new GroupFactory({ organization, period }).create();

            resources.set(
                PermissionsResourceType.OrganizationTags,
                new Map([
                    [
                        PermissionsResourceKey.All,
                        ResourcePermissions.create({
                            level: PermissionLevel.Full,
                            accessRights: [],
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
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
                        },
                        details: {
                            recordAnswers: {
                                [record.id]: {
                                    value: {
                                        $contains: 'has been',
                                    },
                                },
                            },
                        },
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            // Response only includes members registered in a membership group, not the event group
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.members).toHaveLength(1);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
            ]);
        });

        test('Allowed: A platform admin with read access to all organizations can read and filter record answers of unregistered members', async () => {
            const recordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            await initPlatformRecordCategory({ recordCategory });
            const record = recordCategory.records[0];

            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [],
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    PermissionsResourceKey.All,
                                    ResourcePermissions.create({
                                        level: PermissionLevel.Read,
                                        accessRights: [],
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member = await new MemberFactory({}).create();

            const value = 'Unregistered answer ' + member.id;
            const answer = RecordTextAnswer.create({ settings: record });
            answer.value = value;
            member.details.recordAnswers.set(record.id, answer);
            await member.save();

            const request = Request.get({
                path: baseUrl,
                query: new LimitedFilteredRequest({
                    filter: {
                        details: {
                            recordAnswers: {
                                [record.id]: {
                                    value: {
                                        $contains: value,
                                    },
                                },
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
            expect(response.body.results.members).toHaveLength(1);
            expect(response.body.results.members[0].id).toBe(member.id);
            expect(
                response.body.results.members[0].details.recordAnswers.get(record.id)?.stringValue,
            ).toBe(value);
        });

        test('Allowed: A platform admin without organization scope reads the record answers of each organization in userMode organization', async () => {
            TestUtils.setEnvironment('userMode', 'organization');

            const createMember = async () => {
                const category = await new RecordCategoryFactory({
                    records: [{ type: RecordType.Text }],
                }).create();
                const organization = await new OrganizationFactory({}).create();
                organization.meta.recordsConfiguration.recordCategories = [category];
                await organization.save();
                const member = await new MemberFactory({ organization }).create();
                return { member, record: category.records[0] };
            };
            const first = await createMember();
            const second = await createMember();

            for (const { member } of [first, second]) {
                for (const { record } of [first, second]) {
                    member.details.recordAnswers.set(
                        record.id,
                        RecordTextAnswer.create({ settings: record, value: 'Answer' }),
                    );
                }
                await member.save();
            }

            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const report = vi.fn();
            const unsubscribe = subscribeToExceptions(report);

            try {
                const response = await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        query: new LimitedFilteredRequest({
                            filter: { id: { $in: [first.member.id, second.member.id] } },
                            limit: 10,
                        }),
                        headers: { authorization: 'Bearer ' + token.accessToken },
                    }),
                );

                // Only the records of the member's own organization are returned
                const recordIds = new Map(
                    response.body.results.members.map((m) => [
                        m.id,
                        [...m.details.recordAnswers.keys()],
                    ]),
                );
                expect(recordIds).toEqual(
                    new Map([
                        [first.member.id, [first.record.id]],
                        [second.member.id, [second.record.id]],
                    ]),
                );
                expect(report).not.toHaveBeenCalled();
            } finally {
                unsubscribe();
            }
        });

        test('Not allowed: A platform admin cannot filter on record answer if no permission for all members', async () => {
            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [] }).create();

            const recordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            await initPlatformRecordCategory({ recordCategory });
            const record = recordCategory.records[0];
            const group = await new GroupFactory({ organization, period }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    PermissionsResourceKey.CurrentPeriod,
                                    ResourcePermissions.create({
                                        level: PermissionLevel.Full,
                                        accessRights: [],
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const member2 = await new MemberFactory({}).create();

            // Make sure member1 has answered the question
            const answer = RecordTextAnswer.create({ settings: record });
            answer.value = 'This has been answered';
            member1.details.recordAnswers.set(record.id, answer);
            await member1.save();

            resources.set(
                PermissionsResourceType.OrganizationTags,
                new Map([
                    [
                        'tagtest',
                        ResourcePermissions.create({
                            level: PermissionLevel.Full,
                            accessRights: [],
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
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
                        },
                        details: {
                            recordAnswers: {
                                [record.id]: {
                                    value: {
                                        $contains: 'has been',
                                    },
                                },
                            },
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
    });

    describe('Tag-scoped platform admins', () => {
        const tags = {
            platform: OrganizationTag.create({ name: 'Tag-scoped members (platform)' }),
            organization: OrganizationTag.create({ name: 'Tag-scoped members (organization)' }),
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
            'Lists and counts members of every period of tagged organizations only (userMode %s)',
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
                const archivedGroup = await new GroupFactory({ organization }).create();
                archivedGroup.status = GroupStatus.Archived;
                await archivedGroup.save();

                const currentMember = await new MemberFactory({}).create();
                const previousPeriodMember = await new MemberFactory({}).create();
                const otherMember = await new MemberFactory({}).create();
                const archivedMember = await new MemberFactory({}).create();

                await new RegistrationFactory({
                    member: currentMember,
                    group: currentGroup,
                }).create();
                await new RegistrationFactory({
                    member: previousPeriodMember,
                    group: previousPeriodGroup,
                }).create();
                await new RegistrationFactory({ member: otherMember, group: otherGroup }).create();

                // Archived groups require full access to the organization
                await new RegistrationFactory({
                    member: archivedMember,
                    group: archivedGroup,
                }).create();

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
                const headers = { authorization: 'Bearer ' + token.accessToken };

                const response = await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        query: new LimitedFilteredRequest({ limit: 10 }),
                        headers,
                    }),
                );
                expect(response.status).toBe(200);
                expect(response.body.results.members.map((m) => m.id)).toIncludeSameMembers([
                    currentMember.id,
                    previousPeriodMember.id,
                ]);

                const countResponse = await testServer.test(
                    new GetMembersCountEndpoint(),
                    Request.get({
                        path: `${baseUrl}/count`,
                        query: new CountFilteredRequest({}),
                        headers,
                    }),
                );
                expect(countResponse.body.count).toBe(2);

                // Filtering on another organization cannot reach outside the tag scope
                const otherCountResponse = await testServer.test(
                    new GetMembersCountEndpoint(),
                    Request.get({
                        path: `${baseUrl}/count`,
                        query: new CountFilteredRequest({
                            filter: {
                                registrations: {
                                    $elemMatch: { organizationId: otherOrganization.id },
                                },
                            },
                        }),
                        headers,
                    }),
                );
                expect(otherCountResponse.body.count).toBe(0);
            },
        );
    });

    describe('Default filtering', () => {
        test('A user without read permissions for all groups will only see members of membership groups', async () => {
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

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group: group2 }).create();
            await new RegistrationFactory({ member: member3, group: group3 }).create();
            await new RegistrationFactory({ member: member4, group: group4 }).create();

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
            expect(response.body.results.members).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
                expect.objectContaining({ id: member2.id }),
            ]);
        });

        test('A user with read permissions for all groups will also see members of event groups', async () => {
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

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group: group2 }).create();
            await new RegistrationFactory({ member: member3, group: group3 }).create();
            await new RegistrationFactory({ member: member4, group: group4 }).create();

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
            expect(response.body.results.members).toHaveLength(4);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
                expect.objectContaining({ id: member2.id }),
                expect.objectContaining({ id: member3.id }),
                expect.objectContaining({ id: member4.id }),
            ]);
        });
    });

    describe('Language filtering', () => {
        async function setup() {
            const organization = await new OrganizationFactory({ period }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const group = await new GroupFactory({ organization, period }).create();

            const frenchMember = await new MemberFactory({}).create();
            frenchMember.details.language = Language.French;
            await frenchMember.save();

            const dutchMember = await new MemberFactory({}).create();
            dutchMember.details.language = Language.Dutch;
            await dutchMember.save();

            const defaultMember = await new MemberFactory({}).create();

            await new RegistrationFactory({ member: frenchMember, group }).create();
            await new RegistrationFactory({ member: dutchMember, group }).create();
            await new RegistrationFactory({ member: defaultMember, group }).create();

            return { organization, token, frenchMember, dutchMember, defaultMember };
        }

        async function fetchMembers(
            organization: Awaited<ReturnType<typeof setup>>['organization'],
            token: Token,
            filter: StamhoofdFilter,
        ) {
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter,
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            return response.body.results.members;
        }

        test('Members can be filtered on their language', async () => {
            const { organization, token, frenchMember } = await setup();

            const members = await fetchMembers(organization, token, {
                language: {
                    $in: [Language.French],
                },
            });

            expect(members).toIncludeSameMembers([
                expect.objectContaining({ id: frenchMember.id }),
            ]);
        });

        test('Members without a language can be filtered together with a language', async () => {
            const { organization, token, dutchMember, defaultMember } = await setup();

            const members = await fetchMembers(organization, token, {
                language: {
                    $in: [null, Language.Dutch],
                },
            });

            expect(members).toIncludeSameMembers([
                expect.objectContaining({ id: dutchMember.id }),
                expect.objectContaining({ id: defaultMember.id }),
            ]);
        });
    });

    describe('Birth date and birth year filtering', () => {
        async function setup() {
            const organization = await new OrganizationFactory({ period }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const group = await new GroupFactory({ organization, period }).create();

            // Midnight in Brussels, which is still the previous day (and year) in UTC
            const firstDayOf2015 = await new MemberFactory({
                birthDay: { year: 2015, month: 1, day: 1 },
            }).create();
            const lastDayOf2015 = await new MemberFactory({
                birthDay: { year: 2015, month: 12, day: 31 },
            }).create();
            const firstDayOf2016 = await new MemberFactory({
                birthDay: { year: 2016, month: 1, day: 1 },
            }).create();

            const withoutBirthDay = await new MemberFactory({}).create();
            withoutBirthDay.details.birthDay = null;
            await withoutBirthDay.save();

            // Born in 2015, but with a volgjaar of 2014 for the age group rules
            const trackedIn2014 = await new MemberFactory({
                birthDay: { year: 2015, month: 6, day: 15 },
            }).create();
            trackedIn2014.details.trackingYear = 2014;
            await trackedIn2014.save();

            for (const member of [
                firstDayOf2015,
                lastDayOf2015,
                firstDayOf2016,
                withoutBirthDay,
                trackedIn2014,
            ]) {
                await new RegistrationFactory({ member, group }).create();
            }

            return {
                organization,
                token,
                firstDayOf2015,
                lastDayOf2015,
                firstDayOf2016,
                withoutBirthDay,
                trackedIn2014,
                group,
            };
        }

        async function fetchMembers(
            organization: Awaited<ReturnType<typeof setup>>['organization'],
            token: Token,
            filter: StamhoofdFilter,
        ) {
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter,
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            return response.body.results.members;
        }

        function brusselsDay(year: number, month: number, day: number) {
            return Formatter.luxon().set({
                year,
                month,
                day,
                hour: 0,
                minute: 0,
                second: 0,
                millisecond: 0,
            });
        }

        test('Members can be filtered on their birth year', async () => {
            const {
                organization,
                token,
                firstDayOf2015,
                lastDayOf2015,
                firstDayOf2016,
                withoutBirthDay,
                trackedIn2014,
            } = await setup();

            expect(
                await fetchMembers(organization, token, { birthYear: 2015 }),
            ).toIncludeSameMembers([
                expect.objectContaining({ id: firstDayOf2015.id }),
                expect.objectContaining({ id: lastDayOf2015.id }),
            ]);

            expect(
                await fetchMembers(organization, token, { birthYear: { $gte: 2016 } }),
            ).toIncludeSameMembers([expect.objectContaining({ id: firstDayOf2016.id })]);

            // A missing value is smaller than any value, like in the in-memory filters
            expect(
                await fetchMembers(organization, token, { birthYear: { $lt: 2016 } }),
            ).toIncludeSameMembers([
                expect.objectContaining({ id: firstDayOf2015.id }),
                expect.objectContaining({ id: lastDayOf2015.id }),
                expect.objectContaining({ id: withoutBirthDay.id }),
                expect.objectContaining({ id: trackedIn2014.id }),
            ]);
        });

        test('The birth year filter uses the volgjaar when it is set', async () => {
            const { organization, token, trackedIn2014, group } = await setup();

            const trackedWithoutBirthDay = await new MemberFactory({}).create();
            trackedWithoutBirthDay.details.birthDay = null;
            trackedWithoutBirthDay.details.trackingYear = 2014;
            await trackedWithoutBirthDay.save();
            await new RegistrationFactory({ member: trackedWithoutBirthDay, group }).create();

            expect(
                await fetchMembers(organization, token, { birthYear: 2014 }),
            ).toIncludeSameMembers([
                expect.objectContaining({ id: trackedIn2014.id }),
                expect.objectContaining({ id: trackedWithoutBirthDay.id }),
            ]);

            expect(await fetchMembers(organization, token, { birthYear: 2015 })).not.toContainEqual(
                expect.objectContaining({ id: trackedIn2014.id }),
            );
        });

        test('A volgjaar of 0 counts as not set, like in the in-memory filters', async () => {
            const { organization, token, firstDayOf2015, lastDayOf2015, group } = await setup();

            const trackedInYear0 = await new MemberFactory({
                birthDay: { year: 2015, month: 6, day: 15 },
            }).create();
            trackedInYear0.details.trackingYear = 0;
            await trackedInYear0.save();
            await new RegistrationFactory({ member: trackedInYear0, group }).create();

            expect(
                await fetchMembers(organization, token, { birthYear: 2015 }),
            ).toIncludeSameMembers([
                expect.objectContaining({ id: firstDayOf2015.id }),
                expect.objectContaining({ id: lastDayOf2015.id }),
                expect.objectContaining({ id: trackedInYear0.id }),
            ]);
        });

        test('Members can be filtered on their birth date', async () => {
            const {
                organization,
                token,
                firstDayOf2015,
                lastDayOf2015,
                firstDayOf2016,
                withoutBirthDay,
                trackedIn2014,
            } = await setup();
            const day = brusselsDay(2015, 12, 31);

            // The filters that the date filter builds for Op, Voor and Na
            const on = await fetchMembers(organization, token, {
                $and: [
                    { birthDay: { $gte: day.startOf('day').toJSDate() } },
                    { birthDay: { $lte: day.endOf('day').toJSDate() } },
                ],
            });
            expect(on).toIncludeSameMembers([expect.objectContaining({ id: lastDayOf2015.id })]);

            // A missing value is smaller than any value, like in the in-memory filters
            const before = await fetchMembers(organization, token, {
                birthDay: { $lt: day.startOf('day').toJSDate() },
            });
            // The birth date filter ignores the volgjaar
            expect(before).toIncludeSameMembers([
                expect.objectContaining({ id: firstDayOf2015.id }),
                expect.objectContaining({ id: withoutBirthDay.id }),
                expect.objectContaining({ id: trackedIn2014.id }),
            ]);

            const after = await fetchMembers(organization, token, {
                birthDay: { $gt: day.endOf('day').toJSDate() },
            });
            expect(after).toIncludeSameMembers([
                expect.objectContaining({ id: firstDayOf2016.id }),
            ]);
        });
    });

    describe('Record answer filtering', () => {
        test('A user can filter members on the date of a date record answer', async () => {
            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [] }).create();

            const recordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Date,
                    },
                ],
            }).create();

            await initPlatformRecordCategory({ recordCategory });
            const record = recordCategory.records[0];

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);

            // The member we are looking for: answered with a time of day that is not midnight
            const member1 = await new MemberFactory({}).create();
            const answer1 = RecordDateAnswer.create({ settings: record });
            answer1.dateValue = new Date(2023, 5, 10, 14, 30, 15);
            member1.details.recordAnswers.set(record.id, answer1);
            await member1.save();

            // Answered with a different date
            const member2 = await new MemberFactory({}).create();
            const answer2 = RecordDateAnswer.create({ settings: record });
            answer2.dateValue = new Date(2023, 5, 11, 14, 30, 15);
            member2.details.recordAnswers.set(record.id, answer2);
            await member2.save();

            // Did not answer the question
            const member3 = await new MemberFactory({}).create();

            const group = await new GroupFactory({ organization, period }).create();

            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                            accessRights: [],
                        }),
                    ],
                ]),
            );

            resources.set(
                PermissionsResourceType.RecordCategories,
                new Map([
                    [
                        recordCategory.id,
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
            await new RegistrationFactory({ member: member3, group }).create();

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
                        },
                        details: {
                            recordAnswers: {
                                [record.id]: {
                                    // Same filter as the date filter in the UI builds for 'equals'
                                    $and: [
                                        {
                                            dateValue: {
                                                $gte: new Date(2023, 5, 10),
                                            },
                                        },
                                        {
                                            dateValue: {
                                                $lte: new Date(2023, 5, 10, 23, 59, 59, 999),
                                            },
                                        },
                                    ],
                                },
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
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
            ]);
        });

        test('[REGRESSION] A user with minimal access can also view platform record answers in platform scope', async () => {
            /**
             * When fetching members via the admin api, without organization scope, we need to calculate which records to return and which not.
             * This test makes sure we check all registrations of the member to know whether we can return a platform record cateogry answer.
             */
            const role = PermissionRoleDetailed.create({
                name: 'Stamhoofd verantwoordelijke',
                level: PermissionLevel.None,
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const recordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            // Add a record category the admin does not have access to
            const controlRecordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            await initPlatformRecordCategory({ recordCategory });
            await initPlatformRecordCategory({ recordCategory: controlRecordCategory });
            const record = recordCategory.records[0];
            const controlRecord = controlRecordCategory.records[0];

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
            const group = await new GroupFactory({ organization, period }).create();

            // Make sure member1 has answered the question
            const answer = RecordTextAnswer.create({ settings: record });
            answer.value = 'This has been answered';
            member1.details.recordAnswers.set(record.id, answer);

            const controlAnswer = RecordTextAnswer.create({ settings: controlRecord });
            controlAnswer.value = 'This should be invisible';
            member1.details.recordAnswers.set(controlRecord.id, controlAnswer);
            await member1.save();

            // Give read permission to the group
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

            // Give permission to read the record category
            resources.set(
                PermissionsResourceType.RecordCategories,
                new Map([
                    [
                        recordCategory.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            await user.save();

            // Register the memebr for group
            await new RegistrationFactory({ member: member1, group }).create();

            // Try to request all members
            const request = Request.get({
                path: baseUrl,
                query: new LimitedFilteredRequest({
                    limit: 10,
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
                        },
                    },
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            // Response only includes members registered in a membership group, not the event group
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.members).toHaveLength(1);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
            ]);

            const returnedMember = response.body.results.members[0];

            // Check only one record answer returned
            expect(returnedMember.details.recordAnswers.size).toEqual(1);

            expect(returnedMember.details.recordAnswers.get(record.id)).toMatchObject({
                value: 'This has been answered',
                settings: expect.objectContaining({
                    id: record.id,
                }),
            });
        });

        test('[REGRESSION] A user with full access to a single organization can also view platform record answers in platform scope', async () => {
            /**
             * When fetching members via the admin api, without organization scope, we need to calculate which records to return and which not.
             * This test makes sure we check all registrations of the member to know whether we can return a platform record cateogry answer.
             */
            const role = PermissionRoleDetailed.create({
                name: 'Stamhoofd verantwoordelijke',
                level: PermissionLevel.Full,
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();

            const recordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            // Add a record category the admin does not have access to
            const controlRecordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            await initPlatformRecordCategory({ recordCategory });
            await initPlatformRecordCategory({ recordCategory: controlRecordCategory });
            const record = recordCategory.records[0];
            const controlRecord = controlRecordCategory.records[0];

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
            const group = await new GroupFactory({ organization, period }).create();

            // Make sure member1 has answered the question
            const answer = RecordTextAnswer.create({ settings: record });
            answer.value = 'This has been answered';
            member1.details.recordAnswers.set(record.id, answer);

            const controlAnswer = RecordTextAnswer.create({ settings: controlRecord });
            controlAnswer.value = 'This should be invisible';
            member1.details.recordAnswers.set(controlRecord.id, controlAnswer);
            await member1.save();

            // Register the memebr for group
            await new RegistrationFactory({ member: member1, group }).create();

            // Try to request all members
            const request = Request.get({
                path: baseUrl,
                query: new LimitedFilteredRequest({
                    limit: 10,
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: group.id,
                            },
                        },
                    },
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            // Response only includes members registered in a membership group, not the event group
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.members).toHaveLength(1);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
            ]);

            const returnedMember = response.body.results.members[0];

            // Check only one record answer returned
            expect(returnedMember.details.recordAnswers.size).toEqual(2);
        });

        test('[REGRESSION] A user with full access to a single organization cannot view platform record answers in platform scope of member of different organization', async () => {
            /**
             * Case:
             * - organization1 gives read access to the member, not the record category
             * - organization2 gives read access to the member and record category
             *
             * member is registered at organization1, and at organization2 (but in a group the user does not have access to)
             * -> cannot see answer
             */
            const resources = new Map();
            const resources2 = new Map();

            const organization = await new OrganizationFactory({ period, roles: [] }).create();
            const organization2 = await new OrganizationFactory({ period, roles: [] }).create();

            const recordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            // Add a record category the admin does not have access to
            const controlRecordCategory = await new RecordCategoryFactory({
                records: [
                    {
                        type: RecordType.Text,
                    },
                ],
            }).create();

            await initPlatformRecordCategory({ recordCategory });
            await initPlatformRecordCategory({ recordCategory: controlRecordCategory });
            const record = recordCategory.records[0];
            const controlRecord = controlRecordCategory.records[0];

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member1 = await new MemberFactory({}).create();
            const controlMember = await new MemberFactory({}).create();
            const group = await new GroupFactory({ organization, period }).create();
            const unauthorizedGroup = await new GroupFactory({ organization, period }).create();
            const controlGroup = await new GroupFactory({
                organization: organization2,
                period,
            }).create();

            // Make sure member1 has answered the question
            const answer = RecordTextAnswer.create({ settings: record });
            answer.value = 'This has been answered';
            member1.details.recordAnswers.set(record.id, answer);

            const controlAnswer = RecordTextAnswer.create({ settings: controlRecord });
            controlAnswer.value = 'This should be invisible';
            member1.details.recordAnswers.set(controlRecord.id, controlAnswer);
            await member1.save();

            // Make sure member1 has answered the question
            const controlMemberAnswer = RecordTextAnswer.create({ settings: record });
            controlMemberAnswer.value = 'This has been answered control';
            controlMember.details.recordAnswers.set(record.id, controlMemberAnswer);

            const controlMemberControlAnswer = RecordTextAnswer.create({ settings: controlRecord });
            controlMemberControlAnswer.value = 'This should be invisible';
            controlMember.details.recordAnswers.set(controlRecord.id, controlMemberControlAnswer);
            await controlMember.save();

            // Give read permission to the group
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

            // Do not give permission to read the record category

            // Give read permission to the control group
            resources2.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        controlGroup.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            // Give permission to read the record category
            resources2.set(
                PermissionsResourceType.RecordCategories,
                new Map([
                    [
                        recordCategory.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            // Add permission for organization2
            user.permissions!.organizationPermissions.set(
                organization2.id,
                Permissions.create({
                    level: PermissionLevel.None,
                    resources: resources2,
                }),
            );
            await user.save();

            // Register the memebr for group
            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member1, group: unauthorizedGroup }).create();
            await new RegistrationFactory({ member: controlMember, group: controlGroup }).create();

            // Try to request all members
            const request = Request.get({
                path: baseUrl,
                query: new LimitedFilteredRequest({
                    limit: 10,
                    filter: {
                        registrations: {
                            $elemMatch: {
                                groupId: {
                                    $in: [group.id, controlGroup.id],
                                },
                            },
                        },
                    },
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            // Response only includes members registered in a membership group, not the event group
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.members).toHaveLength(2);
            // Check ids are matching without depending on ordering using jest extended
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member1.id }),
                expect.objectContaining({ id: controlMember.id }),
            ]);

            const returnedMember = response.body.results.members.find((m) => m.id === member1.id)!;
            const returnedControlMember = response.body.results.members.find(
                (m) => m.id === controlMember.id,
            )!;

            expect(returnedMember).toBeDefined();
            expect(returnedControlMember).toBeDefined();

            // Check only one record answer returned
            expect(returnedMember.details.recordAnswers.size).toEqual(0);
            expect(returnedControlMember.details.recordAnswers.size).toEqual(1);

            expect(returnedControlMember.details.recordAnswers.get(record.id)).toMatchObject({
                value: 'This has been answered control',
                settings: expect.objectContaining({
                    id: record.id,
                }),
            });
        });
    });

    // Returned registrations in the members
    describe('Filtering registrations', () => {
        test('[REGRESSION] Deactivated registrations are returned when having access to that group', async () => {
            /**
             * Note: a deactivated registration doesn't give an admin access to a member, so we need an
             * extra registration so the admin does have acess to the member and can fetch it.
             * Next, we add two deactivated registrations: one for a group we have access to, one without. We should only see the one with access of course.
             */

            const role = PermissionRoleDetailed.create({
                name: 'Stamhoofd verantwoordelijke',
                level: PermissionLevel.None,
                accessRights: [],
            });

            const resources = new Map();

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();
            const member = await new MemberFactory({}).create();

            // Group we have access for, but with an active registration
            const accessGroup = await new GroupFactory({
                organization,
                period,
            }).create();

            // Deactivated, with access
            const deactivatedGroup = await new GroupFactory({
                organization,
                period,
            }).create();

            // Deactivated, without access
            const deactivatedControlGroup = await new GroupFactory({
                organization,
                period,
            }).create();

            // Create 3 registrations with each group
            const accessRegistration = await new RegistrationFactory({
                group: accessGroup,
                member,
            }).create();

            const deactivatedRegistration = await new RegistrationFactory({
                group: deactivatedGroup,
                member,
                deactivatedAt: new Date(),
            }).create();

            // deactivatedControlRegistration
            await new RegistrationFactory({
                group: deactivatedControlGroup,
                member,
                deactivatedAt: new Date(),
            }).create();

            // Give read permission to the group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        accessGroup.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                    [
                        deactivatedGroup.id, // not for the control group
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
            }).create();

            const token = await SessionService.createSession(user);

            // Try to request all members at organization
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
            expect(response.body.results.members).toHaveLength(1);
            expect(response.body.results.members).toIncludeSameMembers([
                expect.objectContaining({ id: member.id }),
            ]);

            const returnedMember = response.body.results.members[0];

            // Check only one record answer returned
            expect(returnedMember.registrations.length).toEqual(2);

            expect(returnedMember.registrations).toIncludeSameMembers([
                expect.objectContaining({ id: accessRegistration.id, deactivatedAt: null }),
                expect.objectContaining({
                    id: deactivatedRegistration.id,
                    deactivatedAt: deactivatedRegistration.deactivatedAt,
                }),
            ]);
        });
    });

    describe('Sorting', () => {
        /**
         * Requests every page by following the 'next' request the endpoint returns, exactly like the frontend does.
         * That next request is built from the sorter's getValue, so this covers the full sort + pagination flow:
         * getValue -> page filter -> encoded in the query -> decoded -> compiled back to SQL.
         *
         * Returns the ids of all members across all pages, in the order they were received.
         */
        async function fetchAllPages({
            host,
            token,
            sort,
            limit,
            filter,
            search,
        }: {
            host: string;
            token: Token;
            sort: SortList;
            limit: number;
            filter?: StamhoofdFilter;
            search?: string;
        }) {
            const ids: string[] = [];
            let query: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
                sort,
                limit,
                filter,
                search,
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

                ids.push(...response.body.results.members.map((m) => m.id));
                query = response.body.next;
                pages += 1;

                if (pages > 110) {
                    throw new Error('Pagination did not terminate');
                }
            }

            return ids;
        }

        test.each([SortItemDirection.ASC, SortItemDirection.DESC])(
            'Paginates tracked birth years %s with ascending names and tied ids',
            async (order) => {
                const organization = await new OrganizationFactory({ period }).create();
                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                const token = await SessionService.createSession(user);
                const group = await new GroupFactory({ organization, period }).create();
                const january = new Date('2014-12-31T23:00:00Z');
                async function add(
                    firstName: string,
                    birthDay: Date | null,
                    trackingYear: number | null,
                ) {
                    const member = await new MemberFactory({
                        details: MemberDetails.create({
                            firstName,
                            lastName: 'Test',
                            birthDay,
                            trackingYear,
                        }),
                    }).create();
                    await new RegistrationFactory({ member, group }).create();
                    return member.id;
                }

                const zero = await add('B', january, 0);
                const unknown = await add('C', null, null);
                const missing = await add('D', null, 0);
                const tracked = await add('E', january, 2014);
                const first = await add('A', null, 2015);
                const tied = await add('B', january, null);
                const ties = [zero, tied].sort();
                const ids = await fetchAllPages({
                    host: organization.getApiHost(),
                    token,
                    sort: [
                        { key: 'birthYear', order },
                        { key: 'firstName', order: SortItemDirection.ASC },
                        { key: 'lastName', order: SortItemDirection.ASC },
                    ],
                    limit: 1,
                });

                expect(ids).toEqual(
                    order === SortItemDirection.ASC
                        ? [unknown, missing, tracked, first, ...ties]
                        : [first, ...ties.reverse(), tracked, unknown, missing],
                );
            },
        );

        describe('lastRegisteredAt', () => {
            // Deliberately not in chronological order, so a passing test cannot be explained by insertion order
            const january = new Date(Date.UTC(2023, 0, 10, 8, 30, 0));
            const february = new Date(Date.UTC(2023, 1, 1, 0, 0, 0));
            const march = new Date(Date.UTC(2023, 2, 5, 12, 0, 0));
            const may = new Date(Date.UTC(2023, 4, 15, 16, 45, 0));
            const june = new Date(Date.UTC(2023, 5, 20, 22, 15, 0));

            /**
             * Creates one member per passed value, all registered in the same group of a new organization,
             * and returns an admin with full access to that organization.
             */
            async function setupMembers(lastRegisteredAtValues: (Date | null)[]) {
                const organization = await new OrganizationFactory({ period }).create();

                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.Full,
                    }),
                }).create();

                const token = await SessionService.createSession(user);
                const group = await new GroupFactory({ organization, period }).create();

                const members: MemberWithUsersRegistrationsAndGroups[] = [];

                for (const lastRegisteredAt of lastRegisteredAtValues) {
                    const member = await new MemberFactory({}).create();
                    await new RegistrationFactory({ member, group }).create();

                    // The registration factory does not maintain lastRegisteredAt (only RegistrationService does),
                    // so we set it explicitly to get deterministic values - including legacy members that never got one.
                    member.lastRegisteredAt = lastRegisteredAt;
                    await member.save();

                    members.push(member);
                }

                return { host: organization.getApiHost(), token, members };
            }

            test('Members are sorted by lastRegisteredAt ascending across all pages', async () => {
                const { host, token, members } = await setupMembers([
                    march,
                    january,
                    june,
                    february,
                    may,
                ]);
                const [marchMember, januaryMember, juneMember, februaryMember, mayMember] = members;

                // A limit lower than the total forces the endpoint to build a next page filter from getValue
                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [{ key: 'lastRegisteredAt', order: SortItemDirection.ASC }],
                    limit: 2,
                });

                expect(ids).toEqual([
                    januaryMember.id,
                    februaryMember.id,
                    marchMember.id,
                    mayMember.id,
                    juneMember.id,
                ]);
            });

            test('Members are sorted by lastRegisteredAt descending across all pages', async () => {
                const { host, token, members } = await setupMembers([
                    march,
                    january,
                    june,
                    february,
                    may,
                ]);
                const [marchMember, januaryMember, juneMember, februaryMember, mayMember] = members;

                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [{ key: 'lastRegisteredAt', order: SortItemDirection.DESC }],
                    limit: 2,
                });

                expect(ids).toEqual([
                    juneMember.id,
                    mayMember.id,
                    marchMember.id,
                    februaryMember.id,
                    januaryMember.id,
                ]);
            });

            test('Members without a lastRegisteredAt are sorted first when ascending', async () => {
                const { host, token, members } = await setupMembers([march, null, january]);
                const [marchMember, neverRegisteredMember, januaryMember] = members;

                // A limit of 1 puts the page boundary right after the member without a lastRegisteredAt,
                // so the next page filter is built from a null value.
                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [{ key: 'lastRegisteredAt', order: SortItemDirection.ASC }],
                    limit: 1,
                });

                expect(ids).toEqual([neverRegisteredMember.id, januaryMember.id, marchMember.id]);
            });

            test('Members without a lastRegisteredAt are sorted last when descending', async () => {
                const { host, token, members } = await setupMembers([march, null, january]);
                const [marchMember, neverRegisteredMember, januaryMember] = members;

                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [{ key: 'lastRegisteredAt', order: SortItemDirection.DESC }],
                    limit: 1,
                });

                expect(ids).toEqual([marchMember.id, januaryMember.id, neverRegisteredMember.id]);
            });

            test('The next page filter compares lastRegisteredAt as a UTC datetime string', async () => {
                const { host, token, members } = await setupMembers([january, february]);
                const [januaryMember] = members;

                const request = Request.get({
                    path: baseUrl,
                    host,
                    query: new LimitedFilteredRequest({
                        sort: [{ key: 'lastRegisteredAt', order: SortItemDirection.ASC }],
                        limit: 1,
                    }),
                    headers: {
                        authorization: 'Bearer ' + token.accessToken,
                    },
                });

                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);
                expect(response.body.results.members).toHaveLength(1);

                // The value has to be formatted in UTC, because that is how MySQL stores the datetime column.
                // Comparing against a raw Date or a localized string would shift the page boundary.
                expect(response.body.next?.pageFilter).toMatchObject({
                    $or: [
                        { lastRegisteredAt: { $gt: '2023-01-10 08:30:00' } },
                        {
                            $and: [
                                { lastRegisteredAt: '2023-01-10 08:30:00' },
                                { id: { $gt: januaryMember.id } },
                            ],
                        },
                    ],
                });
            });

            test('Members are sorted by createdAt across all pages, even if they never registered', async () => {
                const { host, token, members } = await setupMembers([null, null, null]);
                const [first, second, third] = members;

                // createdAt keeps an explicitly set value on save
                first.createdAt = march;
                second.createdAt = january;
                third.createdAt = february;

                await first.save();
                await second.save();
                await third.save();

                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [{ key: 'createdAt', order: SortItemDirection.ASC }],
                    limit: 1,
                });

                expect(ids).toEqual([second.id, third.id, first.id]);
            });
        });

        describe('memberCachedBalance.amountOpen', () => {
            /**
             * Creates one member per passed value, all registered in the same group of a new organization,
             * and returns an admin with full access to that organization.
             */
            async function setupMembers(
                outstandingBalances: (number | null)[],
                options: { firstName?: string } = {},
            ) {
                const organization = await new OrganizationFactory({ period }).create();

                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.Full,
                    }),
                }).create();

                const token = await SessionService.createSession(user);
                const group = await new GroupFactory({ organization, period }).create();

                const members: MemberWithUsersRegistrationsAndGroups[] = [];

                for (const outstandingBalance of outstandingBalances) {
                    const member = await new MemberFactory({
                        firstName: options.firstName,
                    }).create();
                    await new RegistrationFactory({ member, group }).create();

                    if (outstandingBalance !== null) {
                        const balance = new CachedBalance();
                        balance.amountOpen = outstandingBalance;
                        balance.objectId = member.id;
                        balance.objectType = ReceivableBalanceType.member;
                        balance.organizationId = organization.id;
                        await balance.save();
                    }

                    members.push(member);
                }

                return { host: organization.getApiHost(), token, members, organization, group };
            }

            test('Members are sorted by memberCachedBalance.amountOpen ascending across all pages', async () => {
                const { host, token, members } = await setupMembers([30, 5, 7, 0, 15, 45, -20]);
                const [member30, member5, member7, member0, member15, member45, memberMinus20] =
                    members;

                // A limit lower than the total forces the endpoint to build a next page filter from getValue
                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [{ key: 'memberCachedBalance.amountOpen', order: SortItemDirection.ASC }],
                    limit: 2,
                });

                expect(ids).toEqual([
                    memberMinus20.id,
                    member0.id,
                    member5.id,
                    member7.id,
                    member15.id,
                    member30.id,
                    member45.id,
                ]);
            });

            test('Members are sorted by memberCachedBalance.amountOpen descending across all pages', async () => {
                const { host, token, members } = await setupMembers([30, 5, 7, 0, 15, 45, -20]);
                const [member30, member5, member7, member0, member15, member45, memberMinus20] =
                    members;

                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [
                        { key: 'memberCachedBalance.amountOpen', order: SortItemDirection.DESC },
                    ],
                    limit: 2,
                });

                expect(ids).toEqual([
                    member45.id,
                    member30.id,
                    member15.id,
                    member7.id,
                    member5.id,
                    member0.id,
                    memberMinus20.id,
                ]);
            });

            test('Members without a memberCachedBalance.amountOpen are sorted first when ascending', async () => {
                const { host, token, members } = await setupMembers([30, 5, null, 9, 15, 45]);
                const [member30, member5, memberNull, member9, member15, member45] = members;

                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [{ key: 'memberCachedBalance.amountOpen', order: SortItemDirection.ASC }],
                    limit: 1,
                });

                expect(ids).toHaveLength(6);
                expect(ids).toEqual([
                    memberNull.id,
                    member5.id,
                    member9.id,
                    member15.id,
                    member30.id,
                    member45.id,
                ]);
            });

            test('Members without a memberCachedBalance.amountOpen are sorted last when descending', async () => {
                const { host, token, members } = await setupMembers([30, 5, null, 9, 15, 45]);
                const [member30, member5, memberNull, member9, member15, member45] = members;

                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [
                        { key: 'memberCachedBalance.amountOpen', order: SortItemDirection.DESC },
                    ],
                    limit: 10,
                });

                expect(ids).toHaveLength(6);
                expect(ids).toEqual([
                    member45.id,
                    member30.id,
                    member15.id,
                    member9.id,
                    member5.id,
                    memberNull.id,
                ]);
            });

            test('The next page filter is the correct filter', async () => {
                const { host, token, members } = await setupMembers([0]);
                const [member0] = members;

                const request = Request.get({
                    path: baseUrl,
                    host,
                    query: new LimitedFilteredRequest({
                        sort: [
                            { key: 'memberCachedBalance.amountOpen', order: SortItemDirection.ASC },
                        ],
                        limit: 1,
                    }),
                    headers: {
                        authorization: 'Bearer ' + token.accessToken,
                    },
                });

                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);
                expect(response.body.results.members).toHaveLength(1);

                expect(response.body.next?.pageFilter).toMatchObject({
                    $or: [
                        { 'memberCachedBalance.amountOpen': { $gt: 0 } },
                        {
                            $and: [
                                { 'memberCachedBalance.amountOpen': 0 },
                                { id: { $gt: member0.id } },
                            ],
                        },
                    ],
                });
            });

            test('Balances at other organizations are ignored and do not duplicate members', async () => {
                const { host, token, members } = await setupMembers([30, 5, 7, 0, 15, 45]);
                const [member30, member5, member7, member0, member15, member45] = members;
                const otherOrganization = await new OrganizationFactory({ period }).create();

                for (const member of [member0, member45, member15]) {
                    const balance = new CachedBalance();
                    balance.amountOpen = 15;
                    balance.objectId = member.id;
                    balance.objectType = ReceivableBalanceType.member;
                    balance.organizationId = otherOrganization.id;

                    await balance.save();
                }

                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [{ key: 'memberCachedBalance.amountOpen', order: SortItemDirection.ASC }],
                    limit: 2,
                });

                expect(ids).toHaveLength(6);
                expect(ids).toEqual([
                    member0.id,
                    member5.id,
                    member7.id,
                    member15.id,
                    member30.id,
                    member45.id,
                ]);
            });

            test.each([
                [null, SortItemDirection.ASC],
                [null, SortItemDirection.DESC],
                [10, SortItemDirection.ASC],
                [10, SortItemDirection.DESC],
            ])(
                'Sorting on same memberCachedBalance.amountOpen (%s) sorts on id instead: %s',
                async (cachedBalance, sortDirection) => {
                    const cachedBalanceArray = new Array(100).fill(cachedBalance);
                    const { host, token, members } = await setupMembers(cachedBalanceArray);

                    const ids = await fetchAllPages({
                        host,
                        token,
                        sort: [{ key: 'memberCachedBalance.amountOpen', order: sortDirection }],
                        limit: 1,
                    });

                    const sortedIds = members.map((m) => m.id).sort();

                    expect(ids).toHaveLength(100);
                    expect(ids).toEqual(
                        sortDirection === SortItemDirection.ASC ? sortedIds : sortedIds.reverse(),
                    );
                },
            );

            async function createUserWithoutFinancialAccess(organization: Organization) {
                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.Write,
                    }),
                }).create();

                return await SessionService.createSession(user);
            }

            test('Sorting on memberCachedBalance.amountOpen throws if no financial access', async () => {
                const { host, organization } = await setupMembers([30, 5]);
                const token = await createUserWithoutFinancialAccess(organization);

                const request = Request.get({
                    path: baseUrl,
                    host,
                    query: new LimitedFilteredRequest({
                        sort: [
                            { key: 'memberCachedBalance.amountOpen', order: SortItemDirection.ASC },
                        ],
                        limit: 2,
                    }),
                    headers: {
                        authorization: 'Bearer ' + token.accessToken,
                    },
                });

                await expect(testServer.test(endpoint, request)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
            });

            test('Filtering on memberCachedBalance.amountOpen throws if no financial access', async () => {
                const { host, organization } = await setupMembers([30, 5]);
                const token = await createUserWithoutFinancialAccess(organization);

                const request = Request.get({
                    path: baseUrl,
                    host,
                    query: new LimitedFilteredRequest({
                        filter: { memberCachedBalance: { amountOpen: { $gt: 10 } } },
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

            test('Members can be filtered and counted on memberCachedBalance.amountOpen', async () => {
                const { host, token, members } = await setupMembers([30, null, 7, 0, 15]);
                const [member30, memberNull, member7, member0, member15] = members;
                const headers = { authorization: 'Bearer ' + token.accessToken };
                const filter = { memberCachedBalance: { amountOpen: { $gte: 7 } } };

                const response = await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        host,
                        query: new LimitedFilteredRequest({ filter, limit: 10 }),
                        headers,
                    }),
                );
                expect(response.status).toBe(200);
                expect(response.body.results.members.map((m) => m.id)).toIncludeSameMembers([
                    member30.id,
                    member7.id,
                    member15.id,
                ]);

                const countResponse = await testServer.test(
                    new GetMembersCountEndpoint(),
                    Request.get({
                        path: `${baseUrl}/count`,
                        host,
                        query: new CountFilteredRequest({ filter }),
                        headers,
                    }),
                );
                expect(countResponse.body.count).toBe(3);

                // Members without a balance row count as 0
                const zeroResponse = await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        host,
                        query: new LimitedFilteredRequest({
                            filter: { memberCachedBalance: { amountOpen: 0 } },
                            limit: 10,
                        }),
                        headers,
                    }),
                );
                expect(zeroResponse.body.results.members.map((m) => m.id)).toIncludeSameMembers([
                    memberNull.id,
                    member0.id,
                ]);
            });

            test('Members can be filtered on the balances of their registrations', async () => {
                const { host, token, members, organization, group } = await setupMembers([
                    30,
                    null,
                    7,
                    0,
                ]);
                const [member30, memberNull, member7] = members;

                const registration = await new RegistrationFactory({
                    member: memberNull,
                    group,
                }).create();
                const balance = new CachedBalance();
                balance.amountOpen = 10;
                balance.objectId = registration.id;
                balance.objectType = ReceivableBalanceType.registration;
                balance.organizationId = organization.id;
                await balance.save();

                const fetchFiltered = async (filter: StamhoofdFilter) =>
                    await fetchAllPages({
                        host,
                        token,
                        filter: { registrations: { $elemMatch: filter } },
                        sort: [
                            { key: 'memberCachedBalance.amountOpen', order: SortItemDirection.ASC },
                        ],
                        limit: 1,
                    });

                expect(
                    await fetchFiltered({ memberCachedBalance: { amountOpen: { $gte: 7 } } }),
                ).toEqual([member7.id, member30.id]);
                expect(
                    await fetchFiltered({ registrationCachedBalance: { toPay: { $gt: 0 } } }),
                ).toEqual([memberNull.id]);
            });

            test('Filtering and sorting on memberCachedBalance.amountOpen can be combined', async () => {
                const { host, token, members } = await setupMembers([30, null, 7, 0, 15, 45]);
                const [member30, , member7, , member15, member45] = members;

                const ids = await fetchAllPages({
                    host,
                    token,
                    filter: { memberCachedBalance: { amountOpen: { $gte: 7 } } },
                    sort: [
                        { key: 'memberCachedBalance.amountOpen', order: SortItemDirection.DESC },
                    ],
                    limit: 2,
                });

                expect(ids).toEqual([member45.id, member30.id, member15.id, member7.id]);
            });

            test('Searching and sorting on memberCachedBalance.amountOpen can be combined', async () => {
                const firstName = 'Searchable' + Math.random().toString(36).slice(2);
                const { host, token, members, organization, group } = await setupMembers(
                    [30, null, 7],
                    { firstName },
                );
                const [member30, memberNull, member7] = members;

                // Same organization, different name: must be excluded by the search
                const otherMember = await new MemberFactory({ firstName: 'Unsearchable' }).create();
                await new RegistrationFactory({ member: otherMember, group }).create();
                const balance = new CachedBalance();
                balance.amountOpen = 10;
                balance.objectId = otherMember.id;
                balance.objectType = ReceivableBalanceType.member;
                balance.organizationId = organization.id;
                await balance.save();

                const ids = await fetchAllPages({
                    host,
                    token,
                    search: firstName,
                    sort: [{ key: 'memberCachedBalance.amountOpen', order: SortItemDirection.ASC }],
                    limit: 2,
                });

                expect(ids).toEqual([memberNull.id, member7.id, member30.id]);
            });

            test('A group-scoped admin with financial access can sort on memberCachedBalance.amountOpen', async () => {
                const { host, members, organization, group } = await setupMembers([30, 5, 7]);
                const [member30, member5, member7] = members;

                const role = PermissionRoleDetailed.create({
                    name: 'Group admin',
                    accessRights: [AccessRight.MemberReadFinancialData],
                });
                organization.privateMeta.roles.push(role);
                await organization.save();

                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.None,
                        roles: [role],
                        resources: new Map([
                            [
                                PermissionsResourceType.Groups,
                                new Map([
                                    [
                                        group.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Read }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();
                const token = await SessionService.createSession(user);

                const ids = await fetchAllPages({
                    host,
                    token,
                    sort: [
                        { key: 'memberCachedBalance.amountOpen', order: SortItemDirection.DESC },
                    ],
                    limit: 2,
                });

                expect(ids).toEqual([member30.id, member7.id, member5.id]);
            });

            test('memberCachedBalance.amountOpen is not available without an organization scope', async () => {
                await setupMembers([30]);
                const platformAdmin = await new UserFactory({
                    globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                const token = await SessionService.createSession(platformAdmin);

                const request = Request.get({
                    path: baseUrl,
                    host: 'platform.stamhoofd.app',
                    query: new LimitedFilteredRequest({
                        sort: [
                            { key: 'memberCachedBalance.amountOpen', order: SortItemDirection.ASC },
                        ],
                        limit: 2,
                    }),
                    headers: {
                        authorization: 'Bearer ' + token.accessToken,
                    },
                });

                await expect(testServer.test(endpoint, request)).rejects.toThrow(
                    expect.objectContaining({
                        code: 'invalid_sort',
                        human: 'Sorteren op dit veld is hier niet mogelijk',
                    }),
                );
            });
        });
    });

    describe('Filtering on the organization of registrations and responsibilities', () => {
        const platformHost = 'platform.stamhoofd.app';
        const fullPermissions = () => Permissions.create({ level: PermissionLevel.Full });

        const relationFilters: Record<string, StamhoofdFilter> = {
            members: { $elemMatch: { name: { $contains: 'a' } } },
            admins: { $elemMatch: { email: { $contains: '@' } } },
            companies: { $elemMatch: { name: { $contains: 'a' } } },
            packages: { $elemMatch: { type: STPackageType.Members } },
            documentTemplates: { $elemMatch: { year: 2023 } },
            setupSteps: { $elemMatch: { periodId: 'none' } },
            recordCategoryName: { $contains: 'a' },
        };

        const registrationOrganizationFilter = (organizationFilter: StamhoofdFilter) => ({
            registrations: { $elemMatch: { organization: organizationFilter } },
        });

        async function fetchMemberIds(user: User, host: string, filter: StamhoofdFilter) {
            const token = await SessionService.createSession(user);
            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host,
                    query: new LimitedFilteredRequest({ filter, limit: 10 }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                }),
            );
            return response.body.results.members.map((m) => m.id);
        }

        test('Organization admins cannot filter on relations of the organization', async () => {
            const organization = await new OrganizationFactory({ period }).create();
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, organization }).create();
            const organizationAdmin = await new UserFactory({
                organization,
                permissions: fullPermissions(),
            }).create();
            const host = organization.getApiHost();

            expect(
                await fetchMemberIds(
                    organizationAdmin,
                    host,
                    registrationOrganizationFilter({ name: organization.name }),
                ),
            ).toEqual([member.id]);

            for (const [key, filter] of Object.entries(relationFilters)) {
                await expect(
                    fetchMemberIds(
                        organizationAdmin,
                        host,
                        registrationOrganizationFilter({ [key]: filter }),
                    ),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
            }

            await expect(
                fetchMemberIds(organizationAdmin, host, {
                    responsibilities: {
                        $elemMatch: { organization: { admins: relationFilters.admins } },
                    },
                }),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
        });

        test('Platform admins can filter on relations of the organization', async () => {
            const organization = await new OrganizationFactory({
                period,
                packages: [STPackageBundle.Members],
            }).create();
            const otherOrganization = await new OrganizationFactory({ period }).create();
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, organization }).create();
            await new MemberResponsibilityRecordFactory({
                member,
                organizationId: organization.id,
            }).create();
            const otherMember = await new MemberFactory({
                firstName: 'Other ' + otherOrganization.id,
            }).create();
            await new RegistrationFactory({
                member: otherMember,
                organization: otherOrganization,
            }).create();
            await new MemberResponsibilityRecordFactory({
                member: otherMember,
                organizationId: otherOrganization.id,
            }).create();

            const platformAdmin = await new UserFactory({
                globalPermissions: fullPermissions(),
            }).create();
            const bothMembers = { $in: [member.id, otherMember.id] };

            // Emailing organizations from the admin portal filters members on the organization of their responsibility
            expect(
                await fetchMemberIds(platformAdmin, platformHost, {
                    id: bothMembers,
                    responsibilities: {
                        $elemMatch: {
                            endDate: null,
                            organization: { packages: relationFilters.packages },
                        },
                    },
                }),
            ).toEqual([member.id]);

            expect(
                await fetchMemberIds(platformAdmin, platformHost, {
                    id: bothMembers,
                    ...registrationOrganizationFilter({ packages: relationFilters.packages }),
                }),
            ).toEqual([member.id]);

            expect(
                await fetchMemberIds(platformAdmin, platformHost, {
                    id: bothMembers,
                    ...registrationOrganizationFilter({
                        members: { $elemMatch: { firstName: otherMember.firstName } },
                    }),
                }),
            ).toEqual([otherMember.id]);

            for (const [key, filter] of Object.entries(relationFilters)) {
                await fetchMemberIds(
                    platformAdmin,
                    platformHost,
                    registrationOrganizationFilter({ [key]: filter }),
                );
            }
        });

        test('Tag-limited platform admins only match organizations with an accessible tag', async () => {
            const tag = await new OrganizationTagFactory({}).create();
            // With a single tag in the platform, access to that tag equals access to all organizations
            await new OrganizationTagFactory({}).create();

            const taggedOrganization = await new OrganizationFactory({
                period,
                tags: [tag.id],
            }).create();
            const otherOrganization = await new OrganizationFactory({ period }).create();
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, organization: taggedOrganization }).create();
            await new RegistrationFactory({ member, organization: otherOrganization }).create();
            const taggedMember = await new MemberFactory({
                firstName: 'Tagged ' + tag.id,
            }).create();
            await new RegistrationFactory({
                member: taggedMember,
                organization: taggedOrganization,
            }).create();
            const otherMember = await new MemberFactory({ firstName: 'Other ' + tag.id }).create();
            await new RegistrationFactory({
                member: otherMember,
                organization: otherOrganization,
            }).create();

            const platformAdmin = await new UserFactory({
                globalPermissions: fullPermissions(),
            }).create();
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

            // Filter the member on another member of the organization of one of their registrations
            const fellowMemberFilter = (firstName: string): StamhoofdFilter => ({
                id: member.id,
                ...registrationOrganizationFilter({ members: { $elemMatch: { firstName } } }),
            });

            expect(
                await fetchMemberIds(
                    platformAdmin,
                    platformHost,
                    fellowMemberFilter(otherMember.firstName),
                ),
            ).toEqual([member.id]);
            expect(
                await fetchMemberIds(
                    tagAdmin,
                    platformHost,
                    fellowMemberFilter(taggedMember.firstName),
                ),
            ).toEqual([member.id]);
            expect(
                await fetchMemberIds(
                    tagAdmin,
                    platformHost,
                    fellowMemberFilter(otherMember.firstName),
                ),
            ).toEqual([]);
        });
    });

    describe('Platform membership financial data', () => {
        const membershipPrice = 3000;
        const membershipPriceWithoutDiscount = 4000;
        const membershipFreeAmount = 500;

        /**
         * Registers a member in a new organization and gives them a platform membership with a price,
         * together with a user whose role only carries the passed access rights.
         */
        async function setupMemberWithMembership(accessRights: AccessRight[]) {
            const role = PermissionRoleDetailed.create({
                name: 'Test Role',
                accessRights,
            });

            const organization = await new OrganizationFactory({ period, roles: [role] }).create();
            const group = await new GroupFactory({ organization, period }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    group.id,
                                    ResourcePermissions.create({
                                        level: PermissionLevel.Read,
                                        accessRights,
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, group }).create();

            const membership = new MemberPlatformMembership();
            membership.memberId = member.id;
            membership.membershipTypeId = uuidv4();
            membership.organizationId = organization.id;
            membership.periodId = period.id;
            membership.startDate = period.startDate;
            membership.endDate = period.endDate;
            membership.price = membershipPrice;
            membership.priceWithoutDiscount = membershipPriceWithoutDiscount;
            membership.freeAmount = membershipFreeAmount;
            await membership.save();

            return { organization, member, membership, token };
        }

        async function fetchMember({
            organization,
            token,
            memberId,
        }: {
            organization: Organization;
            token: Token;
            memberId: string;
        }) {
            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        id: memberId,
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.members).toHaveLength(1);

            return response.body.results.members[0];
        }

        test('A user without MemberReadFinancialData cannot filter members on the price of a platform membership', async () => {
            const { organization, token } = await setupMemberWithMembership([]);

            const filterOnPrice = async (filter: StamhoofdFilter) => {
                const request = Request.get({
                    path: baseUrl,
                    host: organization.getApiHost(),
                    query: new LimitedFilteredRequest({
                        filter: { platformMemberships: { $elemMatch: filter } },
                        limit: 10,
                    }),
                    headers: {
                        authorization: 'Bearer ' + token.accessToken,
                    },
                });

                return await testServer.test(endpoint, request);
            };

            await expect(filterOnPrice({ price: { $eq: membershipPrice } })).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
            await expect(
                filterOnPrice({ priceWithoutDiscount: { $gt: membershipPrice - 1000 } }),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
        });

        test('A user with MemberReadFinancialData can filter members on the price of a platform membership', async () => {
            const { organization, member, token } = await setupMemberWithMembership([
                AccessRight.MemberReadFinancialData,
            ]);

            const request = Request.get({
                path: baseUrl,
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        platformMemberships: { $elemMatch: { price: { $eq: membershipPrice } } },
                    },
                    limit: 10,
                }),
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });

            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.results.members.map((m) => m.id)).toEqual([member.id]);
        });

        test('A user with MemberReadFinancialData can see the price of a platform membership', async () => {
            const { organization, member, token } = await setupMemberWithMembership([
                AccessRight.MemberReadFinancialData,
            ]);

            const blob = await fetchMember({ organization, token, memberId: member.id });

            expect(blob.platformMemberships).toHaveLength(1);
            expect(blob.platformMemberships[0]).toMatchObject({
                price: membershipPrice,
                priceWithoutDiscount: membershipPriceWithoutDiscount,
            });
        });

        test('A user without MemberReadFinancialData cannot see the price of a platform membership', async () => {
            const { organization, member, token } = await setupMemberWithMembership([]);

            const blob = await fetchMember({ organization, token, memberId: member.id });

            // The membership itself stays visible: only its price is hidden
            expect(blob.platformMemberships).toHaveLength(1);
            expect(blob.platformMemberships[0]).toMatchObject({
                price: null,
                priceWithoutDiscount: null,
            });
        });
    });

    describe('Handcrafted filters', () => {
        // A user with read access to a single group. The validator may skip the scope filter only when
        // the request filter is guaranteed to narrow the results to that group.
        let organization: Organization;
        let allowedGroup: Group;
        let forbiddenGroup: Group;
        let allowedMember: Member;
        let hiddenMember: Member;
        let memberInBoth: Member;
        let headers: { authorization: string };
        let allowedElemMatch: StamhoofdFilter;

        beforeAll(async () => {
            organization = await new OrganizationFactory({ period }).create();
            allowedGroup = await new GroupFactory({ organization, period }).create();
            forbiddenGroup = await new GroupFactory({ organization, period }).create();
            allowedElemMatch = { registrations: { $elemMatch: { groupId: allowedGroup.id } } };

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

            allowedMember = await new MemberFactory({
                firstName: 'Allowed',
                lastName: 'Member',
            }).create();
            hiddenMember = await new MemberFactory({
                firstName: 'Hidden',
                lastName: 'Member',
            }).create();
            memberInBoth = await new MemberFactory({
                firstName: 'Both',
                lastName: 'Member',
            }).create();

            await new RegistrationFactory({ member: allowedMember, group: allowedGroup }).create();
            await new RegistrationFactory({ member: hiddenMember, group: forbiddenGroup }).create();
            await new RegistrationFactory({ member: memberInBoth, group: allowedGroup }).create();
            await new RegistrationFactory({ member: memberInBoth, group: forbiddenGroup }).create();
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
            return response.body.results.members.map((m) => m.id);
        };

        const count = async (filter: StamhoofdFilter) => {
            const response = await testServer.test(
                new GetMembersCountEndpoint(),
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

        const expectVisible = async (filter: StamhoofdFilter, memberIds: string[]) => {
            expect(await fetchIds(filter)).toIncludeSameMembers(memberIds);
            expect(await count(filter)).toBe(memberIds.length);
        };

        test('A group filter wrapped in a top-level array or $and returns the same members as the plain object', async () => {
            const expected = [allowedMember.id, memberInBoth.id];
            await expectVisible(allowedElemMatch, expected);
            await expectVisible([allowedElemMatch], expected);
            await expectVisible({ $and: [allowedElemMatch] }, expected);
            await expectVisible({ $and: [[allowedElemMatch]] }, expected);
            await expectVisible([{ $and: [allowedElemMatch] }, { lastName: 'Member' }], expected);
            await expectVisible(
                [
                    {
                        registrations: {
                            $elemMatch: {
                                groupId: { $: '$rel', value: allowedGroup.id, name: 'Allowed' },
                            },
                        },
                    },
                ],
                expected,
            );
        });

        test('A group filter inside an $or does not lift the scope filter', async () => {
            const orFilter: StamhoofdFilter = { $or: [allowedElemMatch, { firstName: 'Hidden' }] };
            const expected = [allowedMember.id, memberInBoth.id];

            await expectVisible(orFilter, expected);
            await expectVisible([orFilter], expected);
            await expectVisible({ $and: [orFilter] }, expected);
            await expectVisible({ $and: [[orFilter]] }, expected);
            await expectVisible(
                { $or: [{ $and: [allowedElemMatch] }, { firstName: 'Hidden' }] },
                expected,
            );
            await expectVisible([{ firstName: 'Hidden' }], []);
        });

        test('A negated group filter does not lift the scope filter', async () => {
            await expectVisible({ $not: allowedElemMatch }, []);
            await expectVisible({ $and: [{ $not: allowedElemMatch }] }, []);
            await expectVisible([{ $not: allowedElemMatch }], []);
            await expectVisible({ $not: { firstName: 'Allowed' } }, [memberInBoth.id]);
        });

        test('An $and object is applied as a normal conjunction', async () => {
            await expectVisible({ $and: allowedElemMatch }, [allowedMember.id, memberInBoth.id]);
            await expectDenied({
                $and: { registrations: { $elemMatch: { groupId: forbiddenGroup.id } } },
            });
        });

        test('Extra conditions next to the group filter can only narrow the result', async () => {
            await expectVisible(
                {
                    $and: [allowedElemMatch],
                    $or: [{ firstName: 'Hidden' }, { firstName: 'Allowed' }],
                },
                [allowedMember.id],
            );
            await expectVisible(
                [allowedElemMatch, { $or: [{ firstName: 'Hidden' }, { firstName: 'Both' }] }],
                [memberInBoth.id],
            );
            await expectVisible(
                [allowedElemMatch, { $not: { firstName: 'Allowed' } }],
                [memberInBoth.id],
            );
        });

        test('A forbidden group anywhere in the filter is rejected', async () => {
            const forbiddenElemMatch: StamhoofdFilter = {
                registrations: { $elemMatch: { groupId: forbiddenGroup.id } },
            };

            await expectDenied([forbiddenElemMatch]);
            await expectDenied([allowedElemMatch, forbiddenElemMatch]);
            await expectDenied({ $and: [allowedElemMatch, forbiddenElemMatch] });
            await expectDenied({
                $and: [allowedElemMatch],
                $or: [forbiddenElemMatch, { firstName: 'Allowed' }],
            });
            await expectDenied({ $or: [allowedElemMatch, forbiddenElemMatch] });
            await expectDenied([{ $or: [allowedElemMatch, forbiddenElemMatch] }]);
            await expectDenied({ $not: forbiddenElemMatch });
            await expectDenied({
                registrations: {
                    $elemMatch: {
                        $or: [{ groupId: allowedGroup.id }, { groupId: forbiddenGroup.id }],
                    },
                },
            });
            await expectDenied([
                {
                    registrations: {
                        $elemMatch: { groupId: { $in: [allowedGroup.id, forbiddenGroup.id] } },
                    },
                },
            ]);
            await expectDenied([
                {
                    registrations: {
                        $elemMatch: {
                            groupId: { $: '$rel', value: forbiddenGroup.id, name: 'Forbidden' },
                        },
                    },
                },
            ]);
            await expectDenied([
                {
                    registrations: {
                        $elemMatch: {
                            groupId: {
                                $in: [{ $: '$rel', value: forbiddenGroup.id, name: 'Forbidden' }],
                            },
                        },
                    },
                },
            ]);
        });

        test('A user without any group access cannot use a wrapped filter to see members', async () => {
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.None }),
            }).create();
            const token = await SessionService.createSession(user);
            const noAccessHeaders = { authorization: 'Bearer ' + token.accessToken };

            const filters: StamhoofdFilter[] = [
                [allowedElemMatch],
                { $or: [allowedElemMatch] },
                [{ $or: [allowedElemMatch, { firstName: 'Hidden' }] }],
                { $not: allowedElemMatch },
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
        const platformHost = 'platform.stamhoofd.app';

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

        /** The birth day of a member that turns `age` in `inDays` days, counted in Brussels like the API does. */
        function birthDayOfSomeoneTurning(
            age: number,
            inDays: number,
        ): { year: number; month: number; day: number } {
            const date = Formatter.luxon().plus({ days: inDays });

            return {
                year: date.year - age,
                month: date.month,
                day: date.day,
            };
        }

        /**
         * Creates one member per scenario, all with a responsibility in the same organization,
         * and returns a platform admin to fetch them with.
         */
        async function setupMembers() {
            const organization = await new OrganizationFactory({ period }).create();

            async function createMember(options: {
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

                return member;
            }

            const members = {
                // Turned 20 long before the responsibility started
                adult: await createMember({
                    birthDay: { year: 1990, month: 3, day: 10 },
                    responsibility: withAge,
                }),
                // Turns 20 on 2035-06-15, well after the responsibility started
                child: await createMember({
                    birthDay: { year: 2015, month: 6, day: 15 },
                    responsibility: withAge,
                }),
                // Turns 20 today, which is the first day an extract is required
                turnsTwentyToday: await createMember({
                    birthDay: birthDayOfSomeoneTurning(20, 0),
                    responsibility: withAge,
                }),
                // Turns 20 tomorrow, so not required yet
                turnsTwentyTomorrow: await createMember({
                    birthDay: birthDayOfSomeoneTurning(20, 1),
                    responsibility: withAge,
                }),
                // Treated as an adult, just like MemberDetails.defaultAge does
                withoutBirthDay: await createMember({ responsibility: withAge }),
                // Their only responsibility never asks for an extract
                otherResponsibility: await createMember({
                    birthDay: { year: 1990, month: 3, day: 10 },
                    responsibility: withoutAge,
                }),
                // No longer holds the responsibility
                former: await createMember({
                    birthDay: { year: 1990, month: 3, day: 10 },
                    responsibility: withAge,
                    endDate: new Date(2025, 0, 1),
                }),
            };

            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            /** An administrator who may read every member, but holds no judicial record right. */
            async function createReaderToken() {
                const reader = await new UserFactory({
                    globalPermissions: Permissions.create({ level: PermissionLevel.Read }),
                }).create();

                return await SessionService.createSession(reader);
            }

            return {
                token,
                createReaderToken,
                members,
                memberIds: Object.values(members).map((m) => m.id),
            };
        }

        async function fetchMemberIds({
            token,
            filter,
            limit = 100,
        }: {
            token: Token;
            filter?: StamhoofdFilter;
            limit?: number;
        }) {
            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host: platformHost,
                    query: new LimitedFilteredRequest({
                        filter,
                        sort: [{ key: 'id', order: SortItemDirection.ASC }],
                        limit,
                    }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                }),
            );
            expect(response.status).toBe(200);
            return response.body.results.members.map((m) => m.id);
        }

        /** Approves the extract of a member, the way a reviewer would. */
        async function approve(member: Member, reviewDecision = JudicialRecordReviewDecision.Ok) {
            const record = new JudicialRecord();
            record.memberId = member.id;
            record.reviewDecision = reviewDecision;
            record.reviewedAt = new Date();
            record.reviewDetails = JudicialRecordReviewDetails.create({
                name: 'Mieke Janssens',
                email: 'mieke@example.com',
                comment: 'Enkel onder begeleiding van een tweede leiding.',
            });

            // Copied from the member rather than recomputed, which is what the delivery flow does.
            record.identityHash = member.identityHash!;
            await record.save();
            return record;
        }

        test('Withholds the record from an administrator without the right to read the status', async () => {
            const { createReaderToken, members, memberIds } = await setupMembers();
            await approve(members.adult);

            const readerToken = await createReaderToken();

            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host: platformHost,
                    query: new LimitedFilteredRequest({
                        filter: { id: { $in: memberIds } },
                        sort: [{ key: 'id', order: SortItemDirection.ASC }],
                        limit: 100,
                    }),
                    headers: { authorization: 'Bearer ' + readerToken.accessToken },
                }),
            );
            expect(response.status).toBe(200);

            // The member is readable, the status behind it is not
            const approved = response.body.results.members.find((m) => m.id === members.adult.id);
            expect(approved).toBeDefined();
            expect(approved?.judicialRecord).toBeNull();
        });

        test('Returns the stored record alongside the member, so the list and the member view agree', async () => {
            const { token, members, memberIds } = await setupMembers();
            await approve(members.adult);

            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host: platformHost,
                    query: new LimitedFilteredRequest({
                        filter: { id: { $in: memberIds } },
                        sort: [{ key: 'id', order: SortItemDirection.ASC }],
                        limit: 100,
                    }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                }),
            );
            expect(response.status).toBe(200);

            const approved = response.body.results.members.find((m) => m.id === members.adult.id);
            expect(approved?.judicialRecord?.reviewDecision).toBe(JudicialRecordReviewDecision.Ok);
            expect(approved?.judicialRecord?.identityMatches).toBe(true);

            // The comment is the condition behind the decision, so whoever may read the status reads it too
            expect(approved?.judicialRecord?.comment).toBe(
                'Enkel onder begeleiding van een tweede leiding.',
            );

            // A member who delivered nothing carries no record, rather than an empty one
            const other = response.body.results.members.find(
                (m) => m.id === members.turnsTwentyToday.id,
            );
            expect(other?.judicialRecord).toBeNull();

            // And the filter, which reads the database instead of the blob, puts them in the same status
            expect(
                await fetchMemberIds({
                    token,
                    filter: {
                        id: { $in: memberIds },
                        judicialRecordStatus: { $in: [JudicialRecordStatus.Ok] },
                    },
                }),
            ).toIncludeSameMembers([members.adult.id]);
        });

        test('A renamed member stops matching the approval that was granted to them', async () => {
            const { token, members, memberIds } = await setupMembers();
            await approve(members.adult);

            members.adult.details.lastName = members.adult.details.lastName + '-Janssens';
            await members.adult.save();

            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host: platformHost,
                    query: new LimitedFilteredRequest({
                        filter: { id: { $in: memberIds } },
                        sort: [{ key: 'id', order: SortItemDirection.ASC }],
                        limit: 100,
                    }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                }),
            );
            expect(response.status).toBe(200);

            const renamed = response.body.results.members.find((m) => m.id === members.adult.id);
            expect(renamed?.judicialRecord?.identityMatches).toBe(false);

            // So they are asked for a new extract, in the list as well as in the member view
            expect(
                await fetchMemberIds({
                    token,
                    filter: {
                        id: { $in: memberIds },
                        judicialRecordStatus: { $in: [JudicialRecordStatus.Ok] },
                    },
                }),
            ).toHaveLength(0);
            expect(
                await fetchMemberIds({
                    token,
                    filter: {
                        id: { $in: memberIds },
                        judicialRecordStatus: { $in: [JudicialRecordStatus.Required] },
                    },
                }),
            ).toContain(members.adult.id);
        });

        test('Lists the members that need an extract', async () => {
            const { token, members, memberIds } = await setupMembers();

            const ids = await fetchMemberIds({
                token,
                filter: {
                    id: { $in: memberIds },
                    judicialRecordStatus: { $in: [JudicialRecordStatus.Required] },
                },
            });

            expect(ids).toIncludeSameMembers([
                members.adult.id,
                members.withoutBirthDay.id,
                members.turnsTwentyToday.id,
            ]);
        });

        test('Lists the members that do not need an extract', async () => {
            const { token, members, memberIds } = await setupMembers();

            const ids = await fetchMemberIds({
                token,
                filter: {
                    id: { $in: memberIds },
                    judicialRecordStatus: { $in: [JudicialRecordStatus.NotRequired] },
                },
            });

            expect(ids).toIncludeSameMembers([
                members.child.id,
                members.turnsTwentyTomorrow.id,
                members.otherResponsibility.id,
                members.former.id,
            ]);
        });

        test('Lists the members of several statuses at once', async () => {
            const { token, memberIds } = await setupMembers();

            const ids = await fetchMemberIds({
                token,
                filter: {
                    id: { $in: memberIds },
                    judicialRecordStatus: {
                        $in: [JudicialRecordStatus.Required, JudicialRecordStatus.NotRequired],
                    },
                },
            });

            expect(ids).toIncludeSameMembers(memberIds);
        });

        /** Filtering on the status would reveal it for every member in the result. */
        test('Refuses to filter or count on the status without the right to read it', async () => {
            const { createReaderToken, memberIds } = await setupMembers();
            const readerToken = await createReaderToken();
            const filter: StamhoofdFilter = {
                id: { $in: memberIds },
                judicialRecordStatus: { $in: [JudicialRecordStatus.Required] },
            };

            await expect(fetchMemberIds({ token: readerToken, filter })).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );

            await expect(
                testServer.test(
                    new GetMembersCountEndpoint(),
                    Request.get({
                        path: `${baseUrl}/count`,
                        host: platformHost,
                        query: new CountFilteredRequest({ filter }),
                        headers: { authorization: 'Bearer ' + readerToken.accessToken },
                    }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
        });

        test('Refuses to sort on the status', async () => {
            const { token } = await setupMembers();

            await expect(
                testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        host: platformHost,
                        query: new LimitedFilteredRequest({
                            sort: [{ key: 'judicialRecordStatus', order: SortItemDirection.ASC }],
                            limit: 10,
                        }),
                        headers: { authorization: 'Bearer ' + token.accessToken },
                    }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('invalid_sort'));
        });
    });

    describe('Who may see who reviewed a judicial record extract', () => {
        const platformHost = 'platform.stamhoofd.app';

        /** A reviewed record, with the audit trail a decision leaves behind. */
        async function setup() {
            const tag = await new OrganizationTagFactory({}).create();
            const organization = await new OrganizationFactory({ period, tags: [tag.id] }).create();
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, organization }).create();

            const record = new JudicialRecord();
            record.memberId = member.id;
            record.reviewDecision = JudicialRecordReviewDecision.Ok;
            record.reviewedAt = new Date();
            record.identityHash = member.identityHash!;
            record.reviewDetails = JudicialRecordReviewDetails.create({
                userId: uuidv4(),
                name: 'Wies Beoordelaar',
                email: 'wies@example.com',
                organizationId: organization.id,
            });
            await record.save();

            return { tag, organization, member };
        }

        async function fetchMember(user: User, host: string, memberId: string) {
            const token = await SessionService.createSession(user);
            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: baseUrl,
                    host,
                    query: new LimitedFilteredRequest({ filter: { id: memberId }, limit: 10 }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                }),
            );

            return response.body.results.members.find((m) => m.id === memberId) ?? null;
        }

        /** A role of the platform, whose access rights hold for every member the user may read. */
        async function createPlatformUser(
            accessRights: AccessRight[],
            globalPermissions = Permissions.create({ level: PermissionLevel.Read }),
        ) {
            const role = PermissionRoleDetailed.create({ name: 'Strafregister', accessRights });
            const platform = await Platform.getForEditing();
            platform.privateConfig.roles.push(role);
            await platform.save();

            globalPermissions.roles = [role];
            return await new UserFactory({ globalPermissions }).create();
        }

        /** A role of one organization, whose access rights hold only for the members of that organization. */
        async function createOrganizationRole(
            organization: Organization,
            accessRights: AccessRight[],
        ) {
            const role = PermissionRoleDetailed.create({ name: 'Strafregister', accessRights });
            organization.privateMeta.roles.push(role);
            await organization.save();
            return role;
        }

        /** Granted for the tag of an organization, which gives access to its members. */
        function forTag(tagId: string, accessRights: AccessRight[]) {
            return Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([
                    [
                        PermissionsResourceType.OrganizationTags,
                        new Map([
                            [
                                tagId,
                                ResourcePermissions.create({
                                    level: PermissionLevel.Full,
                                    accessRights,
                                }),
                            ],
                        ]),
                    ],
                ]),
            });
        }

        test('A reviewer of the platform sees who decided', async () => {
            const { member } = await setup();
            const reviewer = await createPlatformUser([AccessRight.MemberReviewJudicialRecord]);

            const record = (await fetchMember(reviewer, platformHost, member.id))?.judicialRecord;

            expect(record?.reviewDetails?.name).toBe('Wies Beoordelaar');
            expect(record?.reviewDetails?.email).toBe('wies@example.com');
        });

        /** A review binds every organization the member is registered in, so only the platform grants it. */
        test('A review right granted for the tag of the organization does not count', async () => {
            const { tag, member } = await setup();
            const reviewer = await new UserFactory({
                globalPermissions: forTag(tag.id, [AccessRight.MemberReviewJudicialRecord]),
            }).create();

            const record = (await fetchMember(reviewer, platformHost, member.id))?.judicialRecord;

            // Full access through the tag includes reading the status, just not reviewing it
            expect(record?.reviewDecision).toBe(JudicialRecordReviewDecision.Ok);
            expect(record?.reviewDetails).toBeNull();
        });

        test('A review right on a role of the organization does not count', async () => {
            const { organization, member } = await setup();
            const role = await createOrganizationRole(organization, [
                AccessRight.MemberViewJudicialRecord,
                AccessRight.MemberReviewJudicialRecord,
            ]);
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Read, roles: [role] }),
            }).create();

            const record = (await fetchMember(user, organization.getApiHost(), member.id))
                ?.judicialRecord;

            expect(record?.reviewDecision).toBe(JudicialRecordReviewDecision.Ok);
            expect(record?.reviewDetails).toBeNull();
        });

        test('A full admin of the organization does not, because full access does not carry this right', async () => {
            const { organization, member } = await setup();
            const organizationAdmin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const record = (
                await fetchMember(organizationAdmin, organization.getApiHost(), member.id)
            )?.judicialRecord;

            // The record itself stays: without it the member view falls back to Required for an approved member
            expect(record?.reviewDecision).toBe(JudicialRecordReviewDecision.Ok);
            expect(record?.identityMatches).toBe(true);
            expect(record?.reviewDetails).toBeNull();
        });

        test('A reviewer of the platform who may not read the member reaches neither the record nor the member', async () => {
            const { member } = await setup();
            const otherTag = await new OrganizationTagFactory({}).create();
            const reviewer = await createPlatformUser(
                [AccessRight.MemberReviewJudicialRecord],
                forTag(otherTag.id, []),
            );

            expect(await fetchMember(reviewer, platformHost, member.id)).toBeNull();
        });

        describe('Who may read the status', () => {
            test('A role of an organization shows the status of its own members only', async () => {
                const own = await setup();
                const other = await setup();
                const role = await createOrganizationRole(own.organization, [
                    AccessRight.MemberViewJudicialRecord,
                ]);

                const user = await new UserFactory({
                    organization: own.organization,
                    permissions: Permissions.create({ level: PermissionLevel.Read, roles: [role] }),
                }).create();

                // Reads the members of the other organization through a role without the right
                user.permissions!.organizationPermissions.set(
                    other.organization.id,
                    Permissions.create({ level: PermissionLevel.Read }),
                );
                await user.save();

                const ownRecord = (
                    await fetchMember(user, own.organization.getApiHost(), own.member.id)
                )?.judicialRecord;
                expect(ownRecord?.reviewDecision).toBe(JudicialRecordReviewDecision.Ok);

                const otherMember = await fetchMember(
                    user,
                    other.organization.getApiHost(),
                    other.member.id,
                );
                expect(otherMember).not.toBeNull();
                expect(otherMember?.judicialRecord).toBeNull();
            });

            test('A role of the platform shows the status of every member the user may read', async () => {
                const { organization, member } = await setup();
                const user = await createPlatformUser([AccessRight.MemberViewJudicialRecord]);

                for (const host of [platformHost, organization.getApiHost()]) {
                    const record = (await fetchMember(user, host, member.id))?.judicialRecord;
                    expect(record?.reviewDecision).toBe(JudicialRecordReviewDecision.Ok);

                    // Reading the status is not reviewing it
                    expect(record?.reviewDetails).toBeNull();
                }
            });

            test('A role of the platform filters on the status inside an organization', async () => {
                const { organization, member } = await setup();
                const user = await createPlatformUser([AccessRight.MemberViewJudicialRecord]);
                const token = await SessionService.createSession(user);

                const response = await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        host: organization.getApiHost(),
                        query: new LimitedFilteredRequest({
                            filter: {
                                id: member.id,
                                judicialRecordStatus: { $in: Object.values(JudicialRecordStatus) },
                            },
                            limit: 10,
                        }),
                        headers: { authorization: 'Bearer ' + token.accessToken },
                    }),
                );

                expect(response.body.results.members.map((m) => m.id)).toEqual([member.id]);
            });
        });
    });

    describe('Registration group name filter', () => {
        test('Filtering on a translated group name matches the name in the language of the request', async () => {
            TestUtils.setEnvironment('locales', {
                [Country.Belgium]: [Language.Dutch, Language.English],
            });

            const organization = await new OrganizationFactory({ period }).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const group = await new GroupFactory({
                organization,
                period,
                name: new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' }),
            }).create();

            const otherGroup = await new GroupFactory({
                organization,
                period,
                name: new TranslatedString('Winterkamp'),
            }).create();

            const member = await new MemberFactory({}).create();
            const otherMember = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, group }).create();
            await new RegistrationFactory({ member: otherMember, group: otherGroup }).create();

            const fetchIds = async (language: Language, name: StamhoofdFilter) => {
                const response = await testServer.test(
                    endpoint,
                    Request.get({
                        path: baseUrl,
                        host: organization.getApiHost(),
                        query: new LimitedFilteredRequest({
                            filter: { registrations: { $elemMatch: { group: { name } } } },
                            limit: 10,
                        }),
                        headers: {
                            authorization: 'Bearer ' + token.accessToken,
                            'accept-language': language,
                        },
                    }),
                );
                expect(response.status).toBe(200);
                return response.body.results.members.map((m) => m.id);
            };

            expect(await fetchIds(Language.Dutch, 'Zomerkamp')).toEqual([member.id]);
            expect(await fetchIds(Language.Dutch, { $contains: 'merka' })).toEqual([member.id]);
            expect(await fetchIds(Language.Dutch, 'Summer camp')).toEqual([]);

            expect(await fetchIds(Language.English, 'Summer camp')).toEqual([member.id]);
            expect(await fetchIds(Language.English, { $contains: 'mmer ca' })).toEqual([member.id]);
            expect(await fetchIds(Language.English, 'Zomerkamp')).toEqual([]);

            // A name stored as a plain string matches in every language
            expect(await fetchIds(Language.Dutch, 'Winterkamp')).toEqual([otherMember.id]);
            expect(await fetchIds(Language.English, 'Winterkamp')).toEqual([otherMember.id]);
        });
    });
});
