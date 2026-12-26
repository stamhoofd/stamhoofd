import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { StockUsage } from '@stamhoofd/structures/reservations/Reservation.js';
import { getUsage } from '../../availability.js';
import { assertInternalRequest } from '../../internal-auth.js';

type Params = { saleId: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = StockUsage[];

/** What is in orders, to compare with the orders in the API. */
export class GetUsageEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/internal/sales/@saleId/usage', {
            saleId: String,
        });
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        await assertInternalRequest(request);
        return new Response(await getUsage(request.params.saleId));
    }
}
