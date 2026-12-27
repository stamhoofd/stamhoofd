import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { MemberEventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { Context } from '../../../helpers/Context.js';
import { AttendanceService } from '../../../services/AttendanceService.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = MemberEventAttendance;

/**
 * What the members of the current user answered, and who else is coming when they are allowed to see that.
 */
export class GetMemberEventAttendanceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/events/@id/attendance', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setUserOrganizationScope();
        await Context.authenticate();

        return new Response(await AttendanceService.getForUser(request.params.id));
    }
}
