import { logs } from '@opentelemetry/api';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { MollieError, MollieToken } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { GetMollieDashboardResponse } from '@stamhoofd/structures/endpoints/GetMollieDashboardResponse.js';
import { Context } from '../../../../helpers/Context.js';
import { mollieUnavailableError } from '../../../../helpers/mollieUnavailableError.js';
import { MollieService } from '../../../../services/MollieService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Body = undefined;
type Query = undefined;
type ResponseBody = GetMollieDashboardResponse;

export class GetMollieDashboardEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/mollie/dashboard', {});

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

        const mollie = await MollieToken.getTokenFor(organization.id);
        if (!mollie) {
            throw this.notLinkedError();
        }

        try {
            const url = await mollie.getOnboardingLink();
            return new Response(GetMollieDashboardResponse.create({ url }));
        } catch (error) {
            if (error instanceof MollieError && error.invalidGrant) {
                throw this.notLinkedError();
            }
            void reportException({
                error,
                boundary: 'backend.mollie.get_dashboard',
                logger,
                body: 'Failed to request the Mollie dashboard link',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }

        if (await mollie.refreshAndCheckRevoked()) {
            throw this.notLinkedError();
        }
        // The token was refreshed
        MollieService.clearCache(organization.id);
        throw mollieUnavailableError();
    }

    private notLinkedError() {
        return new SimpleError({
            code: 'not_yet_linked',
            message: 'Mollie is not connected',
            human: $t('%a5C'),
        });
    }
}
