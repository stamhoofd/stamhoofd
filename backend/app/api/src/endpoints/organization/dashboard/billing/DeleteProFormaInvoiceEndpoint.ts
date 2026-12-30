import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';

import { Context } from '../../../../helpers/Context.js';
import { OrganizationCheckoutService } from '../../../../services/OrganizationCheckoutService.js';
import { ProFormaInvoiceService } from '../../../../services/ProFormaInvoiceService.js';

type Params = { sellingOrganizationId: string; id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = undefined;

export class DeleteProFormaInvoiceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'DELETE') {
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

        await ProFormaInvoiceService.cancel({
            proFormaId: request.params.id,
            sellingOrganization,
            payingOrganization: organization,
        });

        return new Response(undefined);
    }
}
