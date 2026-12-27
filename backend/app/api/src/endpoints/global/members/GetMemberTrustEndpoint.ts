import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { Member } from '@stamhoofd/models';
import type { MemberTrustDetails } from '@stamhoofd/structures/attendance/MemberTrust.js';
import { Context } from '../../../helpers/Context.js';
import { AttendanceService } from '../../../services/AttendanceService.js';
import { MemberTrustService } from '../../../services/MemberTrustService.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = MemberTrustDetails;

/**
 * Whether the organization trusts a member enough to show other members.
 */
export class GetMemberTrustEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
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
        await Context.authenticate();

        AttendanceService.assertFeature(organization);

        const [member] = await Member.getBlobByIds(request.params.id);
        if (
            !member ||
            !(await Context.auth.hasSomeAccess(organization.id)) ||
            !(await Context.auth.canAccessMember(member))
        ) {
            throw Context.auth.memberNotFoundOrNoAccess();
        }

        return new Response(await MemberTrustService.getDetails(member, organization.id));
    }
}
