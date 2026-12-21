import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint } from '@stamhoofd/node-endpoints';
import { BreakdownRequest } from '@stamhoofd/structures/breakdown/BreakdownRequest.js';
import type { PaymentBreakdown } from '@stamhoofd/structures/PaymentBreakdown.js';
import { GetPaymentBreakdownEndpoint } from './GetPaymentBreakdownEndpoint.js';

type Params = Record<string, never>;

/** A large selection of payment IDs can exceed the URL length limit of the GET endpoint. */
export class PostPaymentBreakdownEndpoint extends Endpoint<
    Params,
    undefined,
    BreakdownRequest,
    PaymentBreakdown
> {
    bodyDecoder = BreakdownRequest as Decoder<BreakdownRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/payments/breakdown', {});
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, undefined, BreakdownRequest>) {
        return GetPaymentBreakdownEndpoint.breakdown(request.body);
    }
}
