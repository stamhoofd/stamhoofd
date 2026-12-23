import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { MollieToken, Organization } from '@stamhoofd/models';
import type { Organization as OrganizationStruct } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';

type Params = Record<string, never>;
type Body = undefined;
type Query = undefined;
type ResponseBody = OrganizationStruct;

export class DisonnectMollieEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/mollie/disconnect', {});

        if (params) {
            return [true, params as Params];
        }

        return [false];
    }

    async handle(_: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (!(await Context.auth.canManagePaymentAccounts(organization.id, PermissionLevel.Full))) {
            throw Context.auth.error();
        }

        const mollieToken = await MollieToken.getTokenFor(organization.id);
        await mollieToken?.revoke();

        // Mollie can answer slowly: don't overwrite what was saved in the meantime
        const updated = (await Organization.getByID(organization.id))!;
        updated.privateMeta.mollieOnboarding = null;
        updated.privateMeta.mollieProfile = null;

        await updated.save();

        // TODO: disable all payment methods that use this method

        return new Response(await AuthenticatedStructures.organization(updated));
    }
}
