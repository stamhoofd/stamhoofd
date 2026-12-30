import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { CheckoutResponse } from '@stamhoofd/structures';
import { ConvertProFormaInvoiceRequest } from '@stamhoofd/structures/billing/ProFormaInvoice.js';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { OrganizationCheckoutService } from '../../../../services/OrganizationCheckoutService.js';
import { ProFormaInvoiceService } from '../../../../services/ProFormaInvoiceService.js';

type Params = { sellingOrganizationId: string; id: string };
type Query = undefined;
type Body = ConvertProFormaInvoiceRequest;
type ResponseBody = CheckoutResponse;

/**
 * Creates the official invoice of a pro forma invoice, with an optional purchase order number
 */
export class ConvertProFormaInvoiceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = ConvertProFormaInvoiceRequest as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/billing/@sellingOrganizationId/pro-forma-invoices/@id/invoice',
            { sellingOrganizationId: String, id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        const { user } = await Context.authenticate();

        if (!(await Context.auth.canActivatePackages(organization.id))) {
            throw Context.auth.error();
        }

        const sellingOrganization = await OrganizationCheckoutService.getSellingOrganization(
            request.params.sellingOrganizationId,
        );
        await ProFormaInvoiceService.assertEnabled(sellingOrganization, organization);

        const { invoice, payment } = await ProFormaInvoiceService.convertToInvoice({
            proFormaId: request.params.id,
            purchaseOrderNumber: request.body.purchaseOrderNumber,
            user,
            sellingOrganization,
            payingOrganization: organization,
        });

        return new Response(
            CheckoutResponse.create({
                payment: await AuthenticatedStructures.paymentGeneral(payment),
                invoice: (await AuthenticatedStructures.invoices([invoice]))[0],
            }),
        );
    }
}
