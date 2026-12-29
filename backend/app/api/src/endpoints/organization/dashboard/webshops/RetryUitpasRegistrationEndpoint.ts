import type { Decoder } from '@stamhoofd/common-encoding';
import { Order } from '@stamhoofd/models';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { RetryUitpasRegistrationRequest } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { Context } from '../../../../helpers/Context.js';
import { UitpasService } from '../../../../services/uitpas/UitpasService.js';
import { GetUitpasRegistrationsEndpoint } from './GetUitpasRegistrationsEndpoint.js';

type Params = { id: string };
type Query = undefined;
type Body = RetryUitpasRegistrationRequest;
type ResponseBody = undefined;

/**
 * Registers and cancels the ticket sales of an order at UiTPAS again, when that failed before
 */
export class RetryUitpasRegistrationEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = RetryUitpasRegistrationRequest as Decoder<RetryUitpasRegistrationRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/webshop/@id/uitpas-registrations/retry',
            { id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const webshop = await GetUitpasRegistrationsEndpoint.authenticate(
            request.params.id,
            PermissionLevel.Write,
        );

        const order = await Order.getByID(request.body.orderId);
        if (!order || order.webshopId !== webshop.id) {
            throw Context.auth.notFoundOrNoAccess();
        }

        await UitpasService.retryTicketSales(order.id);
        return new Response(undefined);
    }
}
