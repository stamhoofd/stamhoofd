import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { OrganizationCheckout } from '@stamhoofd/structures';
import type { ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';

import { Context } from '../../../../helpers/Context.js';
import { CreditPaymentService } from '../../../../services/CreditPaymentService.js';
import { OrganizationCheckoutService } from '../../../../services/OrganizationCheckoutService.js';
import { ProFormaInvoiceService } from '../../../../services/ProFormaInvoiceService.js';

type Params = { sellingOrganizationId: string };
type Query = undefined;
type Body = OrganizationCheckout;
type ResponseBody = ProFormaInvoice;

/**
 * Request a numbered pro forma invoice for credits and/or outstanding balance items, instead of paying them
 */
export class CreateProFormaInvoiceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = OrganizationCheckout as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/billing/@sellingOrganizationId/pro-forma-invoices',
            { sellingOrganizationId: String },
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

        const model = await CreditPaymentService.runLocked(
            sellingOrganization,
            organization,
            async () =>
                await ProFormaInvoiceService.create({
                    checkout: request.body,
                    user,
                    sellingOrganization,
                    payingOrganization: organization,
                }),
        );

        return new Response((await ProFormaInvoiceService.getStructures([model]))[0]);
    }
}
