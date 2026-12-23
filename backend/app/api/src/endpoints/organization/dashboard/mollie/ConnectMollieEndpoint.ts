import { logs } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import type { Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { MollieToken, Organization } from '@stamhoofd/models';
import type { Organization as OrganizationStruct } from '@stamhoofd/structures';
import { MollieOnboarding, MollieStatus } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { MollieSettlementSync } from '../../../../helpers/MollieSettlementSync.js';
import { MollieService } from '../../../../services/MollieService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;

class Body extends AutoEncoder {
    @field({ decoder: StringDecoder })
    code: string;
}

type Query = undefined;
type ResponseBody = OrganizationStruct;

export class ConnectMollieEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = Body as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/mollie/connect', {});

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

        const mollieToken = await MollieToken.create(organization, request.body.code);
        MollieService.clearCache(organization.id);
        const service = await MollieService.create({ sellingOrganization: organization });
        const onboarding = await service?.setupOnboarding();

        // Mollie can answer slowly: don't overwrite what was saved in the meantime
        const updated = (await Organization.getByID(organization.id))!;
        if (service) {
            // Also connected when Mollie doesn't return the status: the next check corrects it
            const status =
                onboarding ??
                updated.privateMeta.mollieOnboarding ??
                MollieOnboarding.create({ status: MollieStatus.NeedsData });
            status.missingScopes = service.missingScopes;
            updated.privateMeta.mollieOnboarding = status;
            await updated.save();

            // Check settlements after linking (shouldn't block)
            new MollieSettlementSync({ token: mollieToken })
                .syncSettlements({ start: organization.createdAt })
                .catch((error) => {
                    void reportException({
                        error,
                        boundary: 'backend.settlement.sync_after_mollie_connect',
                        logger,
                        body: 'Mollie settlement sync failed',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                });
        }

        return new Response(await AuthenticatedStructures.organization(updated));
    }
}
