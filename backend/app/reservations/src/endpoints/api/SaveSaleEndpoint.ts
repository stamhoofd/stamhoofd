import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { ReservationSale } from '@stamhoofd/structures/reservations/Reservation.js';
import { assertInternalRequest } from '../../internal-auth.js';
import { saveSale } from '../../stocks.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = ReservationSale;
type ResponseBody = undefined;

/** Stores everything that can run out in a webshop. */
export class SaveSaleEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = ReservationSale as Decoder<ReservationSale>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/internal/sales', {});
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        await assertInternalRequest(request);
        await saveSale(request.body);
        return new Response(undefined);
    }
}
