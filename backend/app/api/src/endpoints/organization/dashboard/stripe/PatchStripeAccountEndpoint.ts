import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { StripeAccount } from '@stamhoofd/models';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { StripeAccount as StripeAccountStruct } from '@stamhoofd/structures';
import { PatchStripeAccountBody } from '@stamhoofd/structures/endpoints/PatchStripeAccountBody.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { Context } from '../../../../helpers/Context.js';
import { StripeHelper } from '../../../../helpers/StripeHelper.js';
import { AuditLogService } from '../../../../services/AuditLogService.js';
import { StripeAccountService } from '../../../../services/StripeAccountService.js';

type Params = { id: string };
type Body = PatchStripeAccountBody;
type Query = undefined;
type ResponseBody = StripeAccountStruct;

export class PatchStripeAccountEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = PatchStripeAccountBody as Decoder<PatchStripeAccountBody>;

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

        let model = await StripeAccount.getByID(request.params.id);
        if (!model || model.organizationId !== organization.id || model.status !== 'active') {
            throw Context.auth.notFoundOrNoAccess($t('%FC'));
        }

        if (request.body.displayName !== null) {
            model = await this.rename(model, request.body.displayName.trim());
        }

        if (request.body.paymentMethods !== null) {
            model = await StripeAccountService.setPaymentMethods(
                model,
                organization,
                request.body.paymentMethods,
            );
        }

        return new Response(
            model.getStructure({
                includeBlob: Context.auth.isStamhoofdStaff(),
                includeRefusals: true,
            }),
        );
    }

    private async rename(model: StripeAccount, displayName: string): Promise<StripeAccount> {
        if (!displayName) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Display name is empty',
                human: $t('Vul een weergavenaam in'),
                field: 'displayName',
            });
        }

        if (model.meta.type !== 'express') {
            throw new SimpleError({
                code: 'not_supported',
                message: 'The name of a standard account can only be changed in Stripe',
                human: $t('Je kan de naam van dit account enkel wijzigen in je Stripe Dashboard.'),
            });
        }

        // Already save it: a refresh at the same time should not send the previous name
        const previousName = model.meta.pendingDisplayName;
        model.meta.pendingDisplayName = displayName;
        await model.save();
        const result = await StripeHelper.sendDisplayName(model, displayName);

        // Stripe also calls our webhook for this change, which saves the account
        const updated = (await StripeAccount.getByID(model.id)) ?? model;
        if (updated.meta.pendingDisplayName === displayName && result !== 'later') {
            if (result === 'sent') {
                updated.setDisplayName(displayName);
            } else {
                updated.meta.pendingDisplayName = previousName;
            }
            // The name is already in the audit log
            await AuditLogService.disable(async () => await updated.save());
        }

        if (result === 'refused') {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Stripe refused the display name',
                human: $t('Stripe aanvaardt deze naam niet. Kies een andere naam.'),
                field: 'displayName',
            });
        }
        return updated;
    }
}
