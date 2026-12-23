import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { StripeAccount } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { StripeAccount as StripeAccountStruct } from '@stamhoofd/structures';
import { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { logs } from '@opentelemetry/api';
import Stripe from 'stripe';

import { Context } from '../../../../helpers/Context.js';
import { StripeHelper } from '../../../../helpers/StripeHelper.js';
import { getStripeCompanyData } from '../../../../helpers/getStripeCompanyData.js';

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
            getStripeCompanyData(company),
        );

        // Save the Stripe account in the database
        const model = new StripeAccount();
        model.organizationId = organization.id;
        model.accountId = account.id;
        model.setMetaFromStripeAccount(account);
        await model.save();

        // Return information about the Stripe Account

        return new Response(
            model.getStructure({
                includeBlob: Context.auth.isStamhoofdStaff(),
                includeRefusals: true,
            }),
        );
    }

    private async createAccount(
        data: Stripe.AccountCreateParams,
        companyData: Stripe.AccountCreateParams,
    ): Promise<Stripe.Account> {
        try {
            return await this.sendAccount({ ...data, ...companyData });
        } catch (error) {
            if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) {
                throw error;
            }

            // Stripe asks everything we don't fill in, so refused data should not block a new account
            void reportException({
                // Without the message of Stripe, which can contain personal data
                error: new Error(
                    `Stripe refused ${error.param ?? 'the data'} (${error.code ?? 'no code'})`,
                ),
                boundary: 'backend.stripe.create_account_with_company',
                logger,
                body: 'Stripe refused the company data of a new account',
            });

            const field = error.param?.match(/^company\[(\w+)\]/)?.[1];
            if (field && companyData.company && field in companyData.company) {
                // Keep the rest, such as the legal form. An address is left out as a whole.
                const company = Object.fromEntries(
                    Object.entries(companyData.company).filter(([key]) => key !== field),
                );
                return await this.createAccount(data, { ...companyData, company });
            }

            // The rest depends on the business type or the country, such as the legal form and the number
            const { country } = companyData;
            if (country && error.param !== 'country' && Object.keys(companyData).length > 1) {
                // The country of an account can't be changed later
                return await this.createAccount(data, { country });
            }
            return await this.sendAccount(data);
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
