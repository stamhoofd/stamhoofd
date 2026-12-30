import { logs, SeverityNumber } from '@opentelemetry/api';
import type { OneToManyRelation } from '@stamhoofd/node-database';
import type {
    AutoEncoderPatchType,
    ConvertArrayToPatchableArray,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import {
    isEmptyPatch,
    isPatchableArray,
    PatchableArray,
    PatchableArrayDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import type {
    MemberWithUsersAndRegistrations,
    MemberWithUsersRegistrationsAndGroups,
    Registration,
} from '@stamhoofd/models';
import {
    AuditLog,
    Group,
    Member,
    MemberFactory,
    MemberPlatformMembership,
    MemberResponsibilityRecord,
    Organization,
    Platform,
    RateLimiter,
    RegistrationPeriod,
} from '@stamhoofd/models';
import { DocumentService } from '../../../services/DocumentService.js';
import type { MemberResponsibility, MembersBlob } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogSource,
    AuditLogType,
    EmergencyContact,
    GroupType,
    MemberDetails,
    MemberWithRegistrationsBlob,
    Parent,
    PlatformMembershipTypeBehaviour,
    SetupStepType,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { Email } from '@stamhoofd/email';
import { QueueHandler } from '@stamhoofd/queues';
import { SQL, SQLWhereSign } from '@stamhoofd/node-sql';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { MembershipCharger } from '../../../helpers/MembershipCharger.js';
import { MemberUserSyncer } from '../../../helpers/MemberUserSyncer.js';
import { SetupStepUpdater } from '../../../helpers/SetupStepUpdater.js';
import {
    didUitpasReviewChange,
    updateMemberDetailsUitpasNumber,
    updateMemberDetailsUitpasNumberForPatch,
} from '../../../helpers/updateMemberDetailsUitpasNumber.js';
import { MemberDeletionService } from '../../../services/MemberDeletionService.js';
import { MemberNumberService } from '../../../services/MemberNumberService.js';
import { PlatformMembershipService } from '../../../services/PlatformMembershipService.js';
import { MemberVisibilityService } from '../../../services/MemberVisibilityService.js';
import { ProfilePictureService } from '../../../services/ProfilePictureService.js';
import { shouldCheckIfMemberIsDuplicateForPatch } from './shouldCheckIfMemberIsDuplicate.js';
import { throwIfDrasticMemberDetailsChange } from './throwIfDrasticMemberDetailsChange.js';
import { mergeMemberDetails, mergeTwoMembers } from '../../../helpers/MemberMerger.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>;
type ResponseBody = MembersBlob;

const MINUTES = 60 * 1000;
const HOURS = 60 * MINUTES;

export const securityCodeLimiter = new RateLimiter({
    limits: [
        {
            // this makes sure accidental enters block maximum 15 minutes and not the whole day
            limit: 5,
            duration: 15 * MINUTES,
        },
        {
            limit: 12,
            duration: 24 * HOURS,
        },
    ],
});

export const duplicateCheckLimiter = new RateLimiter({
    limits: [
        {
            // Max 5 requests per 5 minutes
            limit: 5,
            duration: 5 * MINUTES,
        },
        {
            // Max 10 requests per 10 minutes
            limit: 10,
            duration: 10 * MINUTES,
        },
        {
            // Max 15 requests per day
            limit: 15,
            duration: 24 * HOURS,
        },
    ],
});

/**
 * A where clause that matches memberships whose [startDate, endDate] range overlaps
 * with the given [startDate, endDate] range.
 */
function membershipDateRangeOverlaps(startDate: Date, endDate: Date) {
    return SQL.where(
        SQL.where('startDate', SQLWhereSign.LessEqual, startDate).and(
            'endDate',
            SQLWhereSign.GreaterEqual,
            startDate,
        ),
    )
        .or(
            SQL.where('startDate', SQLWhereSign.LessEqual, endDate).and(
                'endDate',
                SQLWhereSign.GreaterEqual,
                endDate,
            ),
        )
        .or(
            SQL.where('startDate', SQLWhereSign.GreaterEqual, startDate).and(
                'endDate',
                SQLWhereSign.LessEqual,
                endDate,
            ),
        );
}

/**
 * One endpoint to create, patch and delete members and their registrations and payments
 */

export class PatchOrganizationMembersEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new PatchableArrayDecoder(
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        MemberWithRegistrationsBlob as any,
        MemberWithRegistrationsBlob.patchType(),
        StringDecoder,
    ) as any as Decoder<ConvertArrayToPatchableArray<MemberWithRegistrationsBlob[]>>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/organization/members', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    private static throwDuplicateMemberNumberError(error: unknown): never {
        if (
            error instanceof Error &&
            'code' in error &&
            error.code === 'ER_DUP_ENTRY' &&
            // Only the original MySQL error names the index
            error.cause instanceof Error &&
            error.cause.message.includes('memberNumber')
        ) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Member number already in use',
                human: $t('%1Oe'),
                field: 'details.memberNumber',
            });
        }
        throw error;
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (organization) {
            if (!(await Context.auth.hasSomeAccess(organization.id))) {
                throw Context.auth.error();
            }
        } else {
            if (!Context.auth.hasSomePlatformAccess()) {
                throw Context.auth.error();
            }
        }

        const members: MemberWithUsersRegistrationsAndGroups[] = [];

        const platform = await Platform.getShared();

        const updateMembershipMemberIds = new Set<string>();
        const updateMembershipsForOrganizations = new Set<string>();

        // Loop all members one by one
        for (const put of request.body.getPuts()) {
            const struct = put.put;
            let member = new Member()
                .setManyRelation(
                    Member.registrations as any as OneToManyRelation<
                        'registrations',
                        Member,
                        Registration & { group: Group }
                    >,
                    [],
                )
                .setManyRelation(Member.users, []);
            if (await Member.getByID(struct.id)) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'A member with this id already exists',
                    human: $t('%Zto'),
                    field: 'id',
                    statusCode: 400,
                });
            }
            member.id = struct.id;

            if (organization && STAMHOOFD.userMode !== 'platform') {
                member.organizationId = organization.id;
            }
            const securityCode = struct.details.securityCode; // will get cleared after the filter
            Context.auth.filterMemberPut(member, struct, { asUserManager: false });

            await updateMemberDetailsUitpasNumber(struct.details);
            struct.details.cleanData();
            member.details = struct.details;
            member.details.profilePicture = await ProfilePictureService.validateChange(
                null,
                member.details.profilePicture,
            );
            MemberVisibilityService.validateNew(member.details);

            PatchOrganizationMembersEndpoint.throwIfTooManyTaxDependentParents(member.details);

            const duplicate = await PatchOrganizationMembersEndpoint.checkDuplicate(
                member,
                securityCode,
                'put',
            );
            if (duplicate) {
                // Merge data
                member = duplicate;
            }

            if (STAMHOOFD.userMode !== 'platform' && !member.organizationId) {
                throw new SimpleError({
                    code: 'missing_organization',
                    message: 'Missing organization',
                    human: $t('%Di'),
                    statusCode: 400,
                });
            }

            /**
             * In development mode, we allow some secret usernames to create fake data
             */
            if (
                (STAMHOOFD.environment === 'development' || STAMHOOFD.environment === 'staging') &&
                organization
            ) {
                if (
                    member.details.firstName.toLocaleLowerCase() === 'create' &&
                    parseInt(member.details.lastName) > 0
                ) {
                    const count = parseInt(member.details.lastName);
                    await this.createDummyMembers(organization, count);

                    // Skip creating this member
                    continue;
                }
            }

            try {
                await member.save();
            } catch (error) {
                PatchOrganizationMembersEndpoint.throwDuplicateMemberNumberError(error);
            }

            // We risk creating a new member without being able to access it manually afterwards
            // Cache access to this member temporarily in memory. Only after a successful save: the id is chosen by the client.
            // Not for an existing member: that would give access to data the user can't access.
            if (!duplicate) {
                await Context.auth.temporarilyGrantMemberAccess(member, PermissionLevel.Full);
            }

            members.push(member);
            updateMembershipMemberIds.add(member.id);

            // Auto link users based on data
            await MemberUserSyncer.onChangeMember(member);
        }

        let shouldUpdateSetupSteps = false;

        // Loop all members one by one
        for (let patch of request.body.getPatches()) {
            const member =
                members.find((m) => m.id === patch.id) ??
                (await Member.getWithRegistrations(patch.id));
            const securityCode = patch.details?.securityCode; // will get cleared after the filter

            if (!member) {
                throw Context.auth.memberNotFoundOrNoAccess();
            }

            await PatchOrganizationMembersEndpoint.checkCanAccessMember(
                member,
                securityCode,
                'direct',
            );

            patch = await Context.auth.filterMemberPatch(member, patch);
            const originalDetails = member.details.clone();

            let shouldCheckDuplicate = false;

            if (patch.details) {
                if (patch.details.isPut()) {
                    throw new SimpleError({
                        code: 'not_allowed',
                        message: 'Cannot override details',
                        human: $t('%Dj'),
                        field: 'details',
                    });
                }

                shouldCheckDuplicate = shouldCheckIfMemberIsDuplicateForPatch(
                    patch,
                    originalDetails,
                );

                // Only full-permission admins may drastically change the name or birth date of an existing member
                if (!(await Context.auth.canAccessMember(member, PermissionLevel.Full))) {
                    throwIfDrasticMemberDetailsChange(patch.details, originalDetails);
                }

                const wasReduced = member.details.shouldApplyReducedPrice;

                const originalReviewTimes = member.details.reviewTimes;
                const previousUitpasNumber =
                    member.details.uitpasNumberDetails?.uitpasNumber ?? null;
                const previousTaxDependentCount =
                    PatchOrganizationMembersEndpoint.countTaxDependentParents(member.details);
                member.details.patchOrPut(patch.details);
                member.details.profilePicture = await ProfilePictureService.validateChange(
                    originalDetails.profilePicture,
                    member.details.profilePicture,
                );
                MemberVisibilityService.validateAdministratorChange(
                    member.details,
                    originalDetails,
                );

                if (
                    patch.details.uitpasNumberDetails ||
                    didUitpasReviewChange(patch.details.reviewTimes, originalReviewTimes)
                ) {
                    await updateMemberDetailsUitpasNumberForPatch(
                        member.id,
                        member.details,
                        previousUitpasNumber,
                    );
                }

                member.details.cleanData();
                PatchOrganizationMembersEndpoint.throwIfTooManyTaxDependentParents(
                    member.details,
                    previousTaxDependentCount,
                );

                if (wasReduced !== member.details.shouldApplyReducedPrice) {
                    updateMembershipMemberIds.add(member.id);
                }
            }

            if (shouldCheckDuplicate) {
                const duplicate = await PatchOrganizationMembersEndpoint.checkDuplicate(
                    member,
                    securityCode,
                    'patch',
                );

                if (duplicate) {
                    // Remove the member from the list
                    const iii = members.findIndex((m) => m.id === member.id);
                    if (iii !== -1) {
                        members.splice(iii, 1);
                    }

                    // Add new
                    members.push(duplicate);

                    await ProfilePictureService.onChangeMember(
                        duplicate,
                        originalDetails.profilePicture,
                    );
                    await MemberUserSyncer.onChangeMember(duplicate);
                    await DocumentService.updateForMember(duplicate);
                    continue;
                }
            }

            try {
                await member.save();
            } catch (error) {
                PatchOrganizationMembersEndpoint.throwDuplicateMemberNumberError(error);
            }
            await ProfilePictureService.onChangeMember(member, originalDetails.profilePicture);

            // If parents changed or emergeny contacts: fetch family and merge data
            if (
                patch.details &&
                (!isEmptyPatch(patch.details?.parents) ||
                    !isEmptyPatch(patch.details?.emergencyContacts))
            ) {
                await PatchOrganizationMembersEndpoint.mergeDuplicateRelations(
                    member,
                    patch.details,
                );
            }

            // Update documents
            await DocumentService.updateForMember(member);

            // Update responsibilities
            for (const patchResponsibility of patch.responsibilities.getPatches()) {
                if (
                    !Context.auth.hasPlatformFullAccess() &&
                    !(organization && (await Context.auth.hasFullAccess(organization.id)))
                ) {
                    throw Context.auth.error($t('%Dk'));
                }

                const responsibilityRecord = await MemberResponsibilityRecord.getByID(
                    patchResponsibility.id,
                );
                if (
                    !responsibilityRecord ||
                    responsibilityRecord.memberId !== member.id ||
                    (organization && responsibilityRecord.organizationId !== organization.id)
                ) {
                    throw new SimpleError({
                        code: 'permission_denied',
                        message: "You don't have permissions to access this endpoint",
                        human: $t('%Dl'),
                    });
                }

                const responsibility = platform.config.responsibilities.find(
                    (r) => r.id === patchResponsibility.responsibilityId,
                );

                if (
                    responsibility &&
                    !responsibility.organizationBased &&
                    !Context.auth.hasPlatformFullAccess()
                ) {
                    throw Context.auth.error($t('%Dm'));
                }

                // Allow patching begin and end date
                if (patchResponsibility.endDate !== undefined) {
                    if (responsibilityRecord.endDate) {
                        if (!Context.auth.hasPlatformFullAccess()) {
                            throw Context.auth.error($t('%Dn'));
                        }
                    }
                    responsibilityRecord.endDate = patchResponsibility.endDate;
                }

                if (patchResponsibility.startDate !== undefined) {
                    if (patchResponsibility.startDate.getTime() > Date.now() + 5 * 60 * 1000) {
                        throw Context.auth.error($t('%Do'));
                    }
                    if (patchResponsibility.startDate.getTime() > Date.now()) {
                        patchResponsibility.startDate = new Date(); // force now
                    }

                    const daysDiff = Math.abs(
                        (new Date().getTime() - patchResponsibility.startDate.getTime()) /
                            (1000 * 60 * 60 * 24),
                    );

                    if (daysDiff > 60 && !Context.auth.hasPlatformFullAccess()) {
                        throw Context.auth.error($t('%Dp'));
                    }
                    responsibilityRecord.startDate = patchResponsibility.startDate;
                }

                // Check maximum
                if (responsibility) {
                    await this.checkResponsbilityLimits(responsibilityRecord, responsibility);
                }

                await responsibilityRecord.save();
                shouldUpdateSetupSteps = true;
            }

            // Create responsibilities
            const responsibilitiesPuts = patch.responsibilities.getPuts();
            for (let i = 0; i < responsibilitiesPuts.length; i++) {
                const { put } = responsibilitiesPuts[i];

                // Filter duplicate responsibilities
                if (
                    responsibilitiesPuts.findLastIndex(
                        (responsibility) =>
                            responsibility.put.responsibilityId === put.responsibilityId &&
                            responsibility.put.groupId === put.groupId &&
                            responsibility.put.organizationId === put.organizationId,
                    ) !== i
                ) {
                    continue;
                }

                // Filter existing responsibilities
                const existingResponsibilities = await MemberResponsibilityRecord.select()
                    .where('memberId', member.id)
                    .where(SQL.where('endDate', null).or('endDate', '>', new Date()))
                    .fetch();

                if (
                    existingResponsibilities.find(
                        (r) =>
                            r.responsibilityId === put.responsibilityId &&
                            r.groupId === put.groupId &&
                            r.organizationId === put.organizationId,
                    )
                ) {
                    continue;
                }

                if (
                    !Context.auth.hasPlatformFullAccess() &&
                    !(organization && (await Context.auth.hasFullAccess(organization.id)))
                ) {
                    throw Context.auth.error($t('%Dk'));
                }

                const platformResponsibility = platform.config.responsibilities.find(
                    (r) => r.id === put.responsibilityId,
                );
                const org =
                    organization ??
                    (put.organizationId ? await Organization.getByID(put.organizationId) : null);

                if (!org && put.organizationId) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Invalid organization',
                        human: $t('%Dq'),
                        field: 'organizationId',
                    });
                }
                const responsibility =
                    platformResponsibility ??
                    org?.privateMeta.responsibilities.find((r) => r.id === put.responsibilityId);

                if (!responsibility) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Invalid responsibility',
                        human: $t('%Dr'),
                        field: 'responsibilityId',
                    });
                }

                if (!org && responsibility.organizationBased) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Invalid organization',
                        human: $t('%Ds'),
                        field: 'organizationId',
                    });
                }

                const hasRegistration = member.registrations.some((registration) => {
                    if (platformResponsibility) {
                        if (registration.group.defaultAgeGroupId === null) {
                            return false;
                        }
                    }

                    if (org) {
                        if (registration.periodId !== org.periodId) {
                            return false;
                        }
                    } else {
                        if (registration.periodId !== platform.periodIdIfPlatform) {
                            return false;
                        }
                    }
                    return (
                        registration.deactivatedAt === null &&
                        registration.registeredAt !== null &&
                        registration.group.type === GroupType.Membership
                    );
                });

                if (!hasRegistration) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Invalid organization',
                        human: platformResponsibility ? $t('%1B9') : $t('%8G'),
                    });
                }

                const model = new MemberResponsibilityRecord();
                model.memberId = member.id;
                model.responsibilityId = responsibility.id;
                model.organizationId = org?.id ?? null;

                if (
                    responsibility.organizationTagIds !== null &&
                    (!org || !org.meta.matchTags(responsibility.organizationTagIds))
                ) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Invalid organization',
                        human: $t('%Dt'),
                        field: 'organizationId',
                    });
                }

                if (responsibility.defaultAgeGroupIds !== null) {
                    if (!put.groupId) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Missing groupId',
                            human: $t('%Du'),
                            field: 'groupId',
                        });
                    }

                    const group = await Group.getByID(put.groupId);
                    if (!group || group.organizationId !== model.organizationId) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid groupId',
                            human: $t('%Dv'),
                            field: 'groupId',
                        });
                    }

                    if (
                        group.defaultAgeGroupId === null ||
                        !responsibility.defaultAgeGroupIds.includes(group.defaultAgeGroupId)
                    ) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid groupId',
                            human: $t('%Dw'),
                            field: 'groupId',
                        });
                    }

                    model.groupId = group.id;
                }

                // Allow patching begin and end date
                model.endDate = put.endDate;

                if (put.startDate.getTime() > Date.now() + 5 * 60 * 1000) {
                    throw Context.auth.error($t('%Do'));
                }

                if (put.startDate.getTime() > Date.now()) {
                    put.startDate = new Date(); // force now
                }

                if (put.endDate && put.endDate > new Date(Date.now() + 60 * 1000)) {
                    throw Context.auth.error($t('%Dx'));
                }

                model.startDate = put.startDate;

                // Check maximum
                await this.checkResponsbilityLimits(model, responsibility);

                await model.save();
                shouldUpdateSetupSteps = true;
            }

            // Auto link users based on data
            await MemberUserSyncer.onChangeMember(member);

            if (
                patch.details?.language !== undefined &&
                patch.details.language !== originalDetails.language
            ) {
                for (const user of member.users) {
                    if (user.language !== member.details.language) {
                        user.language = member.details.language;
                        await user.save();
                    }
                }
            }

            // Allow to remove access for certain users
            for (const id of patch.users.getDeletes()) {
                const user = member.users.find((u) => u.id === id);
                if (!user) {
                    // Ignore silently
                    continue;
                }

                if (MemberUserSyncer.doesEmailHaveAccess(member.details, user.email)) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Invalid email',
                        human: $t('%Dy'),
                    });
                }

                // Remove access
                await MemberUserSyncer.unlinkUser(user, member);
            }

            // Add platform memberships
            for (const { put } of patch.platformMemberships.getPuts()) {
                if (put.periodId !== platform.periodId) {
                    const period = await RegistrationPeriod.getByID(put.periodId);

                    if (!period) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid period',
                            human: Context.i18n.$t('%A9'),
                            field: 'periodId',
                        });
                    }

                    if (period?.locked) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid period',
                            human: Context.i18n.$t('%AA', {
                                period: period?.getBaseStructure().name,
                            }),
                            field: 'periodId',
                        });
                    }
                }

                if (organization && put.organizationId !== organization.id) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Invalid organization',
                        human: $t('%Dz'),
                        field: 'organizationId',
                    });
                }

                if (!(await Context.auth.hasFullAccess(put.organizationId))) {
                    throw Context.auth.error($t('%E0'));
                }

                const putForOrganization = await Context.auth.getOrganization(put.organizationId);

                const membershipType = platform.config.membershipTypes.find(
                    (t) => t.id === put.membershipTypeId,
                );

                if (!membershipType) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'membershipTypeId',
                        message: 'Invalid membership type',
                        human: $t('%E1'),
                    });
                }

                const organizationTags = putForOrganization.meta.tags ?? [];
                const memberDefaultAgeGroupIds: string[] = [];

                for (const r of member.registrations) {
                    if (
                        r.periodId !== put.periodId ||
                        r.deactivatedAt !== null ||
                        r.registeredAt === null ||
                        r.group.defaultAgeGroupId === null
                    ) {
                        continue;
                    }

                    memberDefaultAgeGroupIds.push(r.group.defaultAgeGroupId);
                }

                const isEnabled = membershipType.isEnabled(
                    organizationTags,
                    memberDefaultAgeGroupIds,
                );

                if (!isEnabled) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'membershipTypeId',
                        message: 'Invalid membership type',
                        human: $t('%E2'),
                    });
                }

                const membership = new MemberPlatformMembership();
                membership.id = put.id;
                membership.memberId = member.id;
                membership.membershipTypeId = put.membershipTypeId;
                membership.organizationId = put.organizationId;
                membership.periodId = put.periodId;

                membership.startDate = put.startDate;
                membership.endDate = put.endDate;
                membership.expireDate = put.expireDate;
                membership.locked = false;

                // Correct price and dates
                await PlatformMembershipService.calculatePrice(membership, member);

                const incompatible = await MemberPlatformMembership.select()
                    .where('memberId', member.id)
                    .whereNot('membershipTypeId', put.membershipTypeId) // same type is checked later and might be auto-deleted
                    .where('periodId', put.periodId)
                    .where('deletedAt', null)
                    .where(membershipDateRangeOverlaps(put.startDate, put.endDate))
                    .first(false);

                if (incompatible) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'membershipTypeId',
                        message: 'Overlapping membership type',
                        human: $t('%Zd9'),
                    });
                }

                // Not overlapping, but in same period.
                if (membershipType.incompatibleMembershipTypeIds.length > 0) {
                    const incompatible = await MemberPlatformMembership.select()
                        .where('memberId', member.id)
                        .where('membershipTypeId', membershipType.incompatibleMembershipTypeIds)
                        .where('periodId', put.periodId)
                        .where('deletedAt', null)
                        .first(false);

                    if (incompatible) {
                        if (incompatible.locked) {
                            throw new SimpleError({
                                code: 'invalid_field',
                                field: 'membershipTypeId',
                                message: 'Incompatible locked membership type',
                                human: $t('%Zd1'),
                            });
                        }
                        if (incompatible.generated) {
                            throw new SimpleError({
                                code: 'invalid_field',
                                field: 'membershipTypeId',
                                message: 'Incompatible generated membership type',
                                human: $t('%Zcx'),
                            });
                        }
                        throw new SimpleError({
                            code: 'invalid_field',
                            field: 'membershipTypeId',
                            message: 'Incompatible membership type',
                            human: $t('%ZdA'),
                        });
                    }
                }

                // Check duplicate memberships after correcting the dates
                const existing = await MemberPlatformMembership.select()
                    .where('memberId', member.id)
                    .where('membershipTypeId', put.membershipTypeId)
                    .where('periodId', put.periodId)
                    .where('deletedAt', null)
                    .where(membershipDateRangeOverlaps(put.startDate, put.endDate))
                    .first(false);

                if (
                    existing &&
                    (membershipType.behaviour === PlatformMembershipTypeBehaviour.Days ||
                        !existing.generated ||
                        existing.locked ||
                        existing.price < membership.price)
                ) {
                    if (membershipType.behaviour === PlatformMembershipTypeBehaviour.Days) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            field: 'startDate',
                            message: 'Overlapping memberships',
                            human: $t('%1NA'),
                        });
                    }
                    if (existing.locked) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            field: 'startDate',
                            message: 'Overlapping memberships',
                            human: $t('%1NB'),
                        });
                    }
                    if (!existing.generated) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            field: 'startDate',
                            message: 'Overlapping memberships',
                            human: $t('%1NC'),
                        });
                    }
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'startDate',
                        message: 'Overlapping memberships',
                        human: $t('%1ND'),
                    });
                } else if (existing) {
                    await existing.doDelete();
                }

                // Save if okay
                await membership.save();

                if (member.details.memberNumber === null) {
                    try {
                        await MemberNumberService.assignMemberNumber(member, membership);
                    } catch (error) {
                        void reportException({
                            error,
                            boundary: 'backend.member.assign_number',
                            logger,
                            body: 'Failed to assign member number',
                            attributes: { errorType: errorDiagnostics(error).errorType },
                        });
                        // If the assignment of the member number fails the membership is not created but the member is registered
                        continue;
                    }
                }

                updateMembershipMemberIds.add(member.id);
            }

            for (const p of patch.platformMemberships.getPatches()) {
                const membership = await MemberPlatformMembership.getByID(p.id);

                if (!membership || membership.memberId !== member.id) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'id',
                        message: 'Invalid id',
                        human: $t('%E3'),
                    });
                }

                if (!(await Context.auth.hasFullAccess(membership.organizationId))) {
                    throw Context.auth.error($t('%E4'));
                }

                if (membership.periodId !== platform.periodId) {
                    const period = await RegistrationPeriod.getByID(membership.periodId);

                    if (!period) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid period',
                            human: $t('%BZ'),
                            field: 'periodId',
                        });
                    }

                    if (period?.locked) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid period',
                            human: $t('%Ba'),
                            field: 'periodId',
                        });
                    }
                }

                // For now only alter 'locked'
                if (Context.auth.hasPlatformFullAccess()) {
                    membership.locked = p.locked ?? membership.locked;
                    await membership.save();
                } else {
                    if (p.locked === true) {
                        throw Context.auth.error($t('%BX'));
                    }

                    if (p.locked === false) {
                        throw Context.auth.error($t('%BY'));
                    }
                }

                updateMembershipsForOrganizations.add(membership.organizationId); // can influence free memberships in other members of same organization
                updateMembershipMemberIds.add(member.id);
            }

            // Delete platform memberships
            for (const id of patch.platformMemberships.getDeletes()) {
                const membership = await MemberPlatformMembership.getByID(id);

                if (!membership || membership.memberId !== member.id) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'id',
                        message: 'Invalid id',
                        human: $t('%E3'),
                    });
                }

                if (!(await Context.auth.hasFullAccess(membership.organizationId))) {
                    throw Context.auth.error($t('%E5'));
                }

                if (membership.periodId !== platform.periodId) {
                    const period = await RegistrationPeriod.getByID(membership.periodId);

                    if (!period) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid period',
                            human: Context.i18n.$t('%AB'),
                            field: 'periodId',
                        });
                    }

                    if (period?.locked) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid period',
                            human: Context.i18n.$t('%AC', {
                                period: period?.getBaseStructure().name,
                            }),
                            field: 'periodId',
                        });
                    }
                }

                if (!membership.canDelete(Context.auth.hasPlatformFullAccess())) {
                    if (membership.locked) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'Invalid invoice',
                            human: $t('%E6'),
                        });
                    }

                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Invalid invoice',
                        human: $t('%E7'),
                    });
                }

                await membership.doDelete();
                updateMembershipsForOrganizations.add(membership.organizationId); // can influence free memberships in other members of same organization
                updateMembershipMemberIds.add(member.id);
            }

            if (!members.find((m) => m.id === member.id)) {
                members.push(member);
            }
        }

        await PatchOrganizationMembersEndpoint.deleteMembers(request.body.getDeletes());

        for (const member of members) {
            if (updateMembershipMemberIds.has(member.id)) {
                await PlatformMembershipService.updateMembershipsForId(member.id);
            }
        }

        if (updateMembershipsForOrganizations.size) {
            QueueHandler.schedule({
                queue: 'update-organization-membership-prices',
                handler: async () => {
                    for (const id of updateMembershipsForOrganizations) {
                        await MembershipCharger.updatePrices(id);
                    }
                },
            }).catch((error) => {
                void reportException({
                    error,
                    boundary: 'backend.membership.refresh_organization_prices',
                    logger,
                    body: 'Failed to update organization membership prices',
                });
            });
        }

        if (shouldUpdateSetupSteps && organization) {
            SetupStepUpdater.updateForOrganization(organization, {
                types: [SetupStepType.Responsibilities],
            }).catch((error) => {
                void reportException({
                    error,
                    boundary: 'backend.setup_step.update_responsibilities',
                    logger,
                    body: 'Failed to update organization responsibility setup steps',
                });
            });
        }

        const r = await AuthenticatedStructures.membersBlob(members);

        return new Response(r);
    }

    static async deleteMembers(ids: string[]) {
        // Check all members first, so we don't delete some of them when one is not allowed
        const members: MemberWithUsersAndRegistrations[] = [];
        for (const id of Formatter.uniqueArray(ids)) {
            const member = await Member.getByIdWithUsersAndRegistrations(id);
            if (!member || !(await Context.auth.canDeleteMember(member))) {
                throw Context.auth.error($t('%E8'));
            }
            members.push(member);
        }

        await MemberDeletionService.delete(members);
    }

    static countTaxDependentParents(details: MemberDetails) {
        return details.parents.filter((p) => p.isMemberTaxDependent === true).length;
    }

    /**
     * At most two parents can have the member tax dependent: one head of the family, or two parents with fiscal co-parenting.
     *
     * Members that already exceed this keep being editable, as long as the change doesn't add another one.
     */
    static throwIfTooManyTaxDependentParents(details: MemberDetails, previousCount = 0) {
        const count = PatchOrganizationMembersEndpoint.countTaxDependentParents(details);

        if (count > 2 && count > previousCount) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'At most two parents can have a member tax dependent',
                human: $t('%Zs4'),
                field: 'parents',
            });
        }
    }

    static async mergeDuplicateRelations(
        member: Member,
        patch: AutoEncoderPatchType<MemberDetails> | MemberDetails,
    ) {
        const __familyMembers = await Member.getFamily(member.id);
        const _familyMembers = await Member.loadRegistrationsAndUsers(__familyMembers);
        const familyMembers: Member[] = [];

        // Parent emails link users to a member and parent phones receive its security code,
        // so they can only change for members whose emails the user can edit
        const protectedDetails = new Map<string, MemberDetails>();

        // Only modify members if we have write access to them (this avoids issues with overriding data)
        for (const familyMember of _familyMembers) {
            if (await Context.auth.canAccessMember(familyMember, PermissionLevel.Write)) {
                familyMembers.push(familyMember);

                if (
                    familyMember.id !== member.id &&
                    !(await Context.auth.canEditMemberEmailAddresses(familyMember))
                ) {
                    protectedDetails.set(familyMember.id, familyMember.details.clone());
                }
            }
        }

        // Replace member with member
        const memberIndex = familyMembers.findIndex((m) => m.id === member.id);
        if (memberIndex !== -1 && familyMembers.length >= 2) {
            familyMembers[memberIndex] = member;
            const parentMergeMap = MemberDetails.mergeParents(
                familyMembers.map((m) => m.details),
                true, // Allow deletes
            );
            const contactsMergeMap = MemberDetails.mergeEmergencyContacts(
                familyMembers.map((m) => m.details),
                true, // Allow deletes
            );

            // If there were patches or puts of parents or emergency contacts
            // Make sure that those patches have been applied even after a potential merge
            // E.g. you only changed the email, but there was a more recent parent object in a different member
            // -> avoid losing the email change
            const parentPatches = isPatchableArray(patch.parents) ? patch.parents.getPatches() : [];

            // Add puts
            const parentPuts = isPatchableArray(patch.parents)
                ? patch.parents.getPuts().map((p) => p.put)
                : patch.parents;
            for (const put of parentPuts) {
                if (!parentMergeMap.get(put.id)) {
                    // This one has not been merged
                    continue;
                }

                const alternativeEmailsArr = new PatchableArray() as PatchableArray<
                    string,
                    string,
                    string
                >;
                for (const alternativeEmail of put.alternativeEmails) {
                    alternativeEmailsArr.addPut(alternativeEmail);
                }

                const p = Parent.patch({
                    ...put,
                    alternativeEmails: alternativeEmailsArr,
                    createdAt: undefined, // Not allowed to change (should have already happened + the merge method will already chose the right value)
                    updatedAt: undefined, // Not allowed to change (should have already happened + the merge method will already chose the right value)
                });

                // Delete null values or empty strings
                for (const key in p) {
                    if (p[key] === null || p[key] === '') {
                        delete p[key];
                    }
                }

                parentPatches.push(p);
            }

            // Same for emergency contacts
            const contactsPatches = isPatchableArray(patch.emergencyContacts)
                ? patch.emergencyContacts.getPatches()
                : [];

            // Add puts
            const contactsPuts = isPatchableArray(patch.emergencyContacts)
                ? patch.emergencyContacts.getPuts().map((p) => p.put)
                : patch.emergencyContacts;
            for (const put of contactsPuts) {
                if (!contactsMergeMap.get(put.id)) {
                    // This one has not been merged
                    continue;
                }
                const p = EmergencyContact.patch({
                    ...put,
                    createdAt: undefined, // Not allowed to change (should have already happened + the merge method will already chose the right value)
                    updatedAt: undefined, // Not allowed to change (should have already happened + the merge method will already chose the right value)
                });

                // Delete null values or empty strings
                for (const key in p) {
                    if (p[key] === null || p[key] === '') {
                        delete p[key];
                    }
                }

                contactsPatches.push(p);
            }

            // Apply patches
            for (const parentPatch of parentPatches) {
                for (const m of familyMembers) {
                    const arr = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                    parentPatch.id = parentMergeMap.get(parentPatch.id) ?? parentPatch.id;

                    let memberPatch = parentPatch;
                    if (m.id !== member.id) {
                        // The parent type and tax dependency are not shared with other family members
                        memberPatch = parentPatch.clone();
                        memberPatch.type = undefined;
                        memberPatch.isMemberTaxDependent = undefined;
                    }
                    arr.addPatch(memberPatch);
                    m.details = m.details.patch({
                        parents: arr,
                    });
                }
            }

            // Apply patches
            for (const contactPatch of contactsPatches) {
                for (const m of familyMembers) {
                    const arr = new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
                    contactPatch.id = contactsMergeMap.get(contactPatch.id) ?? contactPatch.id;
                    arr.addPatch(contactPatch);
                    m.details = m.details.patch({
                        emergencyContacts: arr,
                    });
                }
            }

            for (const m of familyMembers) {
                const originalDetails = protectedDetails.get(m.id);
                if (
                    originalDetails &&
                    (originalDetails.getParentEmails().join('\n') !==
                        m.details.getParentEmails().join('\n') ||
                        Context.auth.addsSecurityCodePhoneNumbers(originalDetails, m.details))
                ) {
                    m.details.parents = originalDetails.parents;
                }

                m.details.cleanData();

                if ((await m.save()) && m.id !== member.id) {
                    // Auto link users based on data
                    await MemberUserSyncer.onChangeMember(m);

                    // Update documents
                    await DocumentService.updateForMember(m);
                }
            }
        }
    }

    static async findExistingMember(member: Member) {
        if (!member.details.birthDay) {
            return;
        }
        let existingMembers = await Member.where({
            organizationId: member.organizationId,
            firstName: member.details.firstName,
            lastName: member.details.lastName,
            birthDay: Formatter.dateIso(member.details.birthDay),
        });

        if (member.existsInDatabase) {
            existingMembers = existingMembers.filter((e) => e.id !== member.id);
        }

        if (existingMembers.length > 0) {
            const withRegistrations = await Member.getBlobByIds(
                ...existingMembers.map((m) => m.id),
            );
            for (const m of withRegistrations) {
                if (m.registrations.length > 0) {
                    return m;
                }
            }

            if (withRegistrations.length > 0) {
                return withRegistrations[0];
            }
        }
    }

    private static async checkSecurityCode(
        member: MemberWithUsersRegistrationsAndGroups,
        securityCode: string,
    ) {
        try {
            securityCodeLimiter.track(member.details.name, 1);
        } catch (e) {
            Email.sendWebmaster({
                subject: $t('%E9'),
                text:
                    $t('%EA') +
                    ' ' +
                    member.details.name +
                    ' ' +
                    $t('%1G') +
                    ' ' +
                    member.id +
                    ')' +
                    '\n\n' +
                    e.message +
                    '\n\nStamhoofd',
            });

            throw new SimpleError({
                code: 'too_many_tries',
                message: 'Too many securityCodes limited',
                human: $t('%EB'),
                field: 'details.securityCode',
            });
        }

        // Entered the security code, so we can link the user to the member
        if (STAMHOOFD.environment !== 'development') {
            if (!member.details.securityCode || securityCode !== member.details.securityCode) {
                await this.logSecurityCodeAttempt(member, AuditLogType.MemberSecurityCodeFailed);

                throw new SimpleError({
                    code: 'invalid_field',
                    field: 'details.securityCode',
                    message: 'Invalid security code',
                    human: Context.i18n.$t('%2i'),
                    statusCode: 400,
                });
            }
        }

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Member security code accepted' });

        // Grant temporary access to this member without needing to enter the security code again
        await Context.auth.temporarilyGrantMemberAccess(member, PermissionLevel.Full);

        await this.logSecurityCodeAttempt(member, AuditLogType.MemberSecurityCodeUsed);
    }

    /**
     * Never log the entered code.
     */
    private static async logSecurityCodeAttempt(
        member: MemberWithUsersRegistrationsAndGroups,
        type: AuditLogType.MemberSecurityCodeUsed | AuditLogType.MemberSecurityCodeFailed,
    ) {
        const log = new AuditLog();

        // a member has multiple organizations, so this is difficult to determine - for now it is only visible in the admin panel
        log.organizationId = member.organizationId;

        log.type = type;
        log.source = AuditLogSource.Anonymous;

        if (Context.user) {
            log.userId = Context.user.id;
            log.source = AuditLogSource.User;
        }

        log.objectId = member.id;
        log.replacements = new Map([
            [
                'm',
                AuditLogReplacement.create({
                    value: member.details.name,
                    type: AuditLogReplacementType.Member,
                    id: member.id,
                }),
            ],
        ]);
        await log.save();
    }

    /**
     * A user whose email would get linked to the member by MemberUserSyncer anyway can merge without a code,
     * unless the member has a responsibility. A parent email does not count when parents have no access.
     */
    private static async canMergeWithoutSecurityCode(
        member: MemberWithUsersRegistrationsAndGroups,
        email: string,
    ) {
        if (
            !MemberUserSyncer.getLinkedEmails(member.details).includes(email.toLowerCase().trim())
        ) {
            return false;
        }
        const responsibilities = await MemberResponsibilityRecord.where(
            { memberId: member.id },
            { limit: 1 },
        );
        return responsibilities.length === 0;
    }

    static async checkCanAccessMember(
        member: MemberWithUsersRegistrationsAndGroups,
        securityCode: string | null | undefined,
        type: 'put' | 'patch' | 'direct',
    ) {
        if (
            (type !== 'direct' &&
                (await this.canMergeWithoutSecurityCode(member, Context.auth.user.email))) ||
            (await Context.auth.canAccessMember(member, PermissionLevel.Write))
        ) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Member access permitted without security code',
            });
        } else if (securityCode) {
            await this.checkSecurityCode(member, securityCode);
        } else {
            if (type === 'direct') {
                throw Context.auth.memberNotFoundOrNoAccess();
            }

            throw new SimpleError({
                code: 'known_member_missing_rights',
                message: 'Creating known member without sufficient access rights',
                human: $t('%ZbD', {
                    member: member.details.firstName,
                    email: Context.auth.user.email,
                }),
                statusCode: 400,
                meta: {
                    id: member.id,
                },
            });
        }
    }

    static shouldCheckIfMemberIsDuplicate(put: Member): boolean {
        if (put.details.firstName === '???') {
            return false;
        }

        if (put.details.name.length <= 3) {
            return false;
        }

        const age = put.details.age;
        // do not check if member is duplicate for historical members
        return age !== null && age < 81;
    }

    /**
     * The details mergeTwoMembers(base, other) would produce, without changing either member
     */
    static previewMergedDetails(base: Member, other: Member) {
        const preview = new Member();
        preview.id = base.id;
        preview.details = base.details.clone();

        const otherPreview = new Member();
        otherPreview.id = other.id;
        otherPreview.details = other.details.clone();

        mergeMemberDetails(preview, otherPreview);
        preview.details.cleanData();
        return preview.details;
    }

    static async checkDuplicate(
        member: Member,
        securityCode: string | null | undefined,
        type: 'put' | 'patch',
    ) {
        if (!this.shouldCheckIfMemberIsDuplicate(member)) {
            return;
        }

        if (
            (!member.organizationId && !Context.auth.hasSomePlatformAccess()) ||
            (member.organizationId && !(await Context.auth.hasSomeAccess(member.organizationId)))
        ) {
            try {
                duplicateCheckLimiter.track(
                    member.organizationId + '-' + Formatter.slug(member.details.name),
                    1,
                );
            } catch (e) {
                Email.sendWebmaster({
                    subject: '[Limiet] Limiet bereikt voor aantal duplicate checks per member name',
                    text:
                        $t('%EA') +
                        ' ' +
                        member.details.name +
                        ' ' +
                        '(Org: ' +
                        ' ' +
                        member.organizationId +
                        ')' +
                        ' by ' +
                        Context.user?.id +
                        '\n\n' +
                        e.message +
                        '\n\nStamhoofd',
                });

                throw new SimpleError({
                    code: 'too_many_tries',
                    message: 'Too many names',
                    human: $t('%ZbQ'),
                    field: 'details.name',
                });
            }
        }

        // Check for duplicates and prevent creating a duplicate member by a user
        const duplicate = await this.findExistingMember(member);
        if (duplicate) {
            await this.checkCanAccessMember(duplicate, securityCode, type);

            // checkCanAccessMember skips the security code for admins with write access, so it cannot be trusted as proof here
            const hasValidSecurityCode =
                !!securityCode && securityCode === duplicate.details.securityCode;
            if (!hasValidSecurityCode) {
                // Reject emails that are new to the member, and existing emails that would start linking a user (e.g. a parent email without access that becomes the member email)
                const mergedDetails = this.previewMergedDetails(duplicate, member);
                const existingEmails = MemberUserSyncer.getMemberAccessEmails(
                    duplicate.details,
                ).allEmails;
                const existingLinkedEmails = MemberUserSyncer.getLinkedEmails(duplicate.details);
                const addsEmails =
                    MemberUserSyncer.getMemberAccessEmails(mergedDetails).allEmails.some(
                        (email) => !existingEmails.includes(email),
                    ) ||
                    MemberUserSyncer.getLinkedEmails(mergedDetails).some(
                        (email) => !existingLinkedEmails.includes(email),
                    );

                // A new phone number can receive the security code of the existing member
                const addsPhones = Context.auth.addsSecurityCodePhoneNumbers(
                    duplicate.details,
                    mergedDetails,
                );

                if (
                    (addsEmails || addsPhones) &&
                    !(await Context.auth.canEditMemberEmailAddresses(duplicate))
                ) {
                    throw Context.auth.error({
                        message: addsEmails
                            ? "You don't have access to change the emailaddresses of this user."
                            : "You don't have access to change the phone numbers of this member.",
                        human: addsEmails ? $t('%ZtM') : $t('%Ztk'),
                    });
                }
            }

            // Merge data
            // NOTE: We use mergeTwoMembers instead of mergeMultipleMembers, because we should never safe 'member' , because that one does not exist in the database
            await mergeTwoMembers(duplicate, member);

            // Make sure the user keeps access to this member
            // const user = Context.user;

            // const { userEmails, parentEmails } = MemberUserSyncer.getMemberAccessEmails(duplicate.details);
            // if (user && !duplicate.details.calculatedParentsHaveAccess && parentEmails.includes(user.email.toLocaleLowerCase()) && !userEmails.includes(user.email.toLocaleLowerCase())) {
            //    console.log('Setting parents have access to true to maintain access for parent that used security code');
            //    duplicate.details.parentsHaveAccess = BooleanStatus.create({ value: true });
            // }
            return duplicate;
        }
    }

    async createDummyMembers(organization: Organization, count: number) {
        await new MemberFactory({
            organization,
        }).createMultiple(count);
    }

    async checkResponsbilityLimits(
        model: MemberResponsibilityRecord,
        responsibility: MemberResponsibility,
    ) {
        if (responsibility.maximumMembers !== null) {
            if (!model.getBaseStructure().isActive) {
                return;
            }

            const query = MemberResponsibilityRecord.select()
                .where('responsibilityId', responsibility.id)
                .andWhere('organizationId', model.organizationId)
                .andWhere('groupId', model.groupId)
                .andWhere(MemberResponsibilityRecord.whereActive);

            if (model.existsInDatabase) {
                query.andWhere('id', '!=', model.id);
            }

            const count = (await query.count()) + 1;

            // Because it should be possible to move around responsibilities, we allow 1 extra
            const actualLimit =
                responsibility.maximumMembers <= 1 ? 2 : responsibility.maximumMembers;

            if (count > actualLimit) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Maximum members reached',
                    human:
                        responsibility.maximumMembers === 1
                            ? model.groupId
                                ? $t('%C5', { responsibility: responsibility.name })
                                : $t('%C6', { responsibility: responsibility.name })
                            : model.groupId
                              ? $t('%C7', {
                                    count: responsibility.maximumMembers.toFixed(),
                                    responsibility: responsibility.name,
                                })
                              : $t('%C8', {
                                    count: responsibility.maximumMembers.toFixed(),
                                    responsibility: responsibility.name,
                                }),
                });
            }
        }
    }
}
