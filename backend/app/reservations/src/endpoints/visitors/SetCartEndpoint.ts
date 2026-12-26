import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { ReservationCart } from '@stamhoofd/structures/reservations/Reservation.js';
import {
    ReservationCartRequest,
    ReservationProblem,
} from '@stamhoofd/structures/reservations/Reservation.js';
import { trackRequest } from '../../rate-limit.js';
import { setCart } from '../../cart.js';
import { getSessionId } from '../../tokens.js';
import { getVisitorCart } from '../../visitor-cart.js';

type Params = { saleId: string };
type Query = undefined;
type Body = ReservationCartRequest;
type ResponseBody = ReservationCart;

/** Makes the reservations of a visitor match the whole cart. */
export class SetCartEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = ReservationCartRequest as Decoder<ReservationCartRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/sales/@saleId/cart', {
            saleId: String,
        });
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        trackRequest(request);
        const { saleId } = request.params;
        const sessionId = await getSessionId(request);
        const problems = await setCart({
            saleId,
            sessionId,
            version: request.body.version,
            lines: request.body.reservations,
        });
        const cart = await getVisitorCart(saleId, sessionId);
        cart.problems = problems.map((problem) => ReservationProblem.create(problem));
        return new Response(cart);
    }
}
