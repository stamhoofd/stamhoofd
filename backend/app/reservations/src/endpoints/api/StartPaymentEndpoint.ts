import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { OrderReservations } from '@stamhoofd/structures/reservations/Reservation.js';
import { assertInternalRequest } from '../../internal-auth.js';
import { startPayment } from '../../orders.js';

type Params = { saleId: string; orderId: string };
type Query = undefined;
type Body = OrderReservations;
type ResponseBody = undefined;

/** Decides whether a visitor can place this order. */
export class StartPaymentEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = OrderReservations as Decoder<OrderReservations>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/internal/sales/@saleId/orders/@orderId/payment',
            { saleId: String, orderId: String },
        );
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        await assertInternalRequest(request);
        const lines = request.body.lines.map(({ id, items, reservationId }) => {
            if (!reservationId) {
                throw new SimpleError({
                    code: 'missing_reservation',
                    message: 'Every line needs a reservation',
                });
            }
            return { id, items, reservationId };
        });
        await startPayment({ ...request.params, version: request.body.version, lines });
        return new Response(undefined);
    }
}
