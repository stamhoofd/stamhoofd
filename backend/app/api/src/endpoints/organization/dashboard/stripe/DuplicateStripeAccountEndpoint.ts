import { StripeAccount } from '@stamhoofd/models';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { StripeAccount as StripeAccountStruct } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { Context } from '../../../../helpers/Context.js';
import { StripeHelper } from '../../../../helpers/StripeHelper.js';
import { StripeAccountService } from '../../../../services/StripeAccountService.js';

type Params = { id: string };
type Body = undefined;
type Query = undefined;
type ResponseBody = StripeAccountStruct;

/**
 * Creates an account that can reuse the verified data of an existing account. Stripe offers this when the administrator
 * logs in with the login of the existing account: https://docs.stripe.com/connect/networked-onboarding
 */
export class DuplicateStripeAccountEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/stripe/accounts/@id/duplicate', {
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

        // Fast throw first (more in depth checking for patches later)
        if (!(await Context.auth.canManagePaymentAccounts(organization.id, PermissionLevel.Full))) {
            throw Context.auth.error();
        }

        const original = await StripeAccount.getByID(request.params.id);
        if (
            !original ||
            original.organizationId !== organization.id ||
            original.status !== 'active'
        ) {
            throw Context.auth.notFoundOrNoAccess($t('%FC'));
        }

        await StripeAccountService.throwIfIncomplete(organization);

        const { accounts } = StripeHelper.getInstance();
        const { business_profile: profile, country } = await accounts.retrieve(original.accountId);

        // Stripe only offers data that matches what we fill in, so leave out everything else
        const params = StripeAccountService.getCreateParams({
            type: original.meta.type,
            website: profile?.url ?? undefined,
            country: country ?? organization.address.country,
            paymentMethods: original.getStructure().requestedPaymentMethods,
        });
        const account = await accounts.create({
            ...params,
            business_profile: {
                ...params.business_profile,
                product_description: profile?.product_description ?? undefined,
            },
        });
        const model = await StripeAccountService.saveNewAccount(organization, account);

        return new Response(
            model.getStructure({
                includeBlob: Context.auth.isStamhoofdStaff(),
                includeRefusals: true,
            }),
        );
    }
}
