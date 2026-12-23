import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { StripeAccount } from '@stamhoofd/models';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { StripeAccount as StripeAccountStruct } from '@stamhoofd/structures';
import { RenameStripeAccountBody } from '@stamhoofd/structures/endpoints/RenameStripeAccountBody.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { Context } from '../../../../helpers/Context.js';
import { StripeHelper } from '../../../../helpers/StripeHelper.js';

type Params = { id: string };
type Body = RenameStripeAccountBody;
type Query = undefined;
type ResponseBody = StripeAccountStruct;

export class RenameStripeAccountEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = RenameStripeAccountBody as Decoder<RenameStripeAccountBody>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/stripe/accounts/@id', {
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

        const model = await StripeAccount.getByID(request.params.id);
        if (!model || model.organizationId !== organization.id || model.status !== 'active') {
            throw Context.auth.notFoundOrNoAccess($t('%FC'));
        }

        const displayName = request.body.displayName.trim();
        if (!displayName) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Display name is empty',
                human: $t('Vul een weergavenaam in'),
                field: 'displayName',
            });
        }

        model.meta.displayName = displayName;
        await model.save();
        // After saving, because Stripe calls our webhook for this change, which saves the account too
        await StripeHelper.syncDisplayName(model);

        return new Response(
            model.getStructure({
                includeBlob: Context.auth.isStamhoofdStaff(),
                includeRefusals: true,
            }),
        );
    }
}
