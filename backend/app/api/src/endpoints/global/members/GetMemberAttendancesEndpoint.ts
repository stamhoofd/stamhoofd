import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { Member } from '@stamhoofd/models';
import type { MemberAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { Context } from '../../../helpers/Context.js';
import { AttendanceService } from '../../../services/AttendanceService.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = MemberAttendance[];

/**
 * The recorded attendance of one member, for administrators.
 */
export class GetMemberAttendancesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/members/@id/attendances',
            { id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        const [member] = await Member.getBlobByIds(request.params.id);
        if (
            !member ||
            !(await Context.auth.hasSomeAccess(organization.id)) ||
            !(await Context.auth.canAccessMember(member))
        ) {
            throw Context.auth.memberNotFoundOrNoAccess();
        }

        return new Response(await AttendanceService.getForMember(member, organization));
    }
}
