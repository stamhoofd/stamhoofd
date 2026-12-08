import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { DataRetentionSettings } from '@stamhoofd/structures';
import { DataRetentionTerm } from '@stamhoofd/structures';

import { Context } from '../../../helpers/Context.js';
import { DataRetentionPolicyService } from '../../../services/data-retention/DataRetentionPolicyService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = DataRetentionTerm[];
type ResponseBody = DataRetentionSettings;

/**
 * Sets the terms of the level of the request: the organization, or else the platform.
 * Only terms that change need a recent authentication.
 */
export class PatchDataRetentionEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new ArrayDecoder(DataRetentionTerm as Decoder<DataRetentionTerm>);

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/data-retention', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const { organization, user } = await DataRetentionPolicyService.authenticate();
        await DataRetentionPolicyService.update(organization, user, request.body, () =>
            Context.authenticateFresh(),
        );
        return new Response(await DataRetentionPolicyService.getSettings(organization));
    }
}
