import { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import { judicialRecordFeatureFlag, Organization, OrganizationMetaData, OrganizationPrivateMetaData, OrganizationTag, PermissionRoleDetailed, Permissions, Platform, PlatformConfig, PlatformPrivateConfig, ResourcePermissions, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { beforeEach, describe, expect, test } from 'vitest';
import { canOpenJudicialRecords } from './judicialRecordsTab';

const role = PermissionRoleDetailed.create({ name: 'Strafregister', accessRights: [AccessRight.MemberReviewJudicialRecord] });

function setup({ withFeature, permissions }: { withFeature: boolean; permissions: (tag: OrganizationTag) => Permissions }) {
    const tag = OrganizationTag.create({ name: 'Gewest Gent' });
    const platform = Platform.create({
        config: PlatformConfig.create({ featureFlags: withFeature ? [judicialRecordFeatureFlag] : [], tags: [tag] }),
        privateConfig: PlatformPrivateConfig.create({ roles: [role] }),
    });
    const organization = Organization.create({ name: 'Getagd', meta: OrganizationMetaData.create({ tags: [tag.id] }) });
    const user = UserWithMembers.create({
        email: 'beoordelaar@example.com',
        permissions: UserPermissions.create({ globalPermissions: permissions(tag) }),
    });

    return {
        inAdmin: canOpenJudicialRecords({ auth: new ContextPermissions(user, null, platform), platform, organization: null }),
        inDashboard: canOpenJudicialRecords({ auth: new ContextPermissions(user, organization, platform), platform, organization }),
    };
}

const platformReviewer = () => Permissions.create({ level: PermissionLevel.Read, roles: [role] });

describe('userMode platform', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    test('a platform reviewer gets the extracts in the administration portal and in a dashboard', () => {
        expect(setup({ withFeature: true, permissions: platformReviewer })).toEqual({ inAdmin: true, inDashboard: true });
    });

    test('nobody gets them while the feature is off', () => {
        expect(setup({ withFeature: false, permissions: platformReviewer })).toEqual({ inAdmin: false, inDashboard: false });
    });

    test('a platform administrator who only reads members does not get them', () => {
        expect(setup({ withFeature: true, permissions: () => Permissions.create({ level: PermissionLevel.Read }) })).toEqual({ inAdmin: false, inDashboard: false });
    });

    test('a review right granted for an organization tag does not count', () => {
        const tagRight = (tag: OrganizationTag) => Permissions.create({
            resources: new Map([[
                PermissionsResourceType.OrganizationTags,
                new Map([[tag.id, ResourcePermissions.create({ level: PermissionLevel.Read, accessRights: [AccessRight.MemberReviewJudicialRecord] })]]),
            ]]),
        });

        expect(setup({ withFeature: true, permissions: tagRight })).toEqual({ inAdmin: false, inDashboard: false });
    });
});

describe('userMode organization', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    /** The organization turns the feature on for its own dashboard, and full access carries the review right here. */
    test('a full administrator gets them once the organization turned the feature on', () => {
        const platform = Platform.create({});
        const organization = Organization.create({ name: 'Eigen', privateMeta: OrganizationPrivateMetaData.create({}) });
        const user = UserWithMembers.create({
            email: 'beheerder@example.com',
            permissions: UserPermissions.create({ organizationPermissions: new Map([[organization.id, Permissions.create({ level: PermissionLevel.Full })]]) }),
        });
        const canOpen = () => canOpenJudicialRecords({ auth: new ContextPermissions(user, organization, platform), platform, organization });

        expect(canOpen()).toBe(false);

        organization.privateMeta!.featureFlags.push(judicialRecordFeatureFlag);
        expect(canOpen()).toBe(true);
    });
});
