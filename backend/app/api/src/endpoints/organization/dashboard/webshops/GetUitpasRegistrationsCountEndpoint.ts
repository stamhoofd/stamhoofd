import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { CountFilteredRequest, CountResponse } from '@stamhoofd/structures';

import { GetUitpasRegistrationsEndpoint } from './GetUitpasRegistrationsEndpoint.js';

type Params = { id: string };
type Query = CountFilteredRequest;
type Body = undefined;
type ResponseBody = CountResponse;

export class GetUitpasRegistrationsCountEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    queryDecoder = CountFilteredRequest as Decoder<CountFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/webshop/@id/uitpas-registrations/count',
            { id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const webshop = await GetUitpasRegistrationsEndpoint.authenticate(request.params.id);
        const query = await GetUitpasRegistrationsEndpoint.buildQuery(webshop, request.query);

        return new Response(CountResponse.create({ count: await query.count() }));
    }
}
