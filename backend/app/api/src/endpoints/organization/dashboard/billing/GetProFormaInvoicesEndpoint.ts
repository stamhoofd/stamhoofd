import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';

import { Context } from '../../../../helpers/Context.js';
import { OrganizationCheckoutService } from '../../../../services/OrganizationCheckoutService.js';
import { ProFormaInvoiceService } from '../../../../services/ProFormaInvoiceService.js';

type Params = { sellingOrganizationId: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = ProFormaInvoice[];

/**
 * Pro forma invoices that aren't paid yet, also when the invoice already exists
 */
export class GetProFormaInvoicesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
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
        await Context.authenticate();

        if (!(await Context.auth.canManageFinances(organization.id))) {
            throw Context.auth.error();
        }

        const sellingOrganization = await OrganizationCheckoutService.getSellingOrganization(
            request.params.sellingOrganizationId,
        );
        await ProFormaInvoiceService.assertEnabled(sellingOrganization, organization);

        const models = await ProFormaInvoiceService.getOpen(
            sellingOrganization.id,
            organization.id,
        );
        return new Response(await ProFormaInvoiceService.getStructures(models));
    }
}
