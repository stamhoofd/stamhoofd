import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { MollieToken } from '@stamhoofd/models';
import type { Organization as OrganizationStruct } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { CheckMollieResponse } from '@stamhoofd/structures';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { MollieService } from '../../../../services/MollieService.js';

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

        const service = await MollieService.create({ sellingOrganization: organization });

        if (!service) {
            organization.privateMeta.mollieOnboarding = null;
            organization.privateMeta.mollieProfile = null;
            await organization.save();

            if (request.request.getVersion() < 200) {
                return new Response(await AuthenticatedStructures.organization(organization));
            }

            return new Response(
                CheckMollieResponse.create({
                    organization: await AuthenticatedStructures.organization(organization),
                    profiles: [],
                }),
            );
        }
        const [profiles, status, account] = await Promise.all([
            service.getProfiles(),
            service.getOnboardingStatus(),
            service.getAccount(),
        ]);
        organization.privateMeta.mollieOnboarding = status;

        // Check profile is still valid
        if (organization.privateMeta.mollieProfile) {
            const s = organization.privateMeta.mollieProfile.id;
            const profile = profiles.find((p) => p.id === s);
            if (!profile) {
                organization.privateMeta.mollieProfile = null;
            } else {
                organization.privateMeta.mollieProfile = profile;
            }
        }

        await organization.save();

        if (request.request.getVersion() < 200) {
            return new Response(await AuthenticatedStructures.organization(organization));
        }

        return new Response(
            CheckMollieResponse.create({
                organization: await AuthenticatedStructures.organization(organization),
                profiles,
                account,
            }),
        );
    }
}
