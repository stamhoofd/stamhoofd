import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { DataRetentionPlanStatus } from '@stamhoofd/structures';

import { DataRetentionPlanService } from '../../../services/data-retention/DataRetentionPlanService.js';
import { DataRetentionPolicyService } from '../../../services/data-retention/DataRetentionPolicyService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = undefined;
type ResponseBody = DataRetentionPlanStatus;

/**
 * Whether the current plan is being recalculated. Polled while it runs, so it does not count the items of the plan.
 */
export class GetDataRetentionPlanStatusEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/data-retention/plan/status', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(_: DecodedRequest<Params, Query, Body>) {
        const { organization } = await DataRetentionPolicyService.authenticate();
        const plan = await DataRetentionPlanService.getCurrentPlan(organization?.id ?? null);
        return new Response(
            DataRetentionPlanStatus.create({
                recalculating: plan ? DataRetentionPlanService.isRecalculating(plan) : false,
            }),
        );
    }
}
