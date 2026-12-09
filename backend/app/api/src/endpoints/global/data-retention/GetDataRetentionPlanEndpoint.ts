import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { DataRetentionPlanSummary } from '@stamhoofd/structures';

import { DataRetentionPlanService } from '../../../services/data-retention/DataRetentionPlanService.js';
import { DataRetentionPolicyService } from '../../../services/data-retention/DataRetentionPolicyService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = undefined;
type ResponseBody = DataRetentionPlanSummary;

/**
 * The current plan of the level of the request: the organization, or else the platform. Only counts, no names.
 */
export class GetDataRetentionPlanEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/data-retention/plan', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(_: DecodedRequest<Params, Query, Body>) {
        const { organization } = await DataRetentionPolicyService.authenticate();
        return new Response(await DataRetentionPlanService.getSummary(organization?.id ?? null));
    }
}
