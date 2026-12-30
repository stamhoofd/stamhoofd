import type { Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint } from '@stamhoofd/node-endpoints';

import { BelcotaxConnectionService } from '../../../services/belcotax/connection/BelcotaxConnectionService.js';

type Params = Record<string, never>;

class Query extends AutoEncoder {
    @field({ decoder: StringDecoder, optional: true })
    ticket?: string;
}

type Body = undefined;
type ResponseBody = undefined;

/**
 * Sends the browser to the login of FOD Financiën. The dashboard gets this link from
 * `BelcotaxConnectEndpoint`: only opening a page can give the browser the cookie that the callback
 * checks.
 */
export class BelcotaxStartEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = Query as Decoder<Query>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/oauth/belcotax/start', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        return await BelcotaxConnectionService.handleStart(request.query.ticket ?? '');
    }
}
