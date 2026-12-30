import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { EncryptionPublicKeys } from '@stamhoofd/structures';

import { Context } from '../../../helpers/Context.js';
import { EncryptedDataService } from '../../../services/EncryptedDataService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = undefined;
type ResponseBody = EncryptionPublicKeys;

/**
 * The public keys to encrypt data of the level of the request for: the active keys of the
 * organization and of the platform, or of the platform only. Fails when the level has no
 * active key of its own.
 *
 * Public keys are not secret, so this needs no authentication.
 */
export class GetEncryptionPublicKeysEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }
        const params = Endpoint.parseParameters(request.url, '/encryption-keys/public', {});
        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(_request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        return new Response(await EncryptedDataService.getPublicKeys(organization?.id ?? null));
    }
}
