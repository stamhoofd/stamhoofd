import type { Organization, User } from '@stamhoofd/models';
import {
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    Platform,
    PlatformResponsibilityFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import type {
    MemberResponsibility,
    MemberResponsibilityRecord,
    MemberWithRegistrationsBlob,
    Organization as OrganizationStruct,
} from '@stamhoofd/structures';
import {
    ExcelExportType,
    LimitedFilteredRequest,
    OrganizationTag,
    Permissions,
    Premise,
    ResourcePermissions,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { ExportToExcelEndpoint } from '../endpoints/global/files/ExportToExcelEndpoint.js';
import { ContextInstance } from '../helpers/Context.js';
import './organizations.js';

type ExportedOrganization = OrganizationStruct & {
    responsibilities: (MemberResponsibilityRecord & { member: MemberWithRegistrationsBlob })[];
};

describe('ExcelLoader.Organizations permissions', () => {
    const readTag = OrganizationTag.create({ name: 'Read region' });
    const fullTag = OrganizationTag.create({ name: 'Full region' });
    const otherTag = OrganizationTag.create({ name: 'Other region' });

    let originalTags: OrganizationTag[];
    let responsibility: MemberResponsibility;
    let readOrganization: Organization;
    let fullOrganization: Organization;
    let otherOrganization: Organization;

    const setPlatformTags = async (tags: OrganizationTag[]) => {
        const platform = await Platform.getForEditing();
        platform.config.tags = tags;
        await platform.save();
    };

    const createOrganization = async (tag: OrganizationTag) => {
        const organization = await new OrganizationFactory({ tags: [tag.id] }).create();
        organization.privateMeta.premises = [Premise.create({ name: 'Premise' })];
        await organization.save();
        return organization;
    };

    const createResponsible = async (options: {
        responsibleIn: Organization;
        registeredIn: Organization;
    }) => {
        const member = await new MemberFactory({}).create();
        await new RegistrationFactory({ member, organization: options.registeredIn }).create();
        await new MemberResponsibilityRecordFactory({
            member,
            responsibility,
            organizationId: options.responsibleIn.id,
        }).create();
        return member;
    };

    beforeAll(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        originalTags = (await Platform.getForEditing()).config.tags;
        await setPlatformTags([readTag, fullTag, otherTag]);
        responsibility = await new PlatformResponsibilityFactory({}).create();

        readOrganization = await createOrganization(readTag);
        fullOrganization = await createOrganization(fullTag);
        otherOrganization = await createOrganization(otherTag);
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    afterAll(async () => {
        await setPlatformTags(originalTags);
    });

    const exportAs = async (user: User) => {
        const response = await ContextInstance.startForUser(
            user,
            null,
            async () =>
                await ExportToExcelEndpoint.loaders.get(ExcelExportType.Organizations)!.fetch(
                    new LimitedFilteredRequest({
                        filter: {
                            id: {
                                $in: [
                                    readOrganization.id,
                                    fullOrganization.id,
                                    otherOrganization.id,
                                ],
                            },
                        },
                        limit: 100,
                    }),
                ),
        );
        return new Map(
            (response.results as ExportedOrganization[]).map((o) => [
                o.id,
                {
                    memberIds: o.responsibilities.map((r) => r.member.id),
                    premises: o.privateMeta?.premises.map((p) => p.name) ?? [],
                },
            ]),
        );
    };

    test('An admin with access to some tags only exports what they can open in the app', async () => {
        const readMember = await createResponsible({
            responsibleIn: readOrganization,
            registeredIn: readOrganization,
        });
        const inaccessibleMember = await createResponsible({
            responsibleIn: readOrganization,
            registeredIn: otherOrganization,
        });
        await createResponsible({
            responsibleIn: fullOrganization,
            registeredIn: otherOrganization,
        });

        const limitedAdmin = await new UserFactory({
            globalPermissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.OrganizationTags,
                        new Map([
                            [
                                readTag.id,
                                ResourcePermissions.create({ level: PermissionLevel.Read }),
                            ],
                            [
                                fullTag.id,
                                ResourcePermissions.create({ level: PermissionLevel.Full }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();

        expect(await exportAs(limitedAdmin)).toEqual(
            new Map([
                [readOrganization.id, { memberIds: [readMember.id], premises: [] }],
                [fullOrganization.id, { memberIds: [], premises: ['Premise'] }],
            ]),
        );

        const fullAdmin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const fullExport = await exportAs(fullAdmin);

        expect([...fullExport.keys()]).toIncludeSameMembers([
            readOrganization.id,
            fullOrganization.id,
            otherOrganization.id,
        ]);
        expect(fullExport.get(readOrganization.id)!.memberIds).toIncludeSameMembers([
            readMember.id,
            inaccessibleMember.id,
        ]);
        expect(fullExport.get(readOrganization.id)!.premises).toEqual(['Premise']);
    });

    test('Full access to the organization itself also gives access to its premises', async () => {
        const admin = await new UserFactory({
            organization: readOrganization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
            globalPermissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.OrganizationTags,
                        new Map([
                            [
                                readTag.id,
                                ResourcePermissions.create({ level: PermissionLevel.Read }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();

        const result = await exportAs(admin);
        expect([...result.keys()]).toEqual([readOrganization.id]);
        expect(result.get(readOrganization.id)!.premises).toEqual(['Premise']);
    });

    test('Users without read access to any organization tag cannot export', async () => {
        const organizationAdmin = await new UserFactory({
            organization: readOrganization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await expect(exportAs(organizationAdmin)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });
});
