import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { Member } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { MemberTrustDetails } from '@stamhoofd/structures/attendance/MemberTrust.js';
import { GroupType } from '@stamhoofd/structures';
import { MemberTrustRequest } from '@stamhoofd/structures/attendance/MemberTrust.js';
import { Context } from '../../../helpers/Context.js';
import { AttendanceService } from '../../../services/AttendanceService.js';
import { MemberTrustService } from '../../../services/MemberTrustService.js';

type Params = { id: string };
type Query = undefined;
type Body = MemberTrustRequest;
type ResponseBody = MemberTrustDetails;

/**
 * An administrator confirms that a member is no stranger, or that they do not trust the member yet.
 */
export class PostMemberTrustEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = MemberTrustRequest as Decoder<MemberTrustRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/organization/members/@id/trust', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        const { user } = await Context.authenticate();

        AttendanceService.assertFeature(organization);

        const [member] = await Member.getBlobByIds(request.params.id);
        if (
            !member ||
            !(await Context.auth.hasSomeAccess(organization.id)) ||
            !(await Context.auth.canAccessMember(member))
        ) {
            throw Context.auth.memberNotFoundOrNoAccess();
        }

        Context.assertNotImpersonating();
        // Everyone can access the members of their own account, but that doesn't make them an administrator of the member
        let isAdministrator = await Context.auth.hasFullAccess(organization.id);
        for (const registration of member.registrations) {
            isAdministrator ||=
                registration.organizationId === organization.id &&
                // Access to one event says nothing about knowing its participants
                registration.group.type === GroupType.Membership &&
                (await Context.auth.canAccessRegistration(
                    registration,
                    PermissionLevel.Write,
                    false,
                ));
        }
        if (!isAdministrator) {
            throw Context.auth.error();
        }

        await MemberTrustService.decide(member.id, {
            organizationId: organization.id,
            userId: user.id,
            trusted: request.body.trusted,
        });
        return new Response(await MemberTrustService.getDetails(member, organization.id));
    }
}
