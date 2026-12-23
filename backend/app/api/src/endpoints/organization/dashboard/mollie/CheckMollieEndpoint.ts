import { logs } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { MollieError, MollieToken, Organization } from '@stamhoofd/models';
import type { Organization as OrganizationStruct } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { CheckMollieResponse } from '@stamhoofd/structures';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { mollieUnavailableError } from '../../../../helpers/mollieUnavailableError.js';
import { MollieService } from '../../../../services/MollieService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Body = undefined;
type Query = undefined;
type ResponseBody = OrganizationStruct | CheckMollieResponse;

export class CheckMollieEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/mollie/check', {});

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

        const data = await this.requestMollie(organization);

        // Mollie can answer slowly: don't overwrite what was saved in the meantime
        const updated = (await Organization.getByID(organization.id))!;
        const isConnected =
            (await MollieToken.where({ organizationId: organization.id })).length > 0;
        // Otherwise Mollie was connected or disconnected while it was answering
        if (isConnected === !!data) {
            const { privateMeta } = updated;
            privateMeta.mollieOnboarding = data?.status ?? null;
            if (!data) {
                privateMeta.mollieProfile = null;
            } else if (data.profiles) {
                privateMeta.mollieProfile =
                    data.profiles.find((p) => p.id === privateMeta.mollieProfile?.id) ?? null;
            }
            await updated.save();
        }

        const struct = await AuthenticatedStructures.organization(updated);
        if (request.request.getVersion() < 200) {
            return new Response(struct);
        }

        return new Response(
            CheckMollieResponse.create({
                organization: struct,
                profiles: data?.profiles ?? [],
                account: data?.account ?? null,
            }),
        );
    }

    /**
     * Null when the organization is not connected to Mollie, or revoked the access.
     * Throws when Mollie doesn't return the status, because that says nothing about the connection.
     */
    private async requestMollie(organization: Organization) {
        const token = await MollieToken.getTokenFor(organization.id);
        if (!token) {
            return null;
        }

        try {
            const service = await MollieService.create({ sellingOrganization: organization });
            if (!service) {
                return null;
            }
            const [profiles, status, account] = await Promise.all([
                service.getProfiles(),
                service.getOnboardingStatus(),
                service.getAccount(),
            ]);
            if (status) {
                return { profiles, status, account };
            }
        } catch (error) {
            // The token expired and could not be refreshed
            if (error instanceof MollieError && error.invalidGrant) {
                return null;
            }
            void reportException({
                error,
                boundary: 'backend.mollie.check',
                logger,
                body: 'Failed to check Mollie',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
            throw mollieUnavailableError();
        }

        if (await token.refreshAndCheckRevoked()) {
            return null;
        }
        // The token was refreshed
        MollieService.clearCache(organization.id);
        throw mollieUnavailableError();
    }
}
