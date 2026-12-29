import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { CreditBalance } from '@stamhoofd/structures/billing/CreditBalance.js';

import { Context } from '../../../../helpers/Context.js';
import { CreditService } from '../../../../services/CreditService.js';
import { ProFormaInvoiceService } from '../../../../services/ProFormaInvoiceService.js';
import { OrganizationCheckoutService } from '../../../../services/OrganizationCheckoutService.js';

type Params = { sellingOrganizationId: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = CreditBalance;

/**
 * The credits of an organization at the selling organization
 */
export class GetCreditsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/billing/@sellingOrganizationId/credits',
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
        await CreditService.assertEnabled(sellingOrganization, organization);

        const proFormas = await ProFormaInvoiceService.getOpen(
            sellingOrganization.id,
            organization.id,
        );
        return new Response(
            await CreditService.getStructure({
                sellingOrganization,
                payingOrganization: organization,
                openPurchaseIds: proFormas.flatMap((proForma) =>
                    proForma.invoice.items.map((item) => item.balanceItemId),
                ),
            }),
        );
    }
}
