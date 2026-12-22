import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { judicialRecordFeatureFlag } from '../helpers/judicialRecordFeature.js';
import { Organization } from '../Organization.js';
import { OrganizationPrivateMetaData } from '../OrganizationPrivateMetaData.js';
import { PermissionRoleDetailed } from '../PermissionRole.js';
import { Permissions } from '../Permissions.js';
import { Platform, PlatformConfig, PlatformPrivateConfig } from '../Platform.js';
import { UserPermissions } from '../UserPermissions.js';
import {
    NotificationAudience,
    NotificationType,
    NotificationTypeHelper,
} from './NotificationType.js';

describe('Unit.NotificationTypeHelper', () => {
    const platform = Platform.create({});

    const member = { email: 'member@example.com', permissions: null };
    const organizationAdmin = {
        email: 'organizationadmin@example.com',
        permissions: UserPermissions.create({
            organizationPermissions: new Map([
                ['organization-1', Permissions.create({ level: PermissionLevel.Read })],
            ]),
        }),
    };
    const platformAdmin = {
        email: 'platformadmin@example.com',
        permissions: UserPermissions.create({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }),
    };
    const limitedPlatformAdmin = {
        email: 'limitedplatformadmin@example.com',
        permissions: UserPermissions.create({
            globalPermissions: Permissions.create({ level: PermissionLevel.Read }),
        }),
    };

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('registration notifications are only relevant for administrators of an organization', () => {
        expect(NotificationTypeHelper.getRelevantTypes(member, platform)).toEqual([]);
        expect(NotificationTypeHelper.getRelevantTypes(organizationAdmin, platform)).toEqual([
            NotificationType.RegistrationCreated,
        ]);
        expect(NotificationTypeHelper.getRelevantTypes(platformAdmin, platform)).toEqual([]);
    });

    test.each([
        [NotificationAudience.Users, [true, true, true, true]],
        [NotificationAudience.OrganizationAdmins, [false, true, false, false]],
        [NotificationAudience.PlatformAdmins, [false, false, true, false]],
    ])(
        'audience %s is relevant for member, organization admin, full platform admin and limited platform admin: %j',
        (audience, expected) => {
            vi.spyOn(NotificationTypeHelper, 'getAudience').mockReturnValue(audience);

            const users = [member, organizationAdmin, platformAdmin, limitedPlatformAdmin];
            expect(
                users.map((user) =>
                    NotificationTypeHelper.isRelevantFor(
                        NotificationType.RegistrationCreated,
                        user,
                        platform,
                    ),
                ),
            ).toEqual(expected);
        },
    );

    describe('judicial record reviews', () => {
        const role = PermissionRoleDetailed.create({
            name: 'Strafregister',
            accessRights: [AccessRight.MemberReviewJudicialRecord],
        });
        const reviewer = Permissions.create({ level: PermissionLevel.Read, roles: [role] });
        const reader = Permissions.create({ level: PermissionLevel.Read });

        const platformWithFeature = Platform.create({
            config: PlatformConfig.create({ featureFlags: [judicialRecordFeatureFlag] }),
            privateConfig: PlatformPrivateConfig.create({ roles: [role] }),
        });
        const organization = Organization.create({
            id: 'organization-1',
            name: 'Organization',
            privateMeta: OrganizationPrivateMetaData.create({ roles: [role] }),
        });

        const isRelevant = (
            permissions: { global?: Permissions; organization?: Permissions },
            { feature = true, scope = null as Organization | null } = {},
        ) =>
            NotificationTypeHelper.isRelevantFor(
                NotificationType.JudicialRecordReviewRequested,
                {
                    email: 'reviewer@example.com',
                    permissions: UserPermissions.create({
                        globalPermissions: permissions.global ?? null,
                        organizationPermissions: new Map(
                            permissions.organization
                                ? [[organization.id, permissions.organization]]
                                : [],
                        ),
                    }),
                },
                feature ? platformWithFeature : platform,
                scope,
            );

        test('in platform mode only platform reviewers receive them', () => {
            TestUtils.setEnvironment('userMode', 'platform');

            expect(isRelevant({ global: reviewer })).toBe(true);
            expect(isRelevant({ global: reader })).toBe(false);
            expect(isRelevant({ global: reviewer }, { feature: false })).toBe(false);
            expect(isRelevant({ organization: reviewer }, { scope: organization })).toBe(false);
        });

        test('in organization mode the reviewers of the organization in scope receive them', () => {
            TestUtils.setEnvironment('userMode', 'organization');

            expect(isRelevant({ organization: reviewer }, { scope: organization })).toBe(true);
            expect(isRelevant({ organization: reader }, { scope: organization })).toBe(false);
            expect(isRelevant({ organization: reviewer })).toBe(false);
            expect(
                isRelevant({ organization: reviewer }, { feature: false, scope: organization }),
            ).toBe(false);
        });
    });

    test('isKnown accepts only existing types', () => {
        expect(NotificationTypeHelper.isKnown('registration.created')).toBe(true);
        expect(NotificationTypeHelper.isKnown('registration.deleted')).toBe(false);
    });
});
