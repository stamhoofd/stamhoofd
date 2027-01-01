import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { PendingOrderReservation } from '@stamhoofd/structures/reservations/Reservation.js';
import { getPendingOrders } from '../../availability.js';
import { assertInternalRequest } from '../../internal-auth.js';

type Params = { after: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = PendingOrderReservation[];

/** Orders of all webshops that are waiting for their payment for a while, in pages after an order id. */
export class GetPendingOrdersEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/internal/pending-orders/@after', {
            after: String,
        });
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        await assertInternalRequest(request);
        return new Response(await getPendingOrders(request.params.after));
    }
}
