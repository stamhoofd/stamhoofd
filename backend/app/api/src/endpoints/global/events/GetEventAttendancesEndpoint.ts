import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import { Context } from '../../../helpers/Context.js';
import { AttendanceService } from '../../../services/AttendanceService.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = EventAttendanceList;

/**
 * The attendance list of an event, for administrators.
 */
export class GetEventAttendancesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/events/@id/attendances',
            { id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        const { event, organization } = await AttendanceService.getEventOrThrow(request.params.id);
        if (!(await Context.auth.canReadEventAttendance(event))) {
            throw Context.auth.error();
        }

        return new Response(await AttendanceService.getList(event, organization));
    }
}
