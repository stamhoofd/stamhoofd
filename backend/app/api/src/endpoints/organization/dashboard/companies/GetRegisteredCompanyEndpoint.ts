import { logs } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { RateLimiter } from '@stamhoofd/models';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { Context } from '../../../../helpers/Context.js';
import { KboApi } from '../../../../helpers/KboApi.js';

type Params = { number: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = RegisteredCompany;

const logger = logs.getLogger('@stamhoofd/api');

/** Every lookup is paid. */
export const registeredCompanyLimiter = new RateLimiter({
    limits: [
        {
            limit: 30,
            duration: 60 * 60 * 1000,
        },
    ],
});

/**
 * Look up a company in the Belgian company register by its company number.
 */
export class GetRegisteredCompanyEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/registered-companies/@number', {
            number: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        // The same administrators can change the companies or create a payment account for one
        if (
            !(await Context.auth.hasFullAccess(organization.id)) &&
            !(await Context.auth.canManagePaymentAccounts(organization.id, PermissionLevel.Full))
        ) {
            throw Context.auth.error();
        }

        const companyNumber = RegisteredCompany.parseNumber(request.params.number);
        const company = companyNumber
            ? await this.getCompany(organization.id, companyNumber)
            : null;

        if (!company) {
            throw new SimpleError({
                code: 'company_not_found',
                message: 'Company not found in the company register',
                human: $t('We vinden dit ondernemingsnummer niet in de KBO. Kijk het na.'),
                field: 'companyNumber',
                statusCode: 404,
            });
        }
        return new Response(company);
    }

    private async getCompany(organizationId: string, companyNumber: string) {
        const unavailable = new SimpleError({
            code: 'company_register_unavailable',
            message: 'The company register is unavailable',
            human: $t('De KBO is even niet bereikbaar. Probeer het later opnieuw.'),
            statusCode: 503,
        });
        if (!KboApi.isConfigured) {
            throw unavailable;
        }
        registeredCompanyLimiter.track(organizationId);

        try {
            return await KboApi.getCompany(companyNumber);
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.kbo.get_company',
                logger,
                body: 'KBO lookup failed',
            });
            throw unavailable;
        }
    }
}
