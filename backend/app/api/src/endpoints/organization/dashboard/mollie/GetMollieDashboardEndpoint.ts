import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { MollieError, MollieToken } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { GetMollieDashboardResponse } from '@stamhoofd/structures/endpoints/GetMollieDashboardResponse.js';
import { Context } from '../../../../helpers/Context.js';
import { mollieUnavailableError } from '../../../../helpers/mollieUnavailableError.js';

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
        } catch (e) {
            if (e instanceof MollieError && e.invalidGrant) {
                throw this.notLinkedError();
            }
        }

        if (await mollie.isRevoked()) {
            throw this.notLinkedError();
        }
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
