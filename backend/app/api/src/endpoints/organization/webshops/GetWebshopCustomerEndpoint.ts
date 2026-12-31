import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { Webshop, WebshopDiscountCode } from '@stamhoofd/models';
import { WebshopCustomer } from '@stamhoofd/structures/webshops/WebshopCustomer.js';

import { Context } from '../../../helpers/Context.js';
import { WebshopCustomerService } from '../../../services/WebshopCustomerService.js';
import { WebshopAuthHelper } from './WebshopAuthHelper.js';

type Params = { id: string };
type Query = undefined;
/** The discount codes that were entered */
type Body = string[];
type ResponseBody = WebshopCustomer;

/**
 * Everything that depends on the customer in one small request, so they don't have to load the whole webshop again after
 * they signed in.
 */
export class GetWebshopCustomerEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new ArrayDecoder(StringDecoder) as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/webshop/@id/customer', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope({ willAuthenticate: false });
        const webshop = await Webshop.getByID(request.params.id);
        if (!webshop || webshop.organizationId !== organization.id) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Webshop not found',
                human: $t('%FX'),
            });
        }

        await WebshopAuthHelper.optionalAuthenticateForWebshop(webshop);

        const [orderedAmounts, enteredCodes, reservedCodes] = await Promise.all([
            webshop.meta.countsEarlierOrders
                ? WebshopCustomerService.getOrderedAmounts(webshop.id, Context.user)
                : [],
            WebshopDiscountCode.getActiveCodes(webshop.id, request.body.slice(0, 50)),
            WebshopCustomerService.getReservedDiscountCodes(webshop, Context.user),
        ]);
        const usableCodes = enteredCodes.filter((c) =>
            WebshopCustomerService.canUseDiscountCode(webshop, c, Context.user),
        );
        const addedCodes = reservedCodes.filter((c) => !usableCodes.some((o) => o.id === c.id));

        return new Response(
            WebshopCustomer.create({
                orderedAmounts,
                discountCodes: [...usableCodes, ...addedCodes].map((c) => c.getStructure()),
            }),
        );
    }
}
