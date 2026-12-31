import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { Event, Group, GroupCategory, GroupCategorySettings, GroupPrice, GroupSettings, GroupType, MemberDetails, MemberWithRegistrationsBlob, Organization, OrganizationMetaData, OrganizationPrivateMetaData, OrganizationRegistrationPeriod, OrganizationRegistrationPeriodSettings, OrganizationTag, PermissionRoleDetailed, PermissionsResourceKey, Permissions, Platform, PlatformFamily, PlatformMember, PlatformPrivateConfig, Registration, RegistrationPeriod, ResourcePermissions, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { ContextPermissions } from './ContextPermissions.ts';

describe('ContextPermissions.canAccessGroup', () => {
    const organizationId = '11111111-1111-4111-8111-111111111111';
    const categoryId = '22222222-2222-4222-8222-222222222222';

    /**
     * An organization on `currentPeriod` that also has a previous period. Both periods hold one
     * membership group inside a category, and only the category is granted to the user.
     */
    function setup() {
        function createPeriod(name: string, startYear: number) {
            const period = RegistrationPeriod.create({
                startDate: new Date(startYear, 8, 1),
                endDate: new Date(startYear + 1, 7, 31),
            });

            const group = Group.create({
                organizationId,
                periodId: period.id,
                type: GroupType.Membership,
                settings: GroupSettings.create({ name: TranslatedString.create(name) }),
            });

            const category = GroupCategory.create({
                // The same category id across periods: only the groupIds differ
                id: categoryId,
                settings: GroupCategorySettings.create({ name: 'Leeftijdsgroepen' }),
                groupIds: [group.id],
            });

            const organizationPeriod = OrganizationRegistrationPeriod.create({
                period,
                settings: OrganizationRegistrationPeriodSettings.create({ categories: [category] }),
                groups: [group],
            });

            return { period, group, organizationPeriod };
        }

        const previous = createPeriod('Vorig werkjaar', 2024);
        const current = createPeriod('Huidig werkjaar', 2025);

        const organization = Organization.create({
            id: organizationId,
            name: 'Test',
            uri: 'test',
            meta: OrganizationMetaData.create({}),
            period: current.organizationPeriod,
        });

        const permissions = Permissions.create({
            level: PermissionLevel.None,
            resources: new Map([[
                PermissionsResourceType.GroupCategories,
                new Map([[categoryId, ResourcePermissions.create({ level: PermissionLevel.Full })]]),
            ]]),
        });

        const user = UserWithMembers.create({
            email: 'test@example.com',
            permissions: UserPermissions.create({
                organizationPermissions: new Map([[organizationId, permissions]]),
            }),
        });

        const auth = new ContextPermissions(user, organization, Platform.create({}));

        return {
            auth,
            organization,
            previousGroup: previous.group,
            previousPeriod: previous.organizationPeriod,
            currentGroup: current.group,
            currentPeriod: current.organizationPeriod,
        };
    }

    test('A category grant reaches a group of the current period without passing a period', () => {
        const { auth, currentGroup } = setup();

        expect(auth.canAccessGroup(currentGroup, PermissionLevel.Full)).toBe(true);
    });

    test('A category grant reaches a group of a previous period when its period is passed', () => {
        const { auth, previousGroup, previousPeriod } = setup();

        // The backend resolves the categories in the group's own period, so the frontend must too
        expect(auth.canAccessGroup(previousGroup, PermissionLevel.Full, undefined, previousPeriod)).toBe(true);
    });

    test('A period of another group is ignored instead of answering for the wrong period', () => {
        const { auth, previousGroup, currentPeriod } = setup();

        expect(auth.canAccessGroup(previousGroup, PermissionLevel.Full, undefined, currentPeriod)).toBe(false);
    });
});

describe('ContextPermissions.canAccessSomeMembershipGroup', () => {
    const organizationId = '33333333-3333-4333-8333-333333333333';
    const categoryId = '44444444-4444-4444-8444-444444444444';
    const groupId = '55555555-5555-4555-8555-555555555555';

    /**
     * An organization with a single membership group inside a category.
     */
    function createAuth(permissions: Permissions) {
        const period = RegistrationPeriod.create({
            startDate: new Date(2025, 8, 1),
            endDate: new Date(2026, 7, 31),
        });

        const group = Group.create({
            id: groupId,
            organizationId,
            periodId: period.id,
            type: GroupType.Membership,
            settings: GroupSettings.create({ name: TranslatedString.create('Kapoenen') }),
        });

        const category = GroupCategory.create({
            id: categoryId,
            settings: GroupCategorySettings.create({ name: 'Leeftijdsgroepen' }),
            groupIds: [group.id],
        });

        const organization = Organization.create({
            id: organizationId,
            name: 'Test',
            uri: 'test',
            meta: OrganizationMetaData.create({}),
            period: OrganizationRegistrationPeriod.create({
                period,
                settings: OrganizationRegistrationPeriodSettings.create({ categories: [category] }),
                groups: [group],
            }),
        });

        const user = UserWithMembers.create({
            email: 'test@example.com',
            permissions: UserPermissions.create({
                organizationPermissions: new Map([[organizationId, permissions]]),
            }),
        });

        return new ContextPermissions(user, organization, Platform.create({}));
    }

    function createResources(resources: [PermissionsResourceType, string, ResourcePermissions][]) {
        const map = new Map<PermissionsResourceType, Map<string, ResourcePermissions>>();

        for (const [type, id, resource] of resources) {
            const existing = map.get(type) ?? new Map<string, ResourcePermissions>();
            existing.set(id, resource);
            map.set(type, existing);
        }

        return map;
    }

    test('Full access reaches the membership groups', () => {
        const auth = createAuth(Permissions.create({ level: PermissionLevel.Full }));

        expect(auth.canAccessSomeMembershipGroup()).toBe(true);
    });

    test('A category grant reaches the membership groups', () => {
        const auth = createAuth(Permissions.create({
            resources: createResources([
                [PermissionsResourceType.GroupCategories, categoryId, ResourcePermissions.create({ level: PermissionLevel.Read })],
            ]),
        }));

        expect(auth.canAccessSomeMembershipGroup()).toBe(true);
    });

    test('A grant on a group outside the current period still reaches the membership groups', () => {
        const auth = createAuth(Permissions.create({
            resources: createResources([
                // A group of a previous period: its id is not part of the organization's current period
                [PermissionsResourceType.Groups, '66666666-6666-4666-8666-666666666666', ResourcePermissions.create({ level: PermissionLevel.Read })],
            ]),
        }));

        expect(auth.canAccessSomeMembershipGroup()).toBe(true);
    });

    test('The right to create groups reaches the membership groups without holding any group', () => {
        const auth = createAuth(Permissions.create({
            resources: createResources([
                [PermissionsResourceType.GroupCategories, categoryId, ResourcePermissions.create({ level: PermissionLevel.None, accessRights: [AccessRight.OrganizationCreateGroups] })],
            ]),
        }));

        expect(auth.canAccessSomeMembershipGroup()).toBe(true);
    });

    test('Access to activities does not reach the membership groups', () => {
        const auth = createAuth(Permissions.create({
            resources: createResources([
                [PermissionsResourceType.Events, PermissionsResourceKey.All, ResourcePermissions.create({ level: PermissionLevel.Full })],
                // Organizing activities for a group doesn't come with access to its members
                [PermissionsResourceType.Groups, groupId, ResourcePermissions.create({ level: PermissionLevel.None, accessRights: [AccessRight.EventWrite] })],
            ]),
        }));

        expect(auth.canAccessSomeMembershipGroup()).toBe(false);
    });

    test('Access to webshops does not reach the membership groups', () => {
        const auth = createAuth(Permissions.create({
            resources: createResources([
                [PermissionsResourceType.Webshops, PermissionsResourceKey.All, ResourcePermissions.create({ level: PermissionLevel.Full })],
            ]),
        }));

        expect(auth.canAccessSomeMembershipGroup()).toBe(false);
    });
});

describe('ContextPermissions of the type of an event', () => {
    const typeId = 'rehearsal';

    function setup(grant: ResourcePermissions, { eventOrganizationId, periodId }: { eventOrganizationId?: null; periodId?: string } = {}) {
        const organization = Organization.create({ name: 'Demokoor' });
        const event = Event.create({
            organizationId: eventOrganizationId === undefined ? organization.id : eventOrganizationId,
            typeId,
            startDate: new Date(),
            endDate: new Date(),
        });
        const group = Group.create({ organizationId: organization.id, periodId: periodId ?? organization.period.period.id, type: GroupType.EventRegistration });
        group.event = event;
        const user = UserWithMembers.create({
            email: 'dirigent@example.com',
            permissions: UserPermissions.create({
                organizationPermissions: new Map([[organization.id, Permissions.create({
                    resources: new Map([[PermissionsResourceType.EventTypes, new Map([[typeId, grant]])]]),
                })]]),
            }),
        });
        return { auth: new ContextPermissions(user, organization, Platform.create({})), organization, event, group };
    }

    test.each([
        [PermissionLevel.Read, { read: true, write: false }],
        [PermissionLevel.Write, { read: true, write: true }],
    ])('%s access to the type gives the same access to the registrations of its events', (level, expected) => {
        const { auth, group, event, organization } = setup(ResourcePermissions.create({ level }));

        expect(auth.canAccessGroup(group, PermissionLevel.Read)).toBe(expected.read);
        expect(auth.canAccessGroup(group, PermissionLevel.Write)).toBe(expected.write);
        expect(auth.canWriteEventForOrganization(event, organization)).toBe(expected.write);
    });

    test('also for the waiting list, but not in another period', () => {
        const { auth, group, organization } = setup(ResourcePermissions.create({ level: PermissionLevel.Read }));
        const waitingList = Group.create({ organizationId: organization.id, periodId: group.periodId, type: GroupType.WaitingList });
        waitingList.parentGroup = group;

        expect(auth.canAccessGroup(group)).toBe(true);
        expect(auth.canAccessGroup(waitingList)).toBe(true);

        const other = setup(ResourcePermissions.create({ level: PermissionLevel.Full }), { periodId: 'other' });
        expect(other.auth.canAccessGroup(other.group)).toBe(false);
        expect(other.auth.canWriteEventForOrganization(other.event, other.organization)).toBe(true);
    });

    test('the right to create events gives no access to the events of others', () => {
        const { auth, group, event, organization } = setup(ResourcePermissions.create({ level: PermissionLevel.None, accessRights: [AccessRight.EventWrite] }));

        expect(auth.canAccessGroup(group)).toBe(false);
        expect(auth.canWriteEventForOrganization(event, organization)).toBe(false);
    });

    test('does not count for national events', () => {
        const { auth, group } = setup(ResourcePermissions.create({ level: PermissionLevel.Full }), { eventOrganizationId: null });

        expect(auth.canAccessGroup(group)).toBe(false);
    });
});

describe('ContextPermissions.hasMemberAccessRight', () => {
    function setup({ tagGrantsRight }: { tagGrantsRight: boolean }) {
        const platform = Platform.create({});
        const tag = OrganizationTag.create({ name: 'Gewest Gent' });
        platform.config.tags.push(tag);

        const taggedOrganization = Organization.create({ name: 'Getagd', meta: OrganizationMetaData.create({ tags: [tag.id] }) });
        const otherOrganization = Organization.create({ name: 'Zonder tag' });

        const family = new PlatformFamily({ platform });
        family.insertOrganization(taggedOrganization);
        family.insertOrganization(otherOrganization);

        const registeredAt = new Date(2025, 8, 1);
        const blob = MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({ firstName: 'Lotte', lastName: 'Peeters' }),
            registrations: [taggedOrganization, otherOrganization].map(organization => Registration.create({
                registeredAt,
                startDate: registeredAt,
                organizationId: organization.id,
                groupPrice: GroupPrice.create({}),
                group: Group.create({ organizationId: organization.id, settings: GroupSettings.create({}), periodId: 'period' }),
            })),
        });
        const member = new PlatformMember({ family, member: blob });
        family.add(member);

        const user = UserWithMembers.create({
            email: 'gewest@example.com',
            permissions: UserPermissions.create({
                globalPermissions: Permissions.create({
                    resources: new Map([[
                        PermissionsResourceType.OrganizationTags,
                        new Map([[tag.id, ResourcePermissions.create({
                            level: PermissionLevel.Read,
                            accessRights: tagGrantsRight ? [AccessRight.MemberViewJudicialRecord] : [],
                        })]]),
                    ]]),
                }),
            }),
        });

        return { platform, member, user, taggedOrganization, otherOrganization };
    }

    test('A right granted for the tag of one of the member\'s organizations counts outside that organization', () => {
        const { platform, member, user } = setup({ tagGrantsRight: true });
        const auth = new ContextPermissions(user, null, platform);

        expect(auth.hasAccessRight(AccessRight.MemberViewJudicialRecord)).toBe(false);
        expect(auth.hasMemberAccessRight(member, AccessRight.MemberViewJudicialRecord)).toBe(true);
    });

    test('Without the right on the tag the member is out of reach', () => {
        const { platform, member, user } = setup({ tagGrantsRight: false });
        const auth = new ContextPermissions(user, null, platform);

        expect(auth.hasMemberAccessRight(member, AccessRight.MemberViewJudicialRecord)).toBe(false);
    });

    test('Inside an organization only that organization\'s permissions count', () => {
        const { platform, member, user, taggedOrganization, otherOrganization } = setup({ tagGrantsRight: true });

        expect(new ContextPermissions(user, taggedOrganization, platform).hasMemberAccessRight(member, AccessRight.MemberViewJudicialRecord)).toBe(true);
        expect(new ContextPermissions(user, otherOrganization, platform).hasMemberAccessRight(member, AccessRight.MemberViewJudicialRecord)).toBe(false);
    });

    /** The lists, filters and exports of an organization ask `hasAccessRight`, so both have to agree. */
    test('Inside an organization a right of the platform counts for every member', () => {
        const { platform, member, otherOrganization } = setup({ tagGrantsRight: false });
        const role = PermissionRoleDetailed.create({ name: 'Strafregister', accessRights: [AccessRight.MemberViewJudicialRecord] });
        platform.privateConfig = PlatformPrivateConfig.create({ roles: [role] });

        const user = UserWithMembers.create({
            email: 'platform@example.com',
            permissions: UserPermissions.create({
                globalPermissions: Permissions.create({ level: PermissionLevel.Read, roles: [role] }),
            }),
        });
        const auth = new ContextPermissions(user, otherOrganization, platform);

        expect(auth.hasMemberAccessRight(member, AccessRight.MemberViewJudicialRecord)).toBe(true);
        expect(auth.hasAccessRight(AccessRight.MemberViewJudicialRecord)).toBe(true);
    });
});

describe('ContextPermissions.canReviewJudicialRecords', () => {
    /** The environment is loaded again before every test, which undoes this. */
    function setUserMode(userMode: typeof STAMHOOFD.userMode) {
        (STAMHOOFD as { userMode: typeof STAMHOOFD.userMode }).userMode = userMode;
    }

    /** The same role is offered by the platform and by the organization; the permissions decide which one holds. */
    function setup(permissions: (ids: { tagId: string; organizationId: string; role: PermissionRoleDetailed }) => UserPermissions) {
        const role = PermissionRoleDetailed.create({ name: 'Strafregister', accessRights: [AccessRight.MemberReviewJudicialRecord] });
        const platform = Platform.create({ privateConfig: PlatformPrivateConfig.create({ roles: [role] }) });
        const tag = OrganizationTag.create({ name: 'Gewest Gent' });
        platform.config.tags.push(tag);

        const organization = Organization.create({
            name: 'Getagd',
            meta: OrganizationMetaData.create({ tags: [tag.id] }),
            privateMeta: OrganizationPrivateMetaData.create({ roles: [role] }),
        });

        const user = UserWithMembers.create({
            email: 'beoordelaar@example.com',
            permissions: permissions({ tagId: tag.id, organizationId: organization.id, role }),
        });

        return {
            inOrganization: new ContextPermissions(user, organization, platform),
            inPlatform: new ContextPermissions(user, null, platform),
        };
    }

    const platformRole = ({ role }: { role: PermissionRoleDetailed }) => UserPermissions.create({
        globalPermissions: Permissions.create({ level: PermissionLevel.Read, roles: [role] }),
    });

    const tagRight = ({ tagId }: { tagId: string }) => UserPermissions.create({
        globalPermissions: Permissions.create({
            resources: new Map([[
                PermissionsResourceType.OrganizationTags,
                new Map([[tagId, ResourcePermissions.create({ level: PermissionLevel.Read, accessRights: [AccessRight.MemberReviewJudicialRecord] })]]),
            ]]),
        }),
    });

    const organizationRole = ({ organizationId, role }: { organizationId: string; role: PermissionRoleDetailed }) => UserPermissions.create({
        organizationPermissions: new Map([[organizationId, Permissions.create({ level: PermissionLevel.Read, roles: [role] })]]),
    });

    test('A role of the platform reviews inside an organization and on the platform', () => {
        setUserMode('platform');
        const { inOrganization, inPlatform } = setup(platformRole);

        expect(inOrganization.canReviewJudicialRecords()).toBe(true);
        expect(inPlatform.canReviewJudicialRecords()).toBe(true);
    });

    /** It does arrive on the organization's permissions, which is why the list cannot ask `hasAccessRight`. */
    test('A grant for the tag of the organization does not review in platform mode', () => {
        setUserMode('platform');
        const { inOrganization } = setup(tagRight);

        expect(inOrganization.hasAccessRight(AccessRight.MemberReviewJudicialRecord)).toBe(true);
        expect(inOrganization.canReviewJudicialRecords()).toBe(false);
    });

    test('A role of the organization reviews in organization mode only', () => {
        setUserMode('platform');
        expect(setup(organizationRole).inOrganization.canReviewJudicialRecords()).toBe(false);

        setUserMode('organization');
        expect(setup(organizationRole).inOrganization.canReviewJudicialRecords()).toBe(true);
    });
});

describe('ContextPermissions.canAccessMemberOfOrganization', () => {
    const { Read, Write, Full } = PermissionLevel;

    function setup(level: PermissionLevel, { type = GroupType.Membership, registeredElsewhere = false, isAdminApp = false } = {}) {
        const period = RegistrationPeriod.create({ startDate: new Date(2025, 8, 1), endDate: new Date(2026, 7, 31) });
        const createOrganization = () => {
            const id = crypto.randomUUID();
            const group = Group.create({ organizationId: id, periodId: period.id, type });
            return { group, organization: Organization.create({ id, name: 'Test', uri: id, period: OrganizationRegistrationPeriod.create({ period, groups: [group] }) }) };
        };
        const own = createOrganization();
        const other = createOrganization();
        const { group, organization } = registeredElsewhere ? other : own;
        const platform = Platform.create({});
        const member = new PlatformMember({
            member: MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({ firstName: 'Amira' }),
                users: [],
                registrations: [Registration.create({ group, groupPrice: GroupPrice.create({}), organizationId: organization.id, registeredAt: new Date(), memberId: '' })],
            }),
            family: new PlatformFamily({ platform }),
        });
        member.family.insertOrganization(own.organization);
        member.family.insertOrganization(other.organization);
        // Access to both organizations, so only where the member is registered makes the difference
        const permissions = (id: string) => Permissions.create({ resources: new Map([[PermissionsResourceType.Groups, new Map([[id, ResourcePermissions.create({ level })]])]]) });
        const user = UserWithMembers.create({
            email: 'test@example.com',
            permissions: UserPermissions.create({ organizationPermissions: new Map([own, other].map(o => [o.organization.id, permissions(o.group.id)])) }),
        });
        return { auth: new ContextPermissions(user, isAdminApp ? null : own.organization, platform), member };
    }

    test.each([
        ['a group with read access', setup(Read), Read, true],
        ['a group with read access, to change something', setup(Read), Write, false],
        ['a group with full access, to change something', setup(Full), Write, true],
        ['only an event', setup(Full, { type: GroupType.EventRegistration }), Read, false],
        ['only another organization', setup(Full, { registeredElsewhere: true }), Read, false],
        ['a group, in the admin app', setup(Full, { isAdminApp: true }), Read, false],
    ])('registered for %s', (_, { auth, member }, level, expected) => {
        expect(auth.canAccessMemberOfOrganization(member, level)).toBe(expected);
    });
});
