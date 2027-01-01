import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { ReservationCart } from '@stamhoofd/structures/reservations/Reservation.js';
import { trackRequest } from '../../rate-limit.js';
import { extendCart } from '../../cart.js';
import { getSessionId } from '../../tokens.js';
import { getVisitorCart } from '../../visitor-cart.js';

type Params = { saleId: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = ReservationCart;

/** Starts the timer again when the visitor finished a step of the checkout. */
export class ExtendCartEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/sales/@saleId/cart/extend', {
            saleId: String,
        });
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        trackRequest(request);
        const { saleId } = request.params;
        const sessionId = await getSessionId(request);
        await extendCart({ saleId, sessionId });
        return new Response(await getVisitorCart(saleId, sessionId));
    }
}
