import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { LimitedFilteredRequest, PaginatedResponse } from '@stamhoofd/structures';
import type { EventAttendanceResults } from '@stamhoofd/structures/attendance/Attendance.js';
import {
    CompareAttendancesRequest,
    maxComparedMembers,
} from '@stamhoofd/structures/attendance/Attendance.js';
import { Context } from '../../../helpers/Context.js';
import { AttendanceService } from '../../../services/AttendanceService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = CompareAttendancesRequest;
type ResponseBody = PaginatedResponse<EventAttendanceResults[], LimitedFilteredRequest>;

/**
 * The recorded attendance of many members, per event. Only reads: it is a POST because the ids of the members do not
 * fit in a URL.
 */
export class CompareAttendancesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = CompareAttendancesRequest as Decoder<CompareAttendancesRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/members/attendances',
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

        const { memberIds, page } = request.body;
        if (memberIds.length > maxComparedMembers) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'memberIds',
                message: `Compare at most ${maxComparedMembers} members`,
            });
        }
        if (page.limit < 1 || page.limit > 100) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'page.limit',
                message: 'Limit has to be between 1 and 100',
            });
        }

        return new Response(await AttendanceService.compare(request.body, organization));
    }
}
