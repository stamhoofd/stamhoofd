import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { EncryptionKeyUnlockData } from '@stamhoofd/structures';

import { Context } from '../../../helpers/Context.js';
import { EncryptionKeyService } from '../../../services/EncryptionKeyService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = undefined;
type ResponseBody = EncryptionKeyUnlockData[];

/**
 * What the browser needs to unlock an active security key: the active keys of the
 * organization of the request for any of its administrators, and the active keys of the
 * platform for any administrator of the platform.
 *
 * The private keys are encrypted with the PRF output of the security key, so only a touch
 * of that key opens them.
 */
export class GetEncryptionKeyUnlockDataEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }
        const params = Endpoint.parseParameters(request.url, '/encryption-keys/unlock-data', {});
        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(_request: DecodedRequest<Params, Query, Body>) {
        await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        const levels = await EncryptionKeyService.getUnlockableLevels();
        if (levels.length === 0) {
            throw Context.auth.error();
        }

        const keys = await EncryptionKeyService.getActiveKeys(levels);
        return new Response(EncryptionKeyService.getUnlockData(keys));
    }
}
