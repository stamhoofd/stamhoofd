import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { ReservationSession } from '@stamhoofd/structures/reservations/Reservation.js';
import { trackRequest } from '../../rate-limit.js';
import { createSessionToken } from '../../tokens.js';

type Params = { saleId: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = ReservationSession;

/** Starts the cart of a visitor. The token is the only thing that identifies the visitor. */
export class CreateSessionEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/sales/@saleId/sessions', {
            saleId: String,
        });
        return params ? [true, params as Params] : [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        trackRequest(request);
        return new Response(
            ReservationSession.create({ token: await createSessionToken(request.params.saleId) }),
        );
    }
}
