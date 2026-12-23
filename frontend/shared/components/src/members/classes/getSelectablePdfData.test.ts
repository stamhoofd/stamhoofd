import { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import type { PlatformMember } from '@stamhoofd/structures';
import { judicialRecordFeatureFlag, JudicialRecordHelper, JudicialRecordStatus, MemberDetails, MemberResponsibility, MemberResponsibilityRecord, MembersBlob, MemberWithRegistrationsBlob, Organization, OrganizationPrivateMetaData, Permissions, Platform, PlatformConfig, PlatformFamily, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TestUtils } from '@stamhoofd/test-utils';
import { describe, expect, it } from 'vitest';
import { getSelectablePdfData } from './getSelectablePdfData';

describe('getSelectablePdfData', () => {
    // The status column asks for the right to read the status
    const statusReader = UserWithMembers.create({ email: 'koepel@example.com', permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }) });
    const createResponsibility = (judicialRecordMinimumAge: number | null) => MemberResponsibility.create({ name: 'Leiding', judicialRecordMinimumAge });

    function createContext({ platformAge, organizationAge }: { platformAge?: number | null; organizationAge?: number | null }) {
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

        return { platform, organization, auth: new ContextPermissions(statusReader, organization, platform) };
    }

    function getDataIds(options: { platformAge?: number | null; organizationAge?: number | null }) {
        return getSelectablePdfData(createContext(options)).map(data => data.id);
    }

    it('offers the judicial record status when a platform responsibility asks for an extract', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        expect(getDataIds({ platformAge: 18 })).toContain('judicialRecordStatus');
    });

    it('offers the judicial record status when a responsibility of an individual organization asks for an extract', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        expect(getDataIds({ platformAge: null, organizationAge: 18 })).toContain('judicialRecordStatus');
    });

    it('leaves out the judicial record status when no platform responsibility of a platform asks for an extract', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        expect(getDataIds({ platformAge: null, organizationAge: null })).not.toContain('judicialRecordStatus');
        expect(getDataIds({ platformAge: null, organizationAge: 18 })).not.toContain('judicialRecordStatus');
        expect(getDataIds({})).not.toContain('judicialRecordStatus');
    });

    it('exports the name of the status', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const responsibility = createResponsibility(18);
        const platform = Platform.create({ config: PlatformConfig.create({ responsibilities: [responsibility], featureFlags: [judicialRecordFeatureFlag] }) });
        const organization = Organization.create({});

        const memberBlob = MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({ firstName: 'John', lastName: 'Doe', birthDay: new Date('1990-01-01T00:00:00Z') }),
        });
        memberBlob.responsibilities = [MemberResponsibilityRecord.create({
            memberId: memberBlob.id,
            organizationId: organization.id,
            responsibilityId: responsibility.id,
            startDate: new Date('2025-09-01T00:00:00Z'),
        })];

        const member: PlatformMember = PlatformFamily.create(MembersBlob.create({
            organizations: [organization],
            members: [memberBlob],
        }), { platform, contextOrganization: organization }).members[0];

        const data = getSelectablePdfData({ platform, organization, auth: new ContextPermissions(statusReader, organization, platform) })
            .find(d => d.id === 'judicialRecordStatus');

        expect(data?.getValue(member)).toBe(JudicialRecordHelper.getStatusName(JudicialRecordStatus.Required));
    });
});
