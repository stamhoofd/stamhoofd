import { logs } from '@opentelemetry/api';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { reportException } from '@stamhoofd/common-errors';
import { StripeAccount } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { StripeAccount as StripeAccountStruct } from '@stamhoofd/structures';
import { AuditLogSource } from '@stamhoofd/structures';

import { Context } from '../../../../helpers/Context.js';
import { StripeHelper } from '../../../../helpers/StripeHelper.js';
import { AuditLogService } from '../../../../services/AuditLogService.js';
import { StripeAccountService } from '../../../../services/StripeAccountService.js';

const logger = logs.getLogger('@stamhoofd/backend');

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
        let model = await StripeAccount.getByID(request.params.id);
        if (!model || model.organizationId !== organization.id) {
            throw Context.auth.notFoundOrNoAccess($t('%FC'));
        }

        const isChangingAtStripe = !isOlderThan(model.sentToStripeAt, sentToStripeWindow);

        if (isChangingAtStripe || isOlderThan(model.refreshedAt, refreshInterval)) {
            const pendingName = model.meta.pendingDisplayName;
            const nameResult =
                pendingName !== null
                    ? await StripeHelper.sendDisplayName(model, pendingName)
                    : null;

            const stripe = StripeHelper.getInstance();
            const account = await stripe.accounts.retrieve(model.accountId);
            const { id } = model;

            model = await AuditLogService.setContext(
                { userId: null, source: AuditLogSource.System },
                async () => {
                    const updated = await StripeAccountService.change(id, (updating) => {
                        updating.setMetaFromStripeAccount(account);
                        // The account can be renamed during the requests to Stripe
                        if (
                            pendingName !== null &&
                            updating.meta.pendingDisplayName === pendingName
                        ) {
                            if (nameResult === 'sent') {
                                updating.setDisplayName(pendingName);
                            } else if (nameResult === 'refused') {
                                // Show the name that the account has at Stripe
                                updating.meta.pendingDisplayName = null;
                            }
                        }
                        updating.refreshedAt = new Date();
                    });
                    return await this.updateCapabilityProblems(updated);
                },
            );
        }

        return new Response(
            model.getStructure({
                includeBlob: Context.auth.isStamhoofdStaff(),
                includeRefusals: await Context.auth.canManagePaymentAccounts(
                    organization.id,
                    PermissionLevel.Full,
                ),
            }),
        );
    }

    /**
     * Returns the account with the reasons why payment methods are not active.
     */
    private async updateCapabilityProblems(model: StripeAccount): Promise<StripeAccount> {
        if (
            !model.meta.details_submitted ||
            !model.getStructure().unavailablePaymentMethods.length
        ) {
            return model;
        }

        try {
            const stripe = StripeHelper.getInstance();
            const { data } = await stripe.accounts.listCapabilities(model.accountId);

            return await StripeAccountService.change(model.id, (updated) =>
                updated.setCapabilityProblems(data),
            );
        } catch (e) {
            // Only used to explain the status, so the account itself should still be updated
            void reportException({
                error: e,
                boundary: 'backend.stripe.capabilities',
                logger,
                body: 'Failed to load the capabilities of a Stripe account',
            });
            return model;
        }
    }
}
