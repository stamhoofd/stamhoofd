import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { CheckoutResponse } from '@stamhoofd/structures';
import { PayProFormaInvoiceRequest } from '@stamhoofd/structures/billing/ProFormaInvoice.js';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { OrganizationCheckoutService } from '../../../../services/OrganizationCheckoutService.js';
import { ProFormaInvoiceService } from '../../../../services/ProFormaInvoiceService.js';

type Params = { sellingOrganizationId: string; id: string };
type Query = undefined;
type Body = PayProFormaInvoiceRequest;
type ResponseBody = CheckoutResponse;

/**
 * Pays a pro forma invoice, or its invoice when that already exists
 */
export class PayProFormaInvoiceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = PayProFormaInvoiceRequest as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/billing/@sellingOrganizationId/pro-forma-invoices/@id/payment',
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

        const { proForma, payment, paymentUrl, paymentQRCode } = await ProFormaInvoiceService.pay({
            proFormaId: request.params.id,
            request: request.body,
            user,
            sellingOrganization,
            payingOrganization: organization,
        });
        const [proFormaInvoice] = await ProFormaInvoiceService.getStructures([proForma]);

        return new Response(
            CheckoutResponse.create({
                payment: await AuthenticatedStructures.paymentGeneral(payment),
                paymentUrl,
                paymentQRCode,
                invoice: proFormaInvoice.createdInvoice,
                proFormaInvoice,
            }),
        );
    }
}
