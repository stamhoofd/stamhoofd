import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { StripeAccount as StripeAccountStruct } from '@stamhoofd/structures';
import { ConnectStandardStripeBody } from '@stamhoofd/structures/endpoints/ConnectStandardStripeBody.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { Context } from '../../../../helpers/Context.js';
import { StripeHelper } from '../../../../helpers/StripeHelper.js';
import { StripeAccountService } from '../../../../services/StripeAccountService.js';

type Params = Record<string, never>;
type Body = ConnectStandardStripeBody;
type Query = undefined;
type ResponseBody = StripeAccountStruct;

/**
 * Creates an account that the organization manages with its own Stripe login. The organization pays the prices of Stripe
 * directly to Stripe, also when the platform uses express accounts.
 */
export class ConnectStandardStripeEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = ConnectStandardStripeBody as Decoder<ConnectStandardStripeBody>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/stripe/connect/standard', {});

        if (params) {
            return [true, params as Params];
        }

        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (!(await Context.auth.canManagePaymentAccounts(organization.id, PermissionLevel.Full))) {
            throw Context.auth.error();
        }

        await StripeAccountService.throwIfIncomplete(organization);

        // Nothing is filled in, so Stripe can offer the data of the account that the organization already has
        const account = await StripeHelper.getInstance().accounts.create(
            StripeAccountService.getCreateParams({
                type: 'standard',
                country: organization.address.country,
                paymentMethods: request.body.paymentMethods,
            }),
        );
        const model = await StripeAccountService.saveNewAccount(organization, account);

        return new Response(
            model.getStructure({
                includeBlob: Context.auth.isStamhoofdStaff(),
                includeRefusals: true,
            }),
        );
    }
}
