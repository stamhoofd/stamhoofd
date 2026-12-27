import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { MemberEventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswerRequest } from '@stamhoofd/structures/attendance/Attendance.js';
import { Context } from '../../../helpers/Context.js';
import { AttendanceService } from '../../../services/AttendanceService.js';

type Params = { id: string };
type Query = undefined;
type Body = AttendanceAnswerRequest;
type ResponseBody = MemberEventAttendance;

/**
 * A member answers whether they are coming.
 */
export class AnswerEventAttendanceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = AttendanceAnswerRequest as Decoder<AttendanceAnswerRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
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
        const { user } = await Context.authenticate();
        Context.assertNotImpersonating();

        return new Response(await AttendanceService.answer(request.params.id, request.body, user));
    }
}
