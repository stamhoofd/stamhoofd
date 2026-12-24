import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint } from '@stamhoofd/node-endpoints';
import type { CountResponse } from '@stamhoofd/structures';
import { CountFilteredRequest } from '@stamhoofd/structures';
import { GetOrganizationsCountEndpoint } from './GetOrganizationsCountEndpoint.js';

type Params = Record<string, never>;
type Body = CountFilteredRequest;
type ResponseBody = CountResponse;

/** Read-only equivalent of GET /admin/organizations/count for filters too large to fit in a URL. */
export class PostOrganizationsCountEndpoint extends Endpoint<
    Params,
    undefined,
    Body,
    ResponseBody
> {
    bodyDecoder = CountFilteredRequest as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }
        const params = Endpoint.parseParameters(request.url, '/admin/organizations/count', {});
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, undefined, Body>) {
        return await GetOrganizationsCountEndpoint.respond(request.body);
    }
}
