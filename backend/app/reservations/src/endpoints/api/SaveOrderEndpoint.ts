import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { OrderReservations } from '@stamhoofd/structures/reservations/Reservation.js';
import { assertInternalRequest } from '../../internal-auth.js';
import { saveOrder } from '../../orders.js';

type Params = { saleId: string; orderId: string };
type Query = undefined;
type Body = OrderReservations;
type ResponseBody = undefined;

/** Makes the reservations of an order match the order. Always succeeds for an existing sale. */
export class SaveOrderEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = OrderReservations as Decoder<OrderReservations>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/internal/sales/@saleId/orders/@orderId',
            { saleId: String, orderId: String },
        );
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        await assertInternalRequest(request);
        const { version, state, lines } = request.body;
        await saveOrder({ ...request.params, version, state, lines });
        return new Response(undefined);
    }
}
