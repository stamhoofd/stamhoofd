import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { CountFilteredRequest, CountResponse } from '@stamhoofd/structures';

import { Context } from '../../../helpers/Context.js';
import { GetRegistrationsEndpoint } from './GetRegistrationsEndpoint.js';

type Params = Record<string, never>;
type Query = CountFilteredRequest;
type Body = undefined;
type ResponseBody = CountResponse;

export class GetRegistrationsCountEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = CountFilteredRequest as Decoder<CountFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/registrations/count', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        return await GetRegistrationsCountEndpoint.respond(request.query);
    }

    static async respond(queryData: Query) {
        await Context.setOptionalOrganizationScope();
        await Context.authenticate();
        const query = await GetRegistrationsEndpoint.buildQuery(queryData);

        const count = await query.count();

        return new Response(
            CountResponse.create({
                count,
            }),
        );
    }
}
