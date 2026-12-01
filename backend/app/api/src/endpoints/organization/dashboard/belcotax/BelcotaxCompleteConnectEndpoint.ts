import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { BelcotaxCompleteConnectRequest } from '@stamhoofd/structures/belcotax/BelcotaxConnectRequest.js';
import type { BelcotaxConnection as BelcotaxConnectionStruct } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';

import { BelcotaxConnectionService } from '../../../../services/belcotax/connection/BelcotaxConnectionService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = BelcotaxCompleteConnectRequest;
type ResponseBody = BelcotaxConnectionStruct;

/**
 * Connects the company after the login at FOD Financiën, in the browser of the user who started it
 */
export class BelcotaxCompleteConnectEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = BelcotaxCompleteConnectRequest as Decoder<BelcotaxCompleteConnectRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/belcotax/connect/complete', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const { organization, user } = await BelcotaxConnectionService.authenticate();
        const connection = await BelcotaxConnectionService.completeConnect(
            organization,
            user,
            request.body.completionKey,
        );
        return new Response(connection.getStructure());
    }
}
