import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceChange } from '@stamhoofd/structures/attendance/Attendance.js';
import { Context } from '../../../helpers/Context.js';
import { AttendanceService } from '../../../services/AttendanceService.js';

type Params = { id: string };
type Query = undefined;
type Body = AttendanceChange[];
type ResponseBody = EventAttendanceList;

/**
 * An administrator records who is present, or changes an answer. Returns the changed members.
 */
export class PatchEventAttendancesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new ArrayDecoder(AttendanceChange as Decoder<AttendanceChange>);

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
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
        const { user } = await Context.authenticate();
        Context.assertNotImpersonating();

        const { event, organization } = await AttendanceService.getEventOrThrow(request.params.id);
        await Context.auth.checkEventAccess(event);

        return new Response(
            await AttendanceService.change(event, organization, request.body, user),
        );
    }
}
