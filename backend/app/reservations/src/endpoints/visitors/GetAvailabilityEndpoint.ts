import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { SaleAvailability } from '@stamhoofd/structures/reservations/Reservation.js';
import { getAvailability } from '../../availability.js';

type Params = { saleId: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = SaleAvailability;

/** What is free now. Public, and the same for everybody. */
export class GetAvailabilityEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/sales/@saleId/availability', {
            saleId: String,
        });
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        return new Response(await getAvailability(request.params.saleId));
    }
}
