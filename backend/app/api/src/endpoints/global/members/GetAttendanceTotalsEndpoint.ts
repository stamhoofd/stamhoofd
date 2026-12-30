import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { AttendanceTotals } from '@stamhoofd/structures/attendance/Attendance.js';
import {
    AttendanceTotalsRequest,
    maxComparedMembers,
} from '@stamhoofd/structures/attendance/Attendance.js';
import { Context } from '../../../helpers/Context.js';
import { AttendanceService } from '../../../services/AttendanceService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = AttendanceTotalsRequest;
type ResponseBody = AttendanceTotals[];

/**
 * How often many members were present. Only reads: it is a POST because the ids of the members do not
 * fit in a URL.
 */
export class GetAttendanceTotalsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = AttendanceTotalsRequest as Decoder<AttendanceTotalsRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/members/attendance-totals',
            {},
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.hasSomeAccess(organization.id))) {
            throw Context.auth.error();
        }
        AttendanceService.assertFeature(organization);

        if (request.body.memberIds.length > maxComparedMembers) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'memberIds',
                message: `Compare at most ${maxComparedMembers} members`,
            });
        }

        return new Response(await AttendanceService.getTotals(request.body, organization));
    }
}
