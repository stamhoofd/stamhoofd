import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization } from '@stamhoofd/models';
import { StripeAccount } from '@stamhoofd/models';
import type Stripe from 'stripe';

/** What every new Stripe account of an organization has in common. */
export class StripeAccountService {
    /** An organization can only add an account when its other accounts are completed. */
    static async throwIfIncomplete(organization: Organization) {
        const models = await StripeAccount.where({
            organizationId: organization.id,
            status: 'active',
        });

        const areCompleted = models.every(
            (a) => (a.meta.charges_enabled && a.meta.payouts_enabled) || a.meta.details_submitted,
        );
        if (!areCompleted) {
            throw new SimpleError({
                code: 'already_connected',
                message: 'An existing Stripe account is not completed yet',
                human: $t(
                    'Je hebt al een Stripe-account dat nog niet volledig is. Sluit dit venster en vervolledig of verwijder eerst dat account.',
                ),
            });
        }
    }

    static getCreateParams({
        website,
        country,
    }: {
        website: string | undefined;
        country: string;
    }): Stripe.AccountCreateParams {
        const type = STAMHOOFD.STRIPE_CONNECT_METHOD ?? 'standard';
        const params: Stripe.AccountCreateParams = {
            type,
            business_profile: {
                url: website,
            },
            capabilities: {
                card_payments: { requested: true },
                transfers: { requested: true },
                bancontact_payments: { requested: true },
                ideal_payments: { requested: true },
            },
        };

        if (type !== 'express') {
            return params;
        }

        return {
            ...params,
            country,
            settings: {
                payouts: {
                    schedule: {
                        delay_days: 'minimum',
                        interval: 'weekly',
                        weekly_anchor: 'monday',
                    },
                },
            },
        };
    }

    static async saveNewAccount(
        organization: Organization,
        account: Stripe.Account,
    ): Promise<StripeAccount> {
        const model = new StripeAccount();
        model.organizationId = organization.id;
        model.accountId = account.id;
        model.setMetaFromStripeAccount(account);
        // Stripe gets this name later, because a new account can't be renamed yet
        model.meta.displayName = organization.name;
        await model.save();
        return model;
    }
}
