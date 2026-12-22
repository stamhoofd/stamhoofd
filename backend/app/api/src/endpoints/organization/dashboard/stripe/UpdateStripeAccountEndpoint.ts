import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { StripeAccount } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { StripeAccount as StripeAccountStruct } from '@stamhoofd/structures';
import { AuditLogSource } from '@stamhoofd/structures';

import { Context } from '../../../../helpers/Context.js';
import { StripeHelper } from '../../../../helpers/StripeHelper.js';
import { AuditLogService } from '../../../../services/AuditLogService.js';

type Params = { id: string };
type Body = undefined;
type Query = undefined;
type ResponseBody = StripeAccountStruct;

/**
 * Stripe is asked for an account at most once per interval. Webhooks keep the account up to date in between.
 */
const refreshInterval = 15 * 60 * 1000;

/**
 * After an administrator was sent to Stripe, every refresh asks Stripe: the account is changing and the
 * administrator expects to see the result when coming back.
 */
const sentToStripeWindow = 60 * 60 * 1000;

function isOlderThan(date: Date | null, duration: number) {
    return date === null || date.getTime() <= Date.now() - duration;
}

export class UpdateStripeAccountEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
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
        if (!(await Context.auth.canManagePaymentAccounts(organization.id, PermissionLevel.Read))) {
            throw Context.auth.error();
        }

        // Search account in database
        const model = await StripeAccount.getByID(request.params.id);
        if (!model || model.organizationId !== organization.id) {
            throw Context.auth.notFoundOrNoAccess($t('%FC'));
        }

        const isChangingAtStripe = !isOlderThan(model.sentToStripeAt, sentToStripeWindow);

        if (isChangingAtStripe || isOlderThan(model.refreshedAt, refreshInterval)) {
            const stripe = StripeHelper.getInstance();
            const account = await stripe.accounts.retrieve(model.accountId);

            await AuditLogService.setContext(
                { userId: null, source: AuditLogSource.System },
                async () => {
                    model.setMetaFromStripeAccount(account);
                    model.refreshedAt = new Date();
                    await model.save();
                },
            );
        }

        return new Response(model.getStructure({ includeBlob: Context.auth.isStamhoofdStaff() }));
    }
}
