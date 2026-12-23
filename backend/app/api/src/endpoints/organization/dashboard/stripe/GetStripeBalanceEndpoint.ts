import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { StripeAccount } from '@stamhoofd/models';
import type { StripeBalanceResponse } from '@stamhoofd/structures/endpoints/StripeBalanceResponse.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { Context } from '../../../../helpers/Context.js';
import { StripeBalanceHelper } from '../../../../helpers/StripeBalanceHelper.js';

type Params = { id: string };
type Body = undefined;
type Query = undefined;
type ResponseBody = StripeBalanceResponse;

export class GetStripeBalanceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/stripe/accounts/@id/balance', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }

        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.canManagePaymentAccounts(organization.id, PermissionLevel.Full))) {
            throw Context.auth.error();
        }

        const model = await StripeAccount.getByID(request.params.id);
        if (!model || model.organizationId !== organization.id || model.status !== 'active') {
            throw Context.auth.notFoundOrNoAccess($t('%FC'));
        }

        return new Response(await StripeBalanceHelper.getBalance(model));
    }
}
