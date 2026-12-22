import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token } from '@stamhoofd/models';
import {
    Group,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    OrganizationRegistrationPeriod,
    OrganizationRegistrationPeriodFactory,
    RegistrationFactory,
    RegistrationPeriod,
    RegistrationPeriodFactory,
    User,
    UserFactory,
} from '@stamhoofd/models';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    GroupCategory,
    GroupCategorySettings,
    GroupSettings,
    Group as GroupStruct,
    GroupType,
    LimitedFilteredRequest,
    OrganizationRegistrationPeriod as OrganizationRegistrationPeriodStruct,
    OrganizationRegistrationPeriodSettings,
    Permissions,
    ResourcePermissions,
    TranslatedString,
    Version,
} from '@stamhoofd/structures';
import { SessionService } from '../../../../services/SessionService.js';

import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { GetMembersEndpoint } from '../../../global/members/GetMembersEndpoint.js';
import { PatchOrganizationRegistrationPeriodsEndpoint } from './PatchOrganizationRegistrationPeriodsEndpoint.js';

describe('Endpoint.PatchOrganizationRegistrationPeriods', () => {
    // Test endpoint
    const endpoint = new PatchOrganizationRegistrationPeriodsEndpoint();

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const patchOrganizationRegistrationPeriods = async ({
        patch,
        organization,
        token,
    }: {
        patch: PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct>;
        organization: Organization;
        token: Token;
    }) => {
        const request = Request.buildJson(
            'PATCH',
            `/v${Version}/organization/registration-periods`,
            organization.getApiHost(),
            patch,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    describe('userMode organization', () => {
        beforeEach(async () => {
            TestUtils.setEnvironment('userMode', 'organization');
        });

        test('should not be able to patch registration periods with global period', async () => {
            const organization = await new OrganizationFactory({}).create();

            // create global period
            const newPeriod = await new RegistrationPeriodFactory({}).create();

            // create organization registration period linked to global period
            const newOrganizationPeriod = new OrganizationRegistrationPeriod();
            newOrganizationPeriod.organizationId = organization.id;
            newOrganizationPeriod.periodId = newPeriod.id;
            await newOrganizationPeriod.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            const patch: PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct> =
                new PatchableArray();

            patch.addPatch(
                OrganizationRegistrationPeriodStruct.patch({
                    id: newOrganizationPeriod.id,
                    groups: new PatchableArray(),
                }),
            );

            // patch organization registration period should fail
            await expect(
                patchOrganizationRegistrationPeriods({ patch, organization, token }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'not_found' }));
        });

        test('should be able to patch registration periods', async () => {
            const organization = await new OrganizationFactory({}).create();

            // create period
            const newPeriod = await new RegistrationPeriodFactory({ organization }).create();

            // create organization registration period
            const newOrganizationPeriod = new OrganizationRegistrationPeriod();
            newOrganizationPeriod.organizationId = organization.id;
            newOrganizationPeriod.periodId = newPeriod.id;
            await newOrganizationPeriod.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            const patch: PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct> =
                new PatchableArray();

            patch.addPatch(
                OrganizationRegistrationPeriodStruct.patch({
                    id: newOrganizationPeriod.id,
                    groups: new PatchableArray(),
                }),
            );

            // patch organization registration period should not fail
            const response = await patchOrganizationRegistrationPeriods({
                patch,
                organization,
                token,
            });
            expect(response.body).toBeDefined();
        });

        test('should not be able to create registration periods with global period', async () => {
            const organization = await new OrganizationFactory({}).create();

            // create global period
            const newPeriod = await new RegistrationPeriodFactory({}).create();

            // create organization registration period linked to global period
            const newOrganizationPeriod = OrganizationRegistrationPeriodStruct.create({
                period: newPeriod.getStructure(),
            });

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            const patch: PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct> =
                new PatchableArray();

            patch.addPut(newOrganizationPeriod);

            // patch organization registration period should fail
            await expect(
                patchOrganizationRegistrationPeriods({ patch, organization, token }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_period' }));
        });

        test('should be able to create registration periods', async () => {
            const organization = await new OrganizationFactory({}).create();

            // create period
            const startDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
            const endDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

            const newPeriod = await new RegistrationPeriodFactory({
                organization,
                startDate,
                endDate,
            }).create();

            // create organization registration period
            const newOrganizationPeriod = OrganizationRegistrationPeriodStruct.create({
                period: newPeriod.getStructure(),
            });

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            const patch: PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct> =
                new PatchableArray();

            patch.addPut(newOrganizationPeriod);

            // patch organization registration period should not fail
            const response = await patchOrganizationRegistrationPeriods({
                patch,
                organization,
                token,
            });
            expect(response.body).toBeDefined();
        });

        test('should copy groups that reference a waiting list', async () => {
            const organization = await new OrganizationFactory({}).create();

            // create period
            const startDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
            const endDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

            const newPeriod = await new RegistrationPeriodFactory({
                organization,
                startDate,
                endDate,
            }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            // A waiting list group and a regular group that references it. The regular group is
            // listed BEFORE the waiting list, reproducing the ordering produced by Group.defaultSort
            // when duplicating a period (groups with a maxAge sort before waiting lists).
            const waitingListGroup = GroupStruct.create({
                type: GroupType.WaitingList,
                settings: GroupSettings.create({ name: TranslatedString.create('Wachtlijst') }),
            });

            const regularGroup = GroupStruct.create({
                type: GroupType.Membership,
                settings: GroupSettings.create({
                    name: TranslatedString.create('Kapoenen'),
                    maxAge: 8,
                }),
                waitingList: waitingListGroup,
            });

            const newOrganizationPeriod = OrganizationRegistrationPeriodStruct.create({
                period: newPeriod.getStructure(),
            });
            newOrganizationPeriod.groups.push(regularGroup, waitingListGroup);
            newOrganizationPeriod.settings.categories = [
                GroupCategory.create({ id: 'root', groupIds: [regularGroup.id] }),
            ];
            newOrganizationPeriod.settings.rootCategoryId = 'root';

            const patch: PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct> =
                new PatchableArray();
            patch.addPut(newOrganizationPeriod);

            const response = await patchOrganizationRegistrationPeriods({
                patch,
                organization,
                token,
            });
            expect(response.body).toBeDefined();

            // Both the regular group and its waiting list should have been created
            const createdGroups = await Group.getAll(organization.id, newPeriod.id, true, [
                GroupType.Membership,
                GroupType.WaitingList,
            ]);
            const regular = createdGroups.find((g) => g.id === regularGroup.id);
            const waitingList = createdGroups.find((g) => g.id === waitingListGroup.id);

            expect(waitingList).toBeDefined();
            expect(regular).toBeDefined();
            expect(regular!.waitingListId).toBe(waitingListGroup.id);
        });

        test('should not be able to patch groups of other organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();

            // create period
            const startDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
            const endDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

            const newPeriod = await new RegistrationPeriodFactory({
                organization,
                startDate,
                endDate,
            }).create();

            // create organization registration period
            const newOrganizationPeriod = await new OrganizationRegistrationPeriodFactory({
                organization,
                period: newPeriod,
            }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await SessionService.createSession(user);

            // create group
            const group = await new GroupFactory({ organization: otherOrganization }).create();

            const patch: PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct> =
                new PatchableArray();
            const groupsPatch: PatchableArrayAutoEncoder<GroupStruct> = new PatchableArray();

            // patch group
            groupsPatch.addPatch(
                GroupStruct.patch({
                    id: group.id,
                    settings: GroupSettings.patch({
                        name: 'new name',
                    }),
                }),
            );

            patch.addPatch(
                OrganizationRegistrationPeriodStruct.patch({
                    id: newOrganizationPeriod.id,
                    groups: groupsPatch,
                }),
            );

            // patch organization registration period should fail because of group of other organization
            await expect(
                patchOrganizationRegistrationPeriods({ patch, organization, token }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
        });

        describe('Linking an existing waiting list', () => {
            async function init() {
                const organization = await new OrganizationFactory({}).create();
                const period = (await RegistrationPeriod.getByID(organization.periodId))!;
                const groups = [
                    await new GroupFactory({ organization, period }).create(),
                    await new GroupFactory({ organization, period }).create(),
                ];
                const waitingList = await new GroupFactory({
                    organization,
                    period,
                    type: GroupType.WaitingList,
                }).create();

                const organizationPeriod = await new OrganizationRegistrationPeriodFactory({
                    organization,
                    period,
                }).create();
                organizationPeriod.settings.rootCategoryId = 'root';
                organizationPeriod.settings.categories = [
                    GroupCategory.create({
                        id: 'root',
                        settings: GroupCategorySettings.create({ name: 'root' }),
                        groupIds: groups.map((g) => g.id),
                    }),
                ];
                await organizationPeriod.save();

                const createToken = async (
                    accessibleGroups: Group[],
                    canCreateGroups: boolean = false,
                ) => {
                    const user = await new UserFactory({
                        organization,
                        permissions: Permissions.create({
                            resources: new Map([
                                [
                                    PermissionsResourceType.Groups,
                                    new Map(
                                        accessibleGroups.map((g) => [
                                            g.id,
                                            ResourcePermissions.create({
                                                level: PermissionLevel.Full,
                                            }),
                                        ]),
                                    ),
                                ],
                                [
                                    PermissionsResourceType.GroupCategories,
                                    new Map(
                                        canCreateGroups
                                            ? [
                                                  [
                                                      'root',
                                                      ResourcePermissions.create({
                                                          accessRights: [
                                                              AccessRight.OrganizationCreateGroups,
                                                          ],
                                                      }),
                                                  ],
                                              ]
                                            : [],
                                    ),
                                ],
                            ]),
                        }),
                    }).create();
                    return await SessionService.createSession(user);
                };

                const patchPeriod = async (
                    token: Token,
                    patch: Partial<AutoEncoderPatchType<OrganizationRegistrationPeriodStruct>>,
                ) => {
                    const body: PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct> =
                        new PatchableArray();
                    body.addPatch(
                        OrganizationRegistrationPeriodStruct.patch({
                            ...patch,
                            id: organizationPeriod.id,
                        }),
                    );
                    return await patchOrganizationRegistrationPeriods({
                        patch: body,
                        organization,
                        token,
                    });
                };

                const linkWaitingList = async (token: Token, group: Group, waitingList: Group) => {
                    const patch: PatchableArrayAutoEncoder<GroupStruct> = new PatchableArray();
                    patch.addPatch(
                        GroupStruct.patch({
                            id: group.id,
                            waitingList: waitingList.getStructure(),
                        }),
                    );
                    return await patchPeriod(token, { groups: patch });
                };

                const createGroupWithWaitingList = async (token: Token, waitingList: Group) => {
                    const group = GroupStruct.create({
                        settings: GroupSettings.create({
                            name: TranslatedString.create('New group'),
                        }),
                        waitingList: waitingList.getStructure(),
                    });
                    const categories: PatchableArrayAutoEncoder<GroupCategory> =
                        new PatchableArray();
                    const category = GroupCategory.patch({ id: 'root' });
                    category.groupIds.addPut(group.id);
                    categories.addPatch(category);
                    const patch: PatchableArrayAutoEncoder<GroupStruct> = new PatchableArray();
                    patch.addPut(group);
                    await patchPeriod(token, {
                        groups: patch,
                        settings: OrganizationRegistrationPeriodSettings.patch({ categories }),
                    });
                    return group.id;
                };

                return {
                    organization,
                    groups,
                    waitingList,
                    createToken,
                    linkWaitingList,
                    createGroupWithWaitingList,
                };
            }

            const getWaitingListId = async (groupId: string) =>
                (await Group.getByID(groupId))!.waitingListId;

            test('An admin can share a waiting list they manage between their groups', async () => {
                const { groups, waitingList, createToken, linkWaitingList } = await init();
                const token = await createToken([...groups, waitingList]);

                await linkWaitingList(token, groups[0], waitingList);
                await linkWaitingList(token, groups[1], waitingList);

                expect(await getWaitingListId(groups[0].id)).toBe(waitingList.id);
                expect(await getWaitingListId(groups[1].id)).toBe(waitingList.id);
            });

            test('An admin can link a shared waiting list to their group without getting access to it', async () => {
                const { organization, groups, waitingList, createToken, linkWaitingList } =
                    await init();
                const member = await new MemberFactory({ organization }).create();
                await new RegistrationFactory({ member, group: waitingList }).create();
                const token = await createToken(groups);
                const getMembers = async () =>
                    await testServer.test(
                        new GetMembersEndpoint(),
                        Request.get({
                            path: '/members',
                            host: organization.getApiHost(),
                            query: new LimitedFilteredRequest({
                                filter: {
                                    registrations: { $elemMatch: { groupId: waitingList.id } },
                                },
                                limit: 10,
                            }),
                            headers: { authorization: 'Bearer ' + token.accessToken },
                        }),
                    );
                await expect(getMembers()).rejects.toThrow(
                    STExpect.simpleError({ code: 'permission_denied' }),
                );

                await linkWaitingList(token, groups[0], waitingList);

                expect(await getWaitingListId(groups[0].id)).toBe(waitingList.id);
                await expect(getMembers()).rejects.toThrow(
                    STExpect.simpleError({ code: 'permission_denied' }),
                );
            });

            test('A deleted waiting list cannot be linked', async () => {
                const { groups, waitingList, createToken, linkWaitingList } = await init();
                waitingList.deletedAt = new Date();
                await waitingList.save();

                await expect(
                    linkWaitingList(await createToken(groups), groups[0], waitingList),
                ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_waiting_list' }));
                expect(await getWaitingListId(groups[0].id)).toBeNull();
            });

            test('A group that is not a waiting list cannot be linked as one', async () => {
                const { groups, createToken, linkWaitingList } = await init();
                const token = await createToken(groups);

                await expect(linkWaitingList(token, groups[0], groups[1])).rejects.toThrow(
                    STExpect.simpleError({ code: 'invalid_field', field: 'waitingList' }),
                );
                expect(await getWaitingListId(groups[0].id)).toBeNull();
            });

            test('The same rules apply when creating a group', async () => {
                const { groups, waitingList, createToken, createGroupWithWaitingList } =
                    await init();

                const groupId = await createGroupWithWaitingList(
                    await createToken([], true),
                    waitingList,
                );
                expect(await getWaitingListId(groupId)).toBe(waitingList.id);

                await expect(
                    createGroupWithWaitingList(await createToken(groups, true), groups[0]),
                ).rejects.toThrow(
                    STExpect.simpleError({ code: 'invalid_field', field: 'waitingList' }),
                );
            });
        });
    });

    describe.each(['platform', 'organization'] as const)(
        'The right to create groups in a category in userMode %s',
        (userMode) => {
            beforeEach(() => {
                TestUtils.setEnvironment('userMode', userMode);
            });

            async function init() {
                const organization = await new OrganizationFactory({}).create();
                const period = await new RegistrationPeriodFactory({
                    startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
                    endDate: new Date(Date.now() + 300 * 24 * 60 * 60 * 1000),
                    organization: userMode === 'organization' ? organization : undefined,
                }).create();
                organization.periodId = period.id;
                await organization.save();

                const ownGroup = await new GroupFactory({ organization, period }).create();
                const otherGroup = await new GroupFactory({ organization, period }).create();
                const ownCategory = GroupCategory.create({ groupIds: [ownGroup.id] });
                const otherCategory = GroupCategory.create({ groupIds: [otherGroup.id] });
                const root = GroupCategory.create({
                    // The first category wins when a group is in multiple categories
                    categoryIds: [ownCategory.id, otherCategory.id],
                });
                const organizationPeriod = await new OrganizationRegistrationPeriodFactory({
                    organization,
                    period,
                }).create();
                organizationPeriod.settings.categories = [root, ownCategory, otherCategory];
                organizationPeriod.settings.rootCategoryId = root.id;
                await organizationPeriod.save();

                const createUser = async (
                    fullAccessGroup?: Group,
                    categoryLevel = PermissionLevel.None,
                ) =>
                    await new UserFactory({
                        organization,
                        permissions: Permissions.create({
                            resources: new Map([
                                [
                                    PermissionsResourceType.GroupCategories,
                                    new Map([
                                        [
                                            ownCategory.id,
                                            ResourcePermissions.create({
                                                level: categoryLevel,
                                                accessRights: [
                                                    AccessRight.OrganizationCreateGroups,
                                                ],
                                            }),
                                        ],
                                    ]),
                                ],
                                [
                                    PermissionsResourceType.Groups,
                                    new Map(
                                        fullAccessGroup
                                            ? [
                                                  [
                                                      fullAccessGroup.id,
                                                      ResourcePermissions.create({
                                                          level: PermissionLevel.Full,
                                                      }),
                                                  ],
                                              ]
                                            : [],
                                    ),
                                ],
                            ]),
                        }),
                    }).create();

                const save = async (
                    user: User,
                    options: {
                        categories?: AutoEncoderPatchType<GroupCategory>[];
                        puts?: GroupStruct[];
                    },
                ) => {
                    const categories: PatchableArrayAutoEncoder<GroupCategory> =
                        new PatchableArray();
                    for (const category of options.categories ?? []) {
                        categories.addPatch(category);
                    }
                    const groups: PatchableArrayAutoEncoder<GroupStruct> = new PatchableArray();
                    for (const group of options.puts ?? []) {
                        groups.addPut(group);
                    }
                    const patch: PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct> =
                        new PatchableArray();
                    patch.addPatch(
                        OrganizationRegistrationPeriodStruct.patch({
                            id: organizationPeriod.id,
                            settings: OrganizationRegistrationPeriodSettings.patch({ categories }),
                            groups,
                        }),
                    );
                    return await patchOrganizationRegistrationPeriods({
                        patch,
                        organization,
                        token: await SessionService.createSession(user),
                    });
                };

                const getGroupIds = async (category: GroupCategory) => {
                    const saved = await OrganizationRegistrationPeriod.getByID(
                        organizationPeriod.id,
                    );
                    return saved!.settings.categories.find((c) => c.id === category.id)!.groupIds;
                };

                return {
                    organization,
                    period,
                    ownGroup,
                    otherGroup,
                    ownCategory,
                    otherCategory,
                    createUser,
                    save,
                    getGroupIds,
                    addToOwnCategory: (id: string) => {
                        const category = GroupCategory.patch({ id: ownCategory.id });
                        category.groupIds.addPut(id);
                        return category;
                    },
                    expectCategoriesUnchanged: async () => {
                        expect(await getGroupIds(ownCategory)).toEqual([ownGroup.id]);
                        expect(await getGroupIds(otherCategory)).toEqual([otherGroup.id]);
                    },
                };
            }

            const newGroup = (options: { id?: string; waitingList?: GroupStruct } = {}) =>
                GroupStruct.create({
                    ...options,
                    settings: GroupSettings.create({ name: TranslatedString.create('New group') }),
                });

            const getGroupPermission = async (
                user: User,
                organization: Organization,
                groupId: string,
            ) => {
                const saved = await User.getByID(user.id);
                return saved!.permissions?.organizationPermissions
                    .get(organization.id)
                    ?.resources.get(PermissionsResourceType.Groups)
                    ?.get(groupId);
            };

            const getMembers = async (user: User, organization: Organization, groupId: string) =>
                await testServer.test(
                    new GetMembersEndpoint(),
                    Request.get({
                        path: '/members',
                        host: organization.getApiHost(),
                        query: new LimitedFilteredRequest({
                            filter: { registrations: { $elemMatch: { groupId } } },
                            limit: 10,
                        }),
                        headers: {
                            authorization:
                                'Bearer ' + (await SessionService.createSession(user)).accessToken,
                        },
                    }),
                );

            /** Groups the user has no access to */
            const createExistingGroup = {
                'another category': async ({ otherGroup }: Awaited<ReturnType<typeof init>>) =>
                    otherGroup,
                'the same category': async ({ ownGroup }: Awaited<ReturnType<typeof init>>) =>
                    ownGroup,
                'another organization': async () => {
                    const organization = await new OrganizationFactory({}).create();
                    return await new GroupFactory({ organization }).create();
                },
                'another period': async ({ organization }: Awaited<ReturnType<typeof init>>) => {
                    const period = await new RegistrationPeriodFactory({
                        startDate: new Date(2010, 0, 1),
                        endDate: new Date(2010, 11, 31),
                        organization: userMode === 'organization' ? organization : undefined,
                    }).create();
                    return await new GroupFactory({ organization, period }).create();
                },
                'the trash': async ({ organization, period }: Awaited<ReturnType<typeof init>>) => {
                    const group = await new GroupFactory({ organization, period }).create();
                    group.deletedAt = new Date();
                    await group.save();
                    return group;
                },
            };
            const existingGroups = Object.keys(
                createExistingGroup,
            ) as (keyof typeof createExistingGroup)[];

            test.each(existingGroups)(
                'Does not allow creating a group with the id of a group in %s',
                async (source) => {
                    const base = await init();
                    const { organization, createUser, save, addToOwnCategory } = base;
                    const group = await createExistingGroup[source](base);
                    const member = await new MemberFactory({ organization }).create();
                    await new RegistrationFactory({ member, group }).create();
                    const user = await createUser();
                    await expect(getMembers(user, organization, group.id)).rejects.toThrow(
                        STExpect.simpleError({ code: 'permission_denied' }),
                    );

                    await expect(
                        save(user, {
                            categories: [addToOwnCategory(group.id)],
                            puts: [newGroup({ id: group.id })],
                        }),
                    ).rejects.toThrow(STExpect.simpleError({ code: 'group_already_exists' }));

                    await base.expectCategoriesUnchanged();
                    expect(await getGroupPermission(user, organization, group.id)).toBeUndefined();
                    expect((await Group.getByID(group.id))!.settings.name.toString()).toBe(
                        group.settings.name.toString(),
                    );
                    await expect(getMembers(user, organization, group.id)).rejects.toThrow(
                        STExpect.simpleError({ code: 'permission_denied' }),
                    );
                },
            );

            test.each(existingGroups)(
                'Does not allow adding a group from %s to the category without access to the group',
                async (source) => {
                    const base = await init();
                    const group = await createExistingGroup[source](base);

                    await expect(
                        base.save(await base.createUser(), {
                            categories: [base.addToOwnCategory(group.id)],
                        }),
                    ).rejects.toThrow(
                        STExpect.simpleError({
                            code:
                                source === 'another organization'
                                    ? 'not_found'
                                    : 'permission_denied',
                        }),
                    );
                    await base.expectCategoriesUnchanged();
                },
            );

            test.each(existingGroups.filter((source) => source !== 'the same category'))(
                'An admin with full access to the category does not get access to a group from %s',
                async (source) => {
                    const base = await init();
                    const { organization, ownGroup, createUser, save, addToOwnCategory } = base;
                    const group = await createExistingGroup[source](base);
                    for (const g of [ownGroup, group]) {
                        const member = await new MemberFactory({ organization }).create();
                        await new RegistrationFactory({ member, group: g }).create();
                    }
                    const user = await createUser(undefined, PermissionLevel.Full);
                    const response = await getMembers(user, organization, ownGroup.id);
                    expect(response.body.results.members).toHaveLength(1);
                    await expect(getMembers(user, organization, group.id)).rejects.toThrow(
                        STExpect.simpleError({ code: 'permission_denied' }),
                    );

                    await expect(
                        save(user, { categories: [addToOwnCategory(group.id)] }),
                    ).rejects.toThrow(
                        STExpect.simpleError({
                            code:
                                source === 'another organization'
                                    ? 'not_found'
                                    : 'permission_denied',
                        }),
                    );

                    await base.expectCategoriesUnchanged();
                    expect(await getGroupPermission(user, organization, group.id)).toBeUndefined();
                    await expect(getMembers(user, organization, group.id)).rejects.toThrow(
                        STExpect.simpleError({ code: 'permission_denied' }),
                    );
                },
            );

            test('Saves nothing when the same new group is sent twice', async () => {
                const base = await init();
                const { organization, createUser, save, addToOwnCategory } = base;
                const user = await createUser();
                const group = newGroup();

                await expect(
                    save(user, {
                        categories: [addToOwnCategory(group.id)],
                        puts: [group, newGroup({ id: group.id })],
                    }),
                ).rejects.toThrow(STExpect.simpleError({ code: 'group_already_exists' }));

                await base.expectCategoriesUnchanged();
                expect(await Group.getByID(group.id)).toBeUndefined();
                expect(await getGroupPermission(user, organization, group.id)).toBeUndefined();
            });

            test('Allows creating a group and gives the author full access to it', async () => {
                const {
                    organization,
                    ownGroup,
                    ownCategory,
                    createUser,
                    save,
                    addToOwnCategory,
                    getGroupIds,
                } = await init();
                const user = await createUser();
                const group = newGroup();

                await save(user, { categories: [addToOwnCategory(group.id)], puts: [group] });

                expect((await Group.getByID(group.id))!.organizationId).toBe(organization.id);
                expect(await getGroupIds(ownCategory)).toIncludeSameMembers([
                    ownGroup.id,
                    group.id,
                ]);
                expect((await getGroupPermission(user, organization, group.id))?.level).toBe(
                    PermissionLevel.Full,
                );
            });

            test('Saves nothing when one of the new groups is refused', async () => {
                const base = await init();
                const { organization, ownGroup, createUser, save, addToOwnCategory } = base;
                const user = await createUser();
                const valid = newGroup();
                const invalid = newGroup({ waitingList: ownGroup.getStructure() });

                await expect(
                    save(user, {
                        categories: [addToOwnCategory(valid.id), addToOwnCategory(invalid.id)],
                        puts: [valid, invalid],
                    }),
                ).rejects.toThrow(
                    STExpect.simpleError({ code: 'invalid_field', field: 'waitingList' }),
                );

                await base.expectCategoriesUnchanged();
                for (const group of [valid, invalid]) {
                    expect(await Group.getByID(group.id)).toBeUndefined();
                    expect(await getGroupPermission(user, organization, group.id)).toBeUndefined();
                }
            });

            test('Allows moving a group with full access to that group', async () => {
                const base = await init();
                const { ownGroup, otherGroup, ownCategory, otherCategory, getGroupIds } = base;

                await base.save(await base.createUser(otherGroup), {
                    categories: [base.addToOwnCategory(otherGroup.id)],
                });

                expect(await getGroupIds(ownCategory)).toIncludeSameMembers([
                    ownGroup.id,
                    otherGroup.id,
                ]);
                expect(await getGroupIds(otherCategory)).toEqual([]);
            });

            test('A full admin can move and duplicate groups', async () => {
                const base = await init();
                const { ownGroup, otherGroup, ownCategory, otherCategory, getGroupIds } = base;
                const fullAdmin = await new UserFactory({
                    organization: base.organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();

                const target = GroupCategory.patch({ id: otherCategory.id });
                target.groupIds.addPut(ownGroup.id);
                const source = GroupCategory.patch({ id: ownCategory.id });
                source.groupIds.addDelete(ownGroup.id);
                await base.save(fullAdmin, { categories: [target, source] });
                expect(await getGroupIds(ownCategory)).toEqual([]);
                expect(await getGroupIds(otherCategory)).toIncludeSameMembers([
                    ownGroup.id,
                    otherGroup.id,
                ]);

                const duplicate = GroupStruct.create({ ...ownGroup.getStructure(), id: undefined });
                const category = GroupCategory.patch({ id: otherCategory.id });
                category.groupIds.addPut(duplicate.id, ownGroup.id);
                await base.save(fullAdmin, { categories: [category], puts: [duplicate] });
                const ids = await getGroupIds(otherCategory);
                expect(ids.indexOf(duplicate.id)).toBe(ids.indexOf(ownGroup.id) + 1);

                const reorder = GroupCategory.patch({ id: otherCategory.id });
                reorder.groupIds.addMove(duplicate.id, null);
                await base.save(fullAdmin, { categories: [reorder] });
                expect((await getGroupIds(otherCategory))[0]).toBe(duplicate.id);
            });
        },
    );
});
