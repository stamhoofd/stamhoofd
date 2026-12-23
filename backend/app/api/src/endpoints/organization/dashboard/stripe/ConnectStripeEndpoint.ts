import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { StripeAccount } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { Company, StripeAccount as StripeAccountStruct } from '@stamhoofd/structures';
import { CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { logs } from '@opentelemetry/api';
import Stripe from 'stripe';

import { Context } from '../../../../helpers/Context.js';
import { StripeHelper } from '../../../../helpers/StripeHelper.js';
import { getStripeCompanyData } from '../../../../helpers/getStripeCompanyData.js';
import { getStripePersonData } from '../../../../helpers/getStripePersonData.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Body = ConnectStripeBody;
type Query = undefined;
type ResponseBody = StripeAccountStruct;

export class ConnectStripeEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = ConnectStripeBody as Decoder<ConnectStripeBody>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/stripe/connect', {});

        if (params) {
            return [true, params as Params];
        }

        return [false];
    }

    async decode(...args: Parameters<Endpoint<Params, Query, Body, ResponseBody>['decode']>) {
        const [request, , onRouteMatch] = args;
        if (this.doesMatch(request)[0] && !(await request.body)) {
            onRouteMatch?.(this.constructor.name);
            // Dashboards from before the prefilled data don't send a body
            throw new SimpleError({
                code: 'client_update_required',
                statusCode: 400,
                message: 'A necessary update is available',
                human: $t('%G8'),
            });
        }
        return await super.decode(...args);
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (!(await Context.auth.canManagePaymentAccounts(organization.id, PermissionLevel.Full))) {
            throw Context.auth.error();
        }

        const models = await StripeAccount.where({
            organizationId: organization.id,
            status: 'active',
        });

        const canCreateMultipleStripeAccounts = models.every(
            (a) => (a.meta.charges_enabled && a.meta.payouts_enabled) || a.meta.details_submitted,
        );
        if (models.length > 0 && !canCreateMultipleStripeAccounts) {
            throw new SimpleError({
                code: 'already_connected',
                message: 'An existing Stripe account is not completed yet',
                human: $t(
                    'Je hebt al een Stripe-account dat nog niet volledig is. Sluit dit venster en vervolledig of verwijder eerst dat account.',
                ),
            });
        }

        const company = organization.meta.companies.find((c) => c.id === request.body.companyId);
        if (!company) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Company not found',
                human: $t('%1cw'),
                statusCode: 404,
            });
        }

        const type = STAMHOOFD.STRIPE_CONNECT_METHOD ?? 'standard';

        const sharedData: Stripe.AccountCreateParams = {
            business_profile: {
                url: request.body.website,
            },
            capabilities: {
                card_payments: { requested: true },
                transfers: { requested: true },
                bancontact_payments: { requested: true },
                ideal_payments: { requested: true },
            },
        };

        let expressData: Stripe.AccountCreateParams = {
            country: organization.address.country,
            controller: {
                requirement_collection: 'application',
            },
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

        if (type !== 'express') {
            expressData = {};
        }

        if (type === 'express') {
            expressData.controller = undefined;
        }

        // Create a new Stripe account
        const account = await this.createAccount(
            { type, ...sharedData, ...expressData },
            this.getPrefilledData(request.body, company, organization.name),
        );

        // Save the Stripe account in the database
        const model = new StripeAccount();
        model.organizationId = organization.id;
        model.accountId = account.id;
        model.setMetaFromStripeAccount(account);
        // Stripe gets this name later, because a new account can't be renamed yet
        model.meta.displayName = organization.name;
        await model.save();

        // Before the first account link: we can't change these afterwards
        const updatedAccount = await this.createPersons(account, request.body, company);
        if (updatedAccount) {
            model.setMetaFromStripeAccount(updatedAccount);
            await model.save();
        }

        // Return information about the Stripe Account

        return new Response(
            model.getStructure({
                includeBlob: Context.auth.isStamhoofdStaff(),
                includeRefusals: true,
            }),
        );
    }

    private getPrefilledData(
        body: ConnectStripeBody,
        company: Company,
        name: string,
    ): Stripe.AccountCreateParams {
        const companyData = getStripeCompanyData(company);
        const isIndividual = companyData.business_type === 'individual';
        const person = body.persons.find((p) => p.isRepresentative);
        const personData = person && getStripePersonData(person);

        return {
            ...companyData,
            // Stripe requires a phone number of the company, and the representative is who it can reach
            company: companyData.company && { ...companyData.company, phone: personData?.phone },
            business_profile: {
                // Otherwise Stripe uses the domain of the website, which can be a social network or one of our domains
                name,
                mcc: body.category ?? undefined,
                product_description: body.productDescription || undefined,
            },
            individual: isIndividual ? personData : undefined,
            external_account: body.bankAccount
                ? {
                      object: 'bank_account',
                      country: body.bankAccount.iban.trim().slice(0, 2).toUpperCase(),
                      currency: 'eur',
                      account_number: body.bankAccount.iban.replace(/\s/g, ''),
                      account_holder_name: body.bankAccount.holderName,
                      account_holder_type: isIndividual ? 'individual' : 'company',
                  }
                : undefined,
        };
    }

    private async createAccount(
        data: Stripe.AccountCreateParams,
        prefilled: Stripe.AccountCreateParams,
    ): Promise<Stripe.Account> {
        try {
            return await this.sendAccount({
                ...data,
                ...prefilled,
                business_profile: { ...data.business_profile, ...prefilled.business_profile },
            });
        } catch (error) {
            if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) {
                throw error;
            }

            // Stripe asks everything we don't fill in, so refused data should not block a new account
            this.reportRefusal(error);

            const remaining = this.withoutRefusedField(prefilled, error.param);
            if (remaining) {
                return await this.createAccount(data, remaining);
            }

            // The rest depends on the business type or the country, such as the legal form and the number
            const { country } = prefilled;
            if (country && error.param !== 'country' && Object.keys(prefilled).length > 1) {
                // The country of an account can't be changed later
                return await this.createAccount(data, { country });
            }
            return await this.sendAccount(data);
        }
    }

    /**
     * Keeps the rest, such as the legal form. An address is left out as a whole. Null when we don't know what to leave out.
     */
    private withoutRefusedField<T extends object>(data: T, param: string | undefined): T | null {
        // For example company[address][postal_code]
        const [key, field] = param?.split(/[[\]]+/).filter(Boolean) ?? [];
        const value = (data as Record<string, unknown>)[key];
        if (!key || value === undefined || ['country', 'business_type'].includes(key)) {
            return null;
        }
        if (['company', 'individual', 'business_profile', 'relationship'].includes(key)) {
            if (!field || (value as Record<string, unknown>)[field] === undefined) {
                return null;
            }
            return { ...data, [key]: { ...(value as object), [field]: undefined } };
        }
        return { ...data, [key]: undefined };
    }

    /** Without the message of Stripe, which can contain personal data. */
    private reportRefusal(error: Stripe.errors.StripeInvalidRequestError) {
        void reportException({
            error: new Error(
                `Stripe refused ${error.param ?? 'the data'} (${error.code ?? 'no code'})`,
            ),
            boundary: 'backend.stripe.create_account_with_company',
            logger,
            body: 'Stripe refused the prefilled data of a new account',
        });
    }

    /**
     * Returns the changed account. Never throws: the account already exists and Stripe asks for whoever is missing.
     */
    private async createPersons(
        account: Stripe.Account,
        { persons }: ConnectStripeBody,
        company: Company,
    ): Promise<Stripe.Account | null> {
        const legalForm = company.resolvedLegalForm;
        const stakeholders = legalForm && CompanyLegalFormHelper.getStakeholders(legalForm);
        if (persons.length === 0 || !stakeholders || stakeholders === 'one-person') {
            return null;
        }
        const areDirectorsOwners = CompanyLegalFormHelper.areDirectorsOwners(legalForm);

        try {
            const { accounts } = StripeHelper.getInstance();
            let isComplete = true;
            for (const person of persons) {
                const isCreated = await this.createPerson(account.id, {
                    ...getStripePersonData(person),
                    relationship: {
                        representative: person.isRepresentative,
                        director: person.title !== null || areDirectorsOwners,
                        owner: person.isOwner || areDirectorsOwners,
                        title: person.title || undefined,
                    },
                });
                isComplete &&= isCreated;
            }

            if (!isComplete) {
                return await accounts.retrieve(account.id);
            }
            return await accounts.update(account.id, {
                company: {
                    directors_provided: true,
                    owners_provided:
                        areDirectorsOwners || stakeholders === 'directors-and-owners'
                            ? true
                            : undefined,
                },
            });
        } catch (error) {
            if (error instanceof Stripe.errors.StripeInvalidRequestError) {
                this.reportRefusal(error);
            } else {
                void reportException({
                    error,
                    boundary: 'backend.stripe.create_persons',
                    logger,
                    body: 'Failed to create the persons of a new Stripe account',
                });
            }
            return null;
        }
    }

    /** False when Stripe refused the person. */
    private async createPerson(
        accountId: string,
        data: Stripe.AccountCreatePersonParams,
    ): Promise<boolean> {
        try {
            await StripeHelper.getInstance().accounts.createPerson(accountId, data);
            return true;
        } catch (error) {
            if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) {
                throw error;
            }
            this.reportRefusal(error);

            const remaining = this.withoutRefusedField(data, error.param);
            return remaining ? await this.createPerson(accountId, remaining) : false;
        }
    }

    private async sendAccount(data: Stripe.AccountCreateParams): Promise<Stripe.Account> {
        try {
            return await StripeHelper.getInstance().accounts.create(data);
        } catch (error) {
            if (
                error instanceof Stripe.errors.StripeInvalidRequestError &&
                error.param === 'business_profile[url]'
            ) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: error.message,
                    human: $t(
                        'Stripe aanvaardt dit websiteadres niet. Kijk het na of kies een ander adres.',
                    ),
                    field: 'website',
                });
            }
            throw error;
        }
    }
}
