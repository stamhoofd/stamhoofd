import { ObjectData } from '@stamhoofd/common-encoding';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { AccessRightHelper } from './AccessRight.js';
import { MemberResponsibility } from './MemberResponsibility.js';
import { MemberResponsibilityRecordBase } from './members/MemberResponsibilityRecord.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    PermissionRole,
    PermissionRoleDetailed,
    PermissionRoleForResponsibility,
} from './PermissionRole.js';
import { Permissions } from './Permissions.js';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { PermissionsResourceKey } from './PermissionsResourceType.js';
import { Platform, PlatformConfig, PlatformPrivateConfig } from './Platform.js';
import { ResourcePermissions } from './ResourcePermissions.js';
import type { OrganizationForPermissionCalculation } from './UserPermissions.js';
import { UserPermissions } from './UserPermissions.js';

/**
 * Build the resources map that grants platform level permissions per organization tag.
 * The PermissionsResourceKey.All key means 'all tags'.
 */
function createTagResources(tagPermissions: Record<string, ResourcePermissions>) {
    return new Map([
        [PermissionsResourceType.OrganizationTags, new Map(Object.entries(tagPermissions))],
    ]);
}

/**
 * A user that only received permissions at the platform level, limited to specific organization tags.
 */
function createUserWithTagPermissions(
    tagPermissions: Record<string, ResourcePermissions>,
    organizationPermissions?: Record<string, Permissions>,
) {
    return UserPermissions.create({
        globalPermissions: Permissions.create({
            resources: createTagResources(tagPermissions),
        }),
        organizationPermissions: new Map(Object.entries(organizationPermissions ?? {})),
    });
}

function createPlatform(options?: {
    responsibilities?: MemberResponsibility[];
    roles?: PermissionRoleDetailed[];
}) {
    return Platform.create({
        config: PlatformConfig.create({
            responsibilities: options?.responsibilities ?? [],
        }),
        privateConfig: PlatformPrivateConfig.create({
            roles: options?.roles ?? [],
        }),
    });
}

function createOrganization(options?: {
    id?: string;
    tags?: string[];
    roles?: PermissionRoleDetailed[];
    responsibilities?: MemberResponsibility[];
}): OrganizationForPermissionCalculation {
    return {
        id: options?.id ?? 'organization-1',
        meta: {
            tags: options?.tags ?? [],
        },
        privateMeta: {
            roles: options?.roles ?? [],
            responsibilities: options?.responsibilities ?? [],
            inheritedResponsibilityRoles: [],
        },
    };
}

describe('Unit.UserPermissions', () => {
    describe('responsibilityEmailDomains', () => {
        const responsibility = MemberResponsibility.create({
            id: 'national-responsibility',
            name: 'Koepelbeheerder',
            organizationBased: false,
            permissions: PermissionRoleForResponsibility.create({
                responsibilityId: 'national-responsibility',
                level: PermissionLevel.Full,
            }),
        });

        const createPlatformWithDomains = (domains: string[]) => {
            const platform = createPlatform({ responsibilities: [responsibility] });
            platform.config.responsibilityEmailDomains = domains;
            return platform;
        };

        const createUser = (globalPermissions?: Partial<Permissions>) =>
            UserPermissions.create({
                globalPermissions: Permissions.create({
                    responsibilities: [
                        MemberResponsibilityRecordBase.create({
                            responsibilityId: responsibility.id,
                            memberId: 'member-1',
                            groupId: null,
                            startDate: new Date(0),
                            endDate: null,
                        }),
                    ],
                    ...globalPermissions,
                }),
            });

        test('platform responsibilities resolve to permissions for exactly matching email domains', () => {
            const platform = createPlatformWithDomains(['ksa.be']);
            const user = createUser();

            expect(user.forPlatform(platform, 'john@KSA.be')?.hasFullAccess()).toBe(true);
            expect(
                user
                    .forOrganization(createOrganization(), platform, 'john@ksa.be')
                    ?.hasFullAccess(),
            ).toBe(true);
        });

        test('platform responsibilities are ignored for other email domains, including subdomains', () => {
            const platform = createPlatformWithDomains(['ksa.be']);
            const user = createUser();

            for (const email of ['john@gmail.com', 'john@gent.ksa.be', null]) {
                expect(user.forPlatform(platform, email)).toBeNull();
                expect(user.forOrganization(createOrganization(), platform, email)).toBeNull();
            }

            // The stored responsibilities are not changed
            expect(user.globalPermissions!.responsibilities).toHaveLength(1);
        });

        test('other platform permissions are kept when responsibilities are ignored', () => {
            const platform = createPlatformWithDomains(['ksa.be']);
            const user = createUser({ level: PermissionLevel.Read });

            const result = user.forPlatform(platform, 'john@gmail.com');
            expect(result).not.toBeNull();
            expect(result!.hasReadAccess()).toBe(true);
            expect(result!.hasFullAccess()).toBe(false);
        });

        test('the private config is not needed to ignore platform responsibilities', () => {
            const platform = createPlatformWithDomains(['ksa.be']);
            platform.privateConfig = null;

            expect(createUser().forPlatform(platform, 'john@gmail.com')).toBeNull();
            expect(createUser().applicableGlobalPermissions(platform, 'john@gmail.com')).toBeNull();
            expect(
                createUser().applicableGlobalPermissions(platform, 'john@ksa.be')?.responsibilities,
            ).toHaveLength(1);
        });

        test('applicableGlobalPermissions keeps the other permissions', () => {
            const platform = createPlatformWithDomains(['ksa.be']);
            const user = createUser({ level: PermissionLevel.Read });

            const applicable = user.applicableGlobalPermissions(platform, 'john@gmail.com');
            expect(applicable?.level).toBe(PermissionLevel.Read);
            expect(applicable?.responsibilities).toHaveLength(0);

            // Nothing was removed from the stored permissions
            expect(user.globalPermissions?.responsibilities).toHaveLength(1);
        });

        test('no restrictions without domains', () => {
            const user = createUser();
            expect(
                user.forPlatform(createPlatformWithDomains([]), 'john@gmail.com')?.hasFullAccess(),
            ).toBe(true);
        });
    });

    describe('forPlatform', () => {
        test('returns null for a user without global permissions', () => {
            const userPermissions = UserPermissions.create({});
            expect(userPermissions.forPlatform(createPlatform(), null)).toBeNull();
        });

        test('grants the prohibited organization level access rights to full platform admins', () => {
            const prohibited = AccessRightHelper.prohibitedOrganizationLevelAccessRights();

            // Sanity check: without prohibited rights this test would be meaningless
            expect(prohibited.length).toBeGreaterThan(0);

            const userPermissions = UserPermissions.create({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
            });

            const result = userPermissions.forPlatform(createPlatform(), null);

            expect(result).not.toBeNull();
            expect(result!.hasFullAccess()).toBe(true);

            for (const right of prohibited) {
                expect(result!.accessRights).toContain(right);
                expect(result!.hasAccessRight(right)).toBe(true);
            }
        });

        test('does not grant the prohibited organization level access rights to platform users without full access', () => {
            const userPermissions = UserPermissions.create({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.Write,
                }),
            });

            const result = userPermissions.forPlatform(createPlatform(), null);

            expect(result).not.toBeNull();
            expect(result!.hasFullAccess()).toBe(false);

            for (const right of AccessRightHelper.prohibitedOrganizationLevelAccessRights()) {
                expect(result!.accessRights).not.toContain(right);
                expect(result!.hasAccessRight(right)).toBe(false);
            }
        });
    });

    describe('forOrganization', () => {
        test('inherits the platform level permissions of a matching tag by default', () => {
            const userPermissions = createUserWithTagPermissions({
                'tag-a': ResourcePermissions.create({
                    level: PermissionLevel.Write,
                    accessRights: [AccessRight.MemberManageNRN],
                }),
            });
            const platform = createPlatform();
            const organization = createOrganization({ tags: ['tag-a'] });

            for (const result of [
                userPermissions.forOrganization(organization, platform, null),
                userPermissions.forOrganization(organization, platform, null, {
                    inheritFromPlatform: true,
                }),
            ]) {
                expect(result).not.toBeNull();
                expect(result!.hasWriteAccess()).toBe(true);
                expect(result!.hasFullAccess()).toBe(false);
                expect(result!.hasAccessRight(AccessRight.MemberManageNRN)).toBe(true);
            }
        });

        test('does not inherit the platform level permissions when inheritFromPlatform is false', () => {
            const userPermissions = createUserWithTagPermissions({
                'tag-a': ResourcePermissions.create({
                    level: PermissionLevel.Write,
                    accessRights: [AccessRight.MemberManageNRN],
                }),
            });
            const platform = createPlatform();
            const organization = createOrganization({ tags: ['tag-a'] });

            // Same user and same organization as the test above, which does get access
            expect(
                userPermissions.forOrganization(organization, platform, null, {
                    inheritFromPlatform: false,
                }),
            ).toBeNull();
        });

        test('does not inherit the permissions of a tag the organization does not have', () => {
            const userPermissions = createUserWithTagPermissions({
                'tag-a': ResourcePermissions.create({
                    level: PermissionLevel.Write,
                }),
            });

            expect(
                userPermissions.forOrganization(
                    createOrganization({ tags: ['tag-b'] }),
                    createPlatform(),
                    null,
                ),
            ).toBeNull();
        });

        test('applies platform permissions granted on all tags to an organization without tags', () => {
            const userPermissions = createUserWithTagPermissions({
                [PermissionsResourceKey.All]: ResourcePermissions.create({
                    level: PermissionLevel.Read,
                }),
            });
            const platform = createPlatform();

            const untagged = userPermissions.forOrganization(
                createOrganization({ tags: [] }),
                platform,
                null,
            );
            expect(untagged).not.toBeNull();
            expect(untagged!.hasReadAccess()).toBe(true);
            expect(untagged!.hasWriteAccess()).toBe(false);

            // ...and to tagged organizations too
            const tagged = userPermissions.forOrganization(
                createOrganization({ tags: ['tag-a'] }),
                platform,
                null,
            );
            expect(tagged).not.toBeNull();
            expect(tagged!.hasReadAccess()).toBe(true);
        });

        test('applies legacy platform permissions stored with the empty string key to an organization without tags', () => {
            // Before version 418 the empty string was the key for 'all tags'
            const encoded = {
                globalPermissions: {
                    level: PermissionLevel.None,
                    resources: {
                        [PermissionsResourceType.OrganizationTags]: {
                            '': ResourcePermissions.create({ level: PermissionLevel.Read }).encode({
                                version: 417,
                            }),
                        },
                    },
                },
                organizationPermissions: {},
            };
            const userPermissions = UserPermissions.decode(
                new ObjectData(encoded, { version: 417 }),
            );

            const result = userPermissions.forOrganization(
                createOrganization({ tags: [] }),
                createPlatform(),
                null,
            );
            expect(result).not.toBeNull();
            expect(result!.hasReadAccess()).toBe(true);
            expect(result!.hasWriteAccess()).toBe(false);
        });

        test('does not apply platform permissions of a specific tag to an organization without tags', () => {
            const userPermissions = createUserWithTagPermissions({
                'tag-a': ResourcePermissions.create({
                    level: PermissionLevel.Read,
                }),
            });

            expect(
                userPermissions.forOrganization(
                    createOrganization({ tags: [] }),
                    createPlatform(),
                    null,
                ),
            ).toBeNull();
        });

        test('merges the permissions of all matching tags', () => {
            const userPermissions = createUserWithTagPermissions({
                'tag-a': ResourcePermissions.create({
                    level: PermissionLevel.Read,
                    accessRights: [AccessRight.MemberManageNRN],
                }),
                'tag-b': ResourcePermissions.create({
                    level: PermissionLevel.Write,
                    accessRights: [AccessRight.OrganizationEventNotificationReviewer],
                }),
                'tag-c': ResourcePermissions.create({
                    level: PermissionLevel.Full,
                }),
            });

            const result = userPermissions.forOrganization(
                createOrganization({ tags: ['tag-a', 'tag-b'] }),
                createPlatform(),
                null,
            );

            expect(result).not.toBeNull();

            // The highest level of all matching tags wins, the tag the organization doesn't have is ignored
            expect(result!.hasWriteAccess()).toBe(true);
            expect(result!.hasFullAccess()).toBe(false);

            expect(result!.hasAccessRight(AccessRight.MemberManageNRN)).toBe(true);
            expect(result!.hasAccessRight(AccessRight.OrganizationEventNotificationReviewer)).toBe(
                true,
            );
        });

        test('returns null when there are no inherited and no organization specific permissions', () => {
            const userPermissions = UserPermissions.create({
                globalPermissions: Permissions.create({}),
            });

            expect(
                userPermissions.forOrganization(
                    createOrganization({ tags: ['tag-a'] }),
                    createPlatform(),
                    null,
                ),
            ).toBeNull();
        });

        test('merges the organization specific permissions with the inherited permissions', () => {
            const userPermissions = createUserWithTagPermissions(
                {
                    'tag-a': ResourcePermissions.create({
                        level: PermissionLevel.Read,
                        accessRights: [AccessRight.OrganizationEventNotificationReviewer],
                    }),
                },
                {
                    'organization-1': Permissions.create({
                        level: PermissionLevel.Write,
                    }),
                },
            );
            const platform = createPlatform();
            const organization = createOrganization({ id: 'organization-1', tags: ['tag-a'] });

            const result = userPermissions.forOrganization(organization, platform, null);
            expect(result).not.toBeNull();

            // Write comes from the organization specific permissions, Read from the tag
            expect(result!.hasWriteAccess()).toBe(true);

            // Prohibited organization level access rights survive when they are inherited from the platform
            expect(result!.hasAccessRight(AccessRight.OrganizationEventNotificationReviewer)).toBe(
                true,
            );

            // Without inheriting, only the organization specific permissions remain
            const withoutInherit = userPermissions.forOrganization(organization, platform, null, {
                inheritFromPlatform: false,
            });
            expect(withoutInherit).not.toBeNull();
            expect(withoutInherit!.hasWriteAccess()).toBe(true);
            expect(
                withoutInherit!.hasAccessRight(AccessRight.OrganizationEventNotificationReviewer),
            ).toBe(false);
        });
    });

    describe('forWithoutInherit', () => {
        test('returns null when the user has no permissions for the organization', () => {
            const userPermissions = createUserWithTagPermissions({
                'tag-a': ResourcePermissions.create({
                    level: PermissionLevel.Full,
                }),
            });

            expect(
                userPermissions.forWithoutInherit(
                    createOrganization({ tags: ['tag-a'] }),
                    createPlatform(),
                ),
            ).toBeNull();
        });

        test('resolves responsibilities from the platform and ignores platform level tag permissions', () => {
            const responsibility = MemberResponsibility.create({
                id: 'responsibility-1',
                name: 'Functienaam',
                permissions: PermissionRoleForResponsibility.create({
                    responsibilityId: 'responsibility-1',
                    level: PermissionLevel.Write,
                    accessRights: [AccessRight.MemberManageNRN],
                }),
            });

            const userPermissions = createUserWithTagPermissions(
                {
                    'tag-a': ResourcePermissions.create({
                        level: PermissionLevel.Full,
                    }),
                },
                {
                    'organization-1': Permissions.create({
                        responsibilities: [
                            MemberResponsibilityRecordBase.create({
                                responsibilityId: responsibility.id,
                                memberId: 'member-1',
                                groupId: null,
                                startDate: new Date(0),
                                endDate: null,
                            }),
                        ],
                    }),
                },
            );

            const platform = createPlatform({ responsibilities: [responsibility] });
            const organization = createOrganization({ id: 'organization-1', tags: ['tag-a'] });

            const result = userPermissions.forWithoutInherit(organization, platform);
            expect(result).not.toBeNull();

            // The responsibility of the platform is resolved
            expect(result!.hasWriteAccess()).toBe(true);
            expect(result!.hasAccessRight(AccessRight.MemberManageNRN)).toBe(true);

            // ...but the full access of the tag is not inherited
            expect(result!.hasFullAccess()).toBe(false);

            // While forOrganization does inherit it
            expect(
                userPermissions.forOrganization(organization, platform, null)!.hasFullAccess(),
            ).toBe(true);
        });

        test('removes prohibited organization level access rights from organization roles', () => {
            const role = PermissionRoleDetailed.create({
                id: 'role-1',
                name: 'Rolnaam',
                level: PermissionLevel.Read,
                accessRights: [
                    AccessRight.OrganizationEventNotificationReviewer,
                    AccessRight.MemberManageNRN,
                ],
            });

            const userPermissions = UserPermissions.create({
                organizationPermissions: new Map([
                    [
                        'organization-1',
                        Permissions.create({
                            roles: [PermissionRole.create({ id: role.id, name: role.name })],
                        }),
                    ],
                ]),
            });

            const result = userPermissions.forWithoutInherit(
                createOrganization({ id: 'organization-1', roles: [role] }),
                createPlatform(),
            );

            expect(result).not.toBeNull();
            expect(result!.hasReadAccess()).toBe(true);
            expect(result!.hasAccessRight(AccessRight.MemberManageNRN)).toBe(true);
            expect(result!.hasAccessRight(AccessRight.OrganizationEventNotificationReviewer)).toBe(
                false,
            );

            // The original role is not altered
            expect(role.accessRights).toEqual([
                AccessRight.OrganizationEventNotificationReviewer,
                AccessRight.MemberManageNRN,
            ]);
        });

        test('an organization cannot grant the right to review judicial record extracts in platform mode', () => {
            // A review holds for every organization the member is registered in, so only the platform hands it out
            TestUtils.setEnvironment('userMode', 'platform');

            const role = PermissionRoleDetailed.create({
                id: 'role-1',
                name: 'Hoofdbeheerder',
                level: PermissionLevel.Full,
                accessRights: [AccessRight.MemberReviewJudicialRecord],
            });

            const userPermissions = UserPermissions.create({
                organizationPermissions: new Map([
                    [
                        'organization-1',
                        Permissions.create({
                            level: PermissionLevel.Full,
                            roles: [PermissionRole.create({ id: role.id, name: role.name })],
                        }),
                    ],
                ]),
            });

            const result = userPermissions.forWithoutInherit(
                createOrganization({ id: 'organization-1', roles: [role] }),
                createPlatform(),
            );

            expect(result).not.toBeNull();

            // Neither by naming it in a role, nor through the full access that grants every other right
            expect(result!.hasFullAccess()).toBe(true);
            expect(result!.hasAccessRight(AccessRight.MemberManageNRN)).toBe(true);
            expect(result!.hasAccessRight(AccessRight.MemberReviewJudicialRecord)).toBe(false);
        });

        test('an organization holds the right to review judicial record extracts in organization mode', () => {
            // There is no second organization for a review to bind, so leaving it platform-only would leave
            // nobody able to review at all.
            TestUtils.setEnvironment('userMode', 'organization');

            const userPermissions = UserPermissions.create({
                organizationPermissions: new Map([
                    [
                        'organization-1',
                        Permissions.create({
                            level: PermissionLevel.Full,
                        }),
                    ],
                ]),
            });

            const result = userPermissions.forWithoutInherit(
                createOrganization({ id: 'organization-1' }),
                createPlatform(),
            );

            expect(result).not.toBeNull();
            expect(result!.hasAccessRight(AccessRight.MemberReviewJudicialRecord)).toBe(true);
        });
    });
});
