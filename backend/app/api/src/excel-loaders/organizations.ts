import { ArrayDecoder, field } from '@stamhoofd/common-encoding';
import type { XlsxTransformerSheet } from '@stamhoofd/excel-writer';
import type { MemberWithUsersRegistrationsAndGroups } from '@stamhoofd/models';
import { Group, Member, MemberResponsibilityRecord, Platform } from '@stamhoofd/models';
import type {
    LimitedFilteredRequest,
    Platform as PlatformStruct,
    Premise,
} from '@stamhoofd/structures';
import {
    ExcelExportType,
    MemberResponsibilityRecord as MemberResponsibilityRecordStruct,
    MemberWithRegistrationsBlob,
    Organization as OrganizationStruct,
    PaginatedResponse,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { GetOrganizationsEndpoint } from '../endpoints/admin/organizations/GetOrganizationsEndpoint.js';
import { ExportToExcelEndpoint } from '../endpoints/global/files/ExportToExcelEndpoint.js';
import { AuthenticatedStructures } from '../helpers/AuthenticatedStructures.js';
import { Context } from '../helpers/Context.js';
import { XlsxTransformerColumnHelper } from '../helpers/XlsxTransformerColumnHelper.js';

class MemberResponsibilityRecordWithMember extends MemberResponsibilityRecordStruct {
    @field({ decoder: MemberWithRegistrationsBlob })
    member: MemberWithRegistrationsBlob;
}

class OrganizationWithResponsibilities extends OrganizationStruct {
    @field({ decoder: new ArrayDecoder(MemberResponsibilityRecordWithMember) })
    responsibilities: MemberResponsibilityRecordWithMember[];
}

class MemberResponsibilityRecordWithMemberAndOrganization extends MemberResponsibilityRecordWithMember {
    @field({ decoder: OrganizationWithResponsibilities })
    organization: OrganizationWithResponsibilities;
}

type Object = OrganizationWithResponsibilities;

// Assign to a typed variable to assure we have correct type checking in place
const getSheet = (platform: PlatformStruct): XlsxTransformerSheet<Object, Object> => ({
    id: 'organizations',
    name: $t('%wP'),
    columns: [
        {
            id: 'id',
            name: $t('%d'),
            width: 40,
            getValue: (object: Object) => ({
                value: object.id,
            }),
        },
        {
            id: 'uri',
            name: $t('%1O1'),
            width: 20,
            getValue: (object: Object) => ({
                value: object.uri,
            }),
        },
        {
            id: 'name',
            name: $t('%1Os'),
            width: 50,
            getValue: (object: Object) => ({
                value: object.name,
            }),
        },
        {
            id: 'tags',
            name: $t('%13'),
            width: 50,
            getValue: (object: Object) => {
                return {
                    value: object.meta.tags
                        .map(
                            (tag) =>
                                platform.config.tags.find((t) => t.id === tag)?.name ?? $t('%Gr'),
                        )
                        .join(', '),
                };
            },
        },
        XlsxTransformerColumnHelper.createAddressColumns<OrganizationStruct>({
            matchId: 'address',
            getAddress: (object) => object.address,
        }),
        {
            id: 'website',
            name: $t('%Zr2'),
            width: 50,
            getValue: (object: Object) => ({
                value: object.website,
            }),
        },
        // Dynamic records
        XlsxTransformerColumnHelper.createRecordAnswersColumns({
            matchId: 'recordAnswers',
            getRecordAnswers: (object: Object) => object.getRecordAnswers(),
            getRecordCategories: () => {
                return [...platform.config.organizationLevelRecordsConfiguration.recordCategories];
            },
        }),
    ],
});

const getResponsibilitiesSheet = (
    platform: PlatformStruct,
): XlsxTransformerSheet<Object, MemberResponsibilityRecordWithMemberAndOrganization> => ({
    id: 'responsibilities',
    name: $t('%7D'),
    transform(organization) {
        return organization.responsibilities.map((r) =>
            MemberResponsibilityRecordWithMemberAndOrganization.create({
                ...r,
                organization,
            }),
        );
    },
    columns: [
        {
            id: 'organization.id',
            name: $t('%d'),
            width: 35,
            getValue: (object: MemberResponsibilityRecordWithMemberAndOrganization) => ({
                value: object.organization.id,
            }),
        },
        {
            id: 'organization.uri',
            name: $t('%1O1'),
            width: 20,
            getValue: (object: MemberResponsibilityRecordWithMemberAndOrganization) => ({
                value: object.organization.uri,
            }),
        },
        {
            id: 'organization.name',
            name: $t('%CX'),
            width: 50,
            getValue: (object: MemberResponsibilityRecordWithMemberAndOrganization) => ({
                value: object.organization.name,
            }),
        },
        {
            id: 'responsibility.name',
            name: $t('%H2'),
            width: 50,
            getValue: (object: MemberResponsibilityRecordWithMemberAndOrganization) => {
                const responsibility =
                    platform.config.responsibilities.find(
                        (r) => r.id === object.responsibilityId,
                    ) ??
                    object.organization.privateMeta?.responsibilities.find(
                        (r) => r.id === object.responsibilityId,
                    );

                if (!responsibility) {
                    return {
                        value: $t('%wQ'),
                    };
                }

                return {
                    value:
                        responsibility.name +
                        (responsibility.isGroupBased
                            ? ' ' + $t('%wR') + ' ' + (object.group?.settings.name ?? $t('%wS'))
                            : ''),
                };
            },
        },
        {
            id: 'responsibility.member.firstName',
            name: $t('%1MT'),
            width: 30,
            getValue: (object: MemberResponsibilityRecordWithMemberAndOrganization) => ({
                value: object.member.firstName,
            }),
        },
        {
            id: 'responsibility.member.lastName',
            name: $t('%1MU'),
            width: 30,
            getValue: (object: MemberResponsibilityRecordWithMemberAndOrganization) => ({
                value: object.member.details.lastName,
            }),
        },
        {
            id: 'responsibility.member.email',
            name: $t('%wT'),
            width: 50,
            getValue: (object: MemberResponsibilityRecordWithMemberAndOrganization) => ({
                value: object.member.details.email,
            }),
        },
        XlsxTransformerColumnHelper.createAddressColumns<MemberResponsibilityRecordWithMemberAndOrganization>(
            {
                matchId: 'responsibility.member.address',
                getAddress: (object) =>
                    object.member.details.address ??
                    object.member.details.parents[0]?.address ??
                    object.member.details.parents[1]?.address ??
                    null,
            },
        ),
    ],
});

type PremiseWithOrganization = { organization: Object; premise: Premise };
const getPremisesSheet = (
    platform: PlatformStruct,
): XlsxTransformerSheet<Object, PremiseWithOrganization> => ({
    id: 'premises',
    name: $t('%6c'),
    transform(organization) {
        return (
            organization.privateMeta?.premises.map((r) => ({
                organization,
                premise: r,
            })) ?? []
        );
    },
    columns: [
        {
            id: 'organization.id',
            name: $t('%d'),
            width: 35,
            getValue: (object: PremiseWithOrganization) => ({
                value: object.organization.id,
            }),
        },
        {
            id: 'organization.uri',
            name: $t('%1O1'),
            width: 20,
            getValue: (object: PremiseWithOrganization) => ({
                value: object.organization.uri,
            }),
        },
        {
            id: 'organization.name',
            name: $t('%CX'),
            width: 50,
            getValue: (object: PremiseWithOrganization) => ({
                value: object.organization.name,
            }),
        },
        {
            id: 'premise.name',
            name: $t('%1Os'),
            width: 20,
            getValue: (object: PremiseWithOrganization) => ({
                value: object.premise.name,
            }),
        },
        {
            id: 'premise.type',
            name: $t('%1B'),
            width: 20,
            getValue: (object: PremiseWithOrganization) => {
                const ids = object.premise.premiseTypeIds;
                return {
                    value: ids
                        .map(
                            (id) =>
                                platform.config.premiseTypes.find((t) => t.id === id)?.name ??
                                $t('%Gr'),
                        )
                        .join(', '),
                };
            },
        },
        XlsxTransformerColumnHelper.createAddressColumns<PremiseWithOrganization>({
            matchId: 'premise.address',
            getAddress: (object) => object.premise.address,
        }),
    ],
});

ExportToExcelEndpoint.loaders.set(ExcelExportType.Organizations, {
    fetch: async (query: LimitedFilteredRequest) => {
        const { results: models, next } = await GetOrganizationsEndpoint.buildModels(query);
        const organizations = await AuthenticatedStructures.organizations(models);
        const organizationsById = new Map(organizations.map((o) => [o.id, o]));

        // In the app, premises are only visible in the settings of an organization, which require full access
        for (const model of models) {
            if (await Context.auth.hasFullAccess(model)) {
                continue;
            }
            const organization = organizationsById.get(model.id);
            if (organization?.privateMeta) {
                organization.privateMeta.premises = [];
            }
        }

        // Now load all responsibilities with members with an active responsibility for theses organizations
        const organizationIds = organizations.map((o) => o.id);
        const responsibilities = organizationIds.length
            ? await MemberResponsibilityRecord.select()
                  .where('organizationId', organizationIds)
                  .where(MemberResponsibilityRecord.whereActive)
                  .fetch()
            : [];

        // Load groups and members
        const groupIds = Formatter.uniqueArray(
            responsibilities.map((o) => o.groupId).filter((g) => g !== null),
        );
        const memberIds = Formatter.uniqueArray(
            responsibilities.map((o) => o.memberId).filter((m) => m !== null),
        );

        // Responsibilities of members the user can't open are left out: the sheet contains their contact details
        const members: MemberWithUsersRegistrationsAndGroups[] = [];
        for (const member of await Member.getBlobByIds(...memberIds)) {
            if (await Context.auth.canAccessMember(member, PermissionLevel.Read)) {
                members.push(member);
            }
        }
        const groups = await Group.getByIDs(...groupIds);
        const memberStructs = await AuthenticatedStructures.members(members);
        const membersById = new Map(memberStructs.map((m) => [m.id, m]));
        const groupStructs = await AuthenticatedStructures.groups(groups);
        const platform = await Platform.getSharedStruct();

        const mappedOrganizations = organizations.map((o) => {
            const resp = responsibilities.filter((r) => r.organizationId === o.id);

            const mappedResponsibilities = resp.flatMap((r) => {
                const member = membersById.get(r.memberId);
                if (!member) {
                    return [];
                }
                const group = groupStructs.find((g) => g.id === r.groupId);

                return [
                    MemberResponsibilityRecordWithMember.create({
                        ...r,
                        member: member,
                        group: group ? group : null,
                    }),
                ];
            });

            // Sort responsibilites by index in platform config
            // and, if the same, sort by order of default age group id if it has a group
            mappedResponsibilities.sort((a, b) => {
                const aIndex = platform.config.responsibilities.findIndex(
                    (r) => r.id === a.responsibilityId,
                );
                const bIndex = platform.config.responsibilities.findIndex(
                    (r) => r.id === b.responsibilityId,
                );

                const groupAIndex = platform.config.defaultAgeGroups.findIndex(
                    (g) => g.id === a.group?.defaultAgeGroupId,
                );
                const groupBIndex = platform.config.defaultAgeGroups.findIndex(
                    (g) => g.id === b.group?.defaultAgeGroupId,
                );

                return Sorter.stack(aIndex - bIndex, groupAIndex - groupBIndex);
            });

            return OrganizationWithResponsibilities.create({
                ...o,
                responsibilities: mappedResponsibilities,
            });
        });

        return new PaginatedResponse({
            results: mappedOrganizations,
            next,
        });
    },
    getSheets: (platform) => [
        getSheet(platform),
        getResponsibilitiesSheet(platform),
        getPremisesSheet(platform),
    ],
});
