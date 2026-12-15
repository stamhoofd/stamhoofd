import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { RegistrationInvitation as RegistrationInvitationStruct } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { GroupType, RegistrationInvitationRequest } from '@stamhoofd/structures';

import { SimpleError } from '@stamhoofd/common-errors';
import { Group, Member, RegistrationInvitation } from '@stamhoofd/models';
import { AnonymizedGuard } from '../../../helpers/AnonymizedGuard.js';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = PatchableArrayAutoEncoder<RegistrationInvitationRequest>;
type ResponseBody = RegistrationInvitationStruct[];

export class PatchRegistrationInvitationsEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    bodyDecoder = new PatchableArrayDecoder(
        RegistrationInvitationRequest as Decoder<RegistrationInvitationRequest>,
        RegistrationInvitationRequest.patchType() as Decoder<
            AutoEncoderPatchType<RegistrationInvitationRequest>
        >,
        StringDecoder,
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/registration-invitations', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (organization) {
            if (!(await Context.auth.hasSomeAccess(organization.id))) {
                throw Context.auth.error();
            }
        } else if (!Context.auth.hasSomePlatformAccess()) {
            throw Context.auth.error();
        }

        const invitations: RegistrationInvitation[] = [];
        let duplicateCount = 0;

        const puts = request.body.getPuts();
        for (const { put } of puts) {
            const group = await this.checkCanCreateRegistrationInvitation(
                put,
                organization?.id ?? null,
            );

            const invitation = new RegistrationInvitation();
            invitation.id = put.id;
            invitation.organizationId = group.organizationId;
            invitation.groupId = put.groupId;
            invitation.memberId = put.memberId;

            try {
                await invitation.save();
                invitations.push(invitation);
            } catch (e) {
                // update if duplicate
                if (e.code === 'ER_DUP_ENTRY') {
                    const duplicate = await RegistrationInvitation.select()
                        .where('groupId', invitation.groupId)
                        .andWhere('memberId', invitation.memberId)
                        .first(false);

                    if (duplicate) {
                        invitations.push(duplicate);
                    }

                    duplicateCount += 1;
                    continue;
                } else {
                    throw e;
                }
            }
        }

        if (request.body.getPatches().length > 0) {
            throw new SimpleError({
                code: 'patch_not_supported',
                statusCode: 405,
                message:
                    'Patching invitations is not supported. Only puts and deletes are supported.',
            });
        }

        for (const id of request.body.getDeletes()) {
            const invitation = await RegistrationInvitation.getByID(id);
            if (!invitation) {
                throw new SimpleError({
                    code: 'not_found',
                    statusCode: 404,
                    message: 'Registration invitation not found',
                });
            }

            // Anyone with write access to the group can delete invitations for the group
            const group = await Group.getByID(invitation.groupId);

            if (!group || !(await Context.auth.canAccessGroup(group, PermissionLevel.Write))) {
                throw Context.auth.error($t('%1UN'));
            }

            await invitation.delete();
        }

        // show an error if all puts were duplicates
        if (puts.length > 0 && puts.length === duplicateCount) {
            throw new SimpleError({
                code: 'duplicate_entry',
                statusCode: 409,
                message: 'Duplicate entry',
                human: puts.length === 1 ? $t('%1RS') : $t('%1RP'),
            });
        }

        return new Response(await AuthenticatedStructures.registrationInvitations(invitations));
    }

    /**
     * Will throw if not allowed to invite.
     * @param invitation
     * @param organizationId organization scope of the request; when set, the group must belong to it (platform admins can invite without a scope)
     * @returns the group to invite for
     */
    private async checkCanCreateRegistrationInvitation(
        invitation: RegistrationInvitationRequest,
        organizationId: string | null,
    ): Promise<Group> {
        const group = await Group.getByID(invitation.groupId);

        if (
            !group ||
            (organizationId !== null && group.organizationId !== organizationId) ||
            !(await Context.auth.canAccessGroup(group, PermissionLevel.Write))
        ) {
            throw Context.auth.error($t('%1ST'));
        }

        // cannot invite for waiting list
        if (group.type === GroupType.WaitingList) {
            throw new SimpleError({
                code: 'bad_group',
                statusCode: 400,
                message: 'Not allowed to invite for waiting list',
            });
        }

        const member = await Member.getByIdWithUsersAndRegistrations(invitation.memberId);

        if (
            !member ||
            // in userMode 'organization' we can only invite members from the same organization
            (STAMHOOFD.userMode === 'organization' &&
                member.organizationId !== group.organizationId) ||
            // read access is suficient
            !(await Context.auth.canAccessMember(member, PermissionLevel.Read))
        ) {
            throw Context.auth.error($t('%1Qv'));
        }

        AnonymizedGuard.throwIfMemberAnonymized(member);

        // cannot invite if already registered
        if (
            member.registrations.some(
                (r) =>
                    r.groupId === group.id && r.registeredAt !== null && r.deactivatedAt === null,
            )
        ) {
            throw new SimpleError({
                code: 'bad_group',
                statusCode: 400,
                message: 'The member is already registered for this group',
                human: $t('%1S2'),
            });
        }

        return group;
    }
}
