import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint } from '@stamhoofd/node-endpoints';
import type { PaginatedResponse, PaymentGeneral } from '@stamhoofd/structures';
import { LimitedFilteredRequest } from '@stamhoofd/structures';
import { GetPaymentsEndpoint } from './GetPaymentsEndpoint.js';

type Params = Record<string, never>;
type Body = LimitedFilteredRequest;
type ResponseBody = PaginatedResponse<PaymentGeneral[], LimitedFilteredRequest>;

/** Read-only equivalent of GET /payments for filters too large to fit in a URL. */
export class PostPaymentsEndpoint extends Endpoint<Params, undefined, Body, ResponseBody> {
    bodyDecoder = LimitedFilteredRequest as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }
        const params = Endpoint.parseParameters(request.url, '/payments', {});
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, undefined, Body>) {
        return GetPaymentsEndpoint.respond(request.body);
    }
}
