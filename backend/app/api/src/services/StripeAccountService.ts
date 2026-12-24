import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization } from '@stamhoofd/models';
import { StripeAccount, Webshop } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import type { PaymentMethod } from '@stamhoofd/structures';
import { PaymentMethodHelper, WebshopPreview } from '@stamhoofd/structures';
import { StripePaymentMethodHelper } from '@stamhoofd/structures/StripePaymentMethod.js';
import { Formatter } from '@stamhoofd/utility';
import Stripe from 'stripe';

import { StripeHelper } from '../helpers/StripeHelper.js';

/** Creates and changes the Stripe accounts of an organization. */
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

    /**
     * @param type The type of the platform by default. The organization pays the prices of Stripe itself for a standard
     * account.
     */
    static getCreateParams({
        type = STAMHOOFD.STRIPE_CONNECT_METHOD ?? 'standard',
        website,
        country,
        paymentMethods,
    }: {
        type?: 'express' | 'standard';
        website?: string;
        /** Can't be changed later. Without it, the organization chooses it at Stripe. */
        country?: string;
        paymentMethods: PaymentMethod[];
    }): Stripe.AccountCreateParams {
        const params: Stripe.AccountCreateParams = {
            type,
            country,
            business_profile: {
                url: website,
            },
            capabilities: {
                transfers: { requested: true },
                // Only the methods that are on: Stripe asks extra data for some of them
                ...this.getCapabilities(this.withRequired(paymentMethods), true),
            },
        };

        if (type !== 'express') {
            return params;
        }

        return {
            ...params,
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

    private static withRequired(paymentMethods: PaymentMethod[]): PaymentMethod[] {
        return StripePaymentMethodHelper.methods.filter(
            (m) => paymentMethods.includes(m) || StripePaymentMethodHelper.isRequired(m),
        );
    }

    private static getCapabilities(paymentMethods: PaymentMethod[], requested: boolean) {
        return Object.fromEntries(
            paymentMethods.map((method) => [
                StripePaymentMethodHelper.capabilities.get(method)!,
                { requested },
            ]),
        );
    }

    /**
     * Turns payment methods on or off. Stripe can ask for extra data before it activates a new method.
     */
    static async setPaymentMethods(
        model: StripeAccount,
        organization: Organization,
        paymentMethods: PaymentMethod[],
    ): Promise<StripeAccount> {
        const current = model.getStructure().requestedPaymentMethods;
        const requested = this.withRequired(paymentMethods);
        const added = requested.filter((m) => !current.includes(m));
        const removed = current.filter((m) => !requested.includes(m));
        if (!added.length && !removed.length) {
            return model;
        }
        await this.throwIfUsed(model, organization, removed);

        const account = await this.updateCapabilities(model.accountId, {
            ...this.getCapabilities(added, true),
            ...this.getCapabilities(removed, false),
        });

        return await this.change(model.id, (updated) => {
            updated.setMetaFromStripeAccount(account);
            // The next refresh also loads why a method isn't active
            updated.refreshedAt = null;
        });
    }

    private static async updateCapabilities(
        accountId: string,
        capabilities: Stripe.AccountUpdateParams.Capabilities,
    ): Promise<Stripe.Account> {
        try {
            return await StripeHelper.getInstance().accounts.update(accountId, { capabilities });
        } catch (error) {
            if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) {
                throw error;
            }
            // Some methods can't be turned off again
            throw new SimpleError({
                code: 'stripe_refused',
                message: error.message,
                human: $t(
                    'Stripe laat deze wijziging van je betaalmethodes niet toe. Neem contact met ons op via {email} als je dit toch wilt aanpassen.',
                    { email: $t('%2a') },
                ),
            });
        }
    }

    /**
     * Customers can't pay anymore with a method that is still offered but turned off at Stripe.
     */
    private static async throwIfUsed(
        account: StripeAccount,
        organization: Organization,
        paymentMethods: PaymentMethod[],
    ) {
        const used = paymentMethods.filter(
            (m) =>
                account.meta.paymentMethods.includes(m) &&
                // Otherwise another provider takes over
                organization.privateMeta.getPaymentProviderFor(m) === null,
        );
        if (!used.length) {
            return;
        }

        const places: string[] = [];
        const { registrationPaymentConfiguration } = organization.meta;
        if (
            organization.privateMeta.registrationPaymentConfiguration.stripeAccountId ===
                account.id &&
            registrationPaymentConfiguration.paymentMethods.some((m) => used.includes(m))
        ) {
            places.push($t('de online inschrijvingen'));
        }

        const webshops = await Webshop.where({ organizationId: organization.id });
        for (const webshop of webshops) {
            if (
                webshop.privateMeta.paymentConfiguration.stripeAccountId === account.id &&
                webshop.meta.paymentConfiguration.paymentMethods.some((m) => used.includes(m)) &&
                !WebshopPreview.create(webshop).isClosed()
            ) {
                places.push(webshop.meta.name);
            }
        }

        if (places.length) {
            throw new SimpleError({
                code: 'payment_method_in_use',
                message: 'The payment method is still used',
                human: $t(
                    'Je gebruikt {methods} nog bij {places}. Zet de betaalmethode daar eerst uit.',
                    {
                        methods: Formatter.joinLast(
                            used.map((m) => PaymentMethodHelper.getName(m)),
                            ', ',
                            ' ' + $t('%M1') + ' ',
                        ),
                        places: Formatter.joinLast(places, ', ', ' ' + $t('%M1') + ' '),
                    },
                ),
            });
        }
    }

    /**
     * Saves a change to the latest saved account. All data of Stripe is saved together, so otherwise a webhook or
     * refresh at the same moment undoes the change. The callback can't wait for Stripe, because the account is locked.
     */
    static async change(
        id: string,
        callback: (account: StripeAccount) => void,
    ): Promise<StripeAccount> {
        return await Database.beginTransaction(async () => {
            await Database.select(
                'SELECT `id` FROM `' + StripeAccount.table + '` WHERE `id` = ? FOR UPDATE',
                [id],
            );
            const account = await StripeAccount.getByID(id);
            if (!account) {
                throw new SimpleError({
                    code: 'not_found',
                    message: 'Stripe account not found',
                    human: $t('%FC'),
                    statusCode: 404,
                });
            }
            callback(account);
            await account.save();
            return account;
        });
    }

    static async saveNewAccount(
        organization: Organization,
        account: Stripe.Account,
    ): Promise<StripeAccount> {
        const model = new StripeAccount();
        model.organizationId = organization.id;
        model.accountId = account.id;
        model.setMetaFromStripeAccount(account);
        if (model.meta.type === 'express') {
            // Stripe gets this name later, because a new account can't be renamed yet
            model.meta.pendingDisplayName = await this.getUnusedName(organization);
        }
        await model.save();
        return model;
    }

    /** Numbers the next accounts, because administrators choose an account by its name. */
    private static async getUnusedName(organization: Organization): Promise<string> {
        const accounts = await StripeAccount.where({
            organizationId: organization.id,
            status: 'active',
        });
        const names = accounts.map((a) => a.getStructure().name);

        let name = organization.name;
        for (let number = 2; names.includes(name); number++) {
            name = `${organization.name} ${number}`;
        }
        return name;
    }
}
