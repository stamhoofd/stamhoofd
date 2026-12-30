import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';
import { PatchProFormaInvoiceRequest } from '@stamhoofd/structures/billing/ProFormaInvoice.js';

import { Context } from '../../../../helpers/Context.js';
import { OrganizationCheckoutService } from '../../../../services/OrganizationCheckoutService.js';
import { ProFormaInvoiceService } from '../../../../services/ProFormaInvoiceService.js';

type Params = { sellingOrganizationId: string; id: string };
type Query = undefined;
type Body = PatchProFormaInvoiceRequest;
type ResponseBody = ProFormaInvoice;

/**
 * Saves the purchase order number of a pro forma invoice, so it is mentioned on the invoice later
 */
export class PatchProFormaInvoiceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = PatchProFormaInvoiceRequest as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/billing/@sellingOrganizationId/pro-forma-invoices/@id',
            { sellingOrganizationId: String, id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.canActivatePackages(organization.id))) {
            throw Context.auth.error();
        }

        const sellingOrganization = await OrganizationCheckoutService.getSellingOrganization(
            request.params.sellingOrganizationId,
        );

        await ProFormaInvoiceService.assertEnabled(sellingOrganization, organization);

        const proForma = await ProFormaInvoiceService.setPurchaseOrderNumber({
            proFormaId: request.params.id,
            purchaseOrderNumber: request.body.purchaseOrderNumber,
            sellingOrganization,
            payingOrganization: organization,
        });

        return new Response((await ProFormaInvoiceService.getStructures([proForma]))[0]);
    }
}
