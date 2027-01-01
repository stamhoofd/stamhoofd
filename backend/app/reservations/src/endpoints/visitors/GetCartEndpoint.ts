import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { ReservationCart } from '@stamhoofd/structures/reservations/Reservation.js';
import { getSessionId } from '../../tokens.js';
import { getVisitorCart } from '../../visitor-cart.js';

type Params = { saleId: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = ReservationCart;

/** What the visitor holds, for example after opening the webshop again. */
export class GetCartEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/sales/@saleId/cart', {
            saleId: String,
        });
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        const sessionId = await getSessionId(request);
        return new Response(await getVisitorCart(request.params.saleId, sessionId));
    }
}
