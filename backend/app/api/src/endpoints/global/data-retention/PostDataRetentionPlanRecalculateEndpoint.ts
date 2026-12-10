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
 * Checks what is in the current plan again, e.g. after extending a term. Only cancels: it never adds anything to the plan.
 * Runs in the background: the summary says whether it is still running.
 */
export class PostDataRetentionPlanRecalculateEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/data-retention/plan/recalculate',
            {},
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(_: DecodedRequest<Params, Query, Body>) {
        const { organization } = await DataRetentionPolicyService.authenticate();
        const organizationId = organization?.id ?? null;

        const plan = await DataRetentionPlanService.getCurrentPlan(organizationId);
        if (plan) {
            DataRetentionPlanService.startRecalculate(plan);
        }
        return new Response(await DataRetentionPlanService.getSummary(organizationId));
    }
}
