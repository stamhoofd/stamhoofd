import { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import { judicialRecordFeatureFlag, MemberResponsibility, Organization, OrganizationPrivateMetaData, Permissions, Platform, PlatformConfig, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TestUtils } from '@stamhoofd/test-utils';
import { describe, expect, it } from 'vitest';
import { getSelectableWorkbook } from './getSelectableWorkbook';

describe('getSelectableWorkbook', () => {
    // The status column asks for the right to read the status
    const statusReader = UserWithMembers.create({ email: 'koepel@example.com', permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }) });
    const createResponsibility = (judicialRecordMinimumAge: number | null) => MemberResponsibility.create({ name: 'Leiding', judicialRecordMinimumAge });

    function getColumnIds({ platformAge, organizationAge }: { platformAge?: number | null; organizationAge?: number | null }) {
        const platform = Platform.create({
            config: PlatformConfig.create({
                responsibilities: platformAge === undefined ? [] : [createResponsibility(platformAge)],
                featureFlags: [judicialRecordFeatureFlag],
            }),
        });
        const organization = organizationAge === undefined
            ? null
            : Organization.create({
                    privateMeta: OrganizationPrivateMetaData.create({ responsibilities: [createResponsibility(organizationAge)], featureFlags: [judicialRecordFeatureFlag] }),
                });

        const workbook = getSelectableWorkbook(platform, organization, [], new ContextPermissions(statusReader, organization, platform));

        return workbook.sheets[0].columns.map(column => column.id);
    }

    it('offers the judicial record status of the member when a platform responsibility asks for an extract', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        expect(getColumnIds({ platformAge: 18 })).toContain('member.judicialRecordStatus');
    });

    it('offers the judicial record status when a responsibility of an individual organization asks for an extract', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        expect(getColumnIds({ platformAge: null, organizationAge: 18 })).toContain('member.judicialRecordStatus');
    });

    it('leaves out the judicial record status when no platform responsibility of a platform asks for an extract', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        expect(getColumnIds({ platformAge: null, organizationAge: null })).not.toContain('member.judicialRecordStatus');
        expect(getColumnIds({ platformAge: null, organizationAge: 18 })).not.toContain('member.judicialRecordStatus');
        expect(getColumnIds({})).not.toContain('member.judicialRecordStatus');
    });
});
