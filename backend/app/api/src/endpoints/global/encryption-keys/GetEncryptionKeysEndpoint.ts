import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { EncryptionKey } from '@stamhoofd/models';
import type { EncryptionKey as EncryptionKeyStruct } from '@stamhoofd/structures';

import { EncryptionKeyService } from '../../../services/EncryptionKeyService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = undefined;
type ResponseBody = EncryptionKeyStruct[];

/**
 * List the security keys of the level of the request, pending keys included. The keys of
 * the platform also apply to every organization, but are not listed for an organization.
 */
export class GetEncryptionKeysEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }
        const params = Endpoint.parseParameters(request.url, '/encryption-keys', {});
        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(_request: DecodedRequest<Params, Query, Body>) {
        const { organization } = await EncryptionKeyService.authenticate({ sensitive: false });

        const keys = await EncryptionKey.getForLevel(organization?.id ?? null);
        return new Response(await EncryptionKeyService.getStructures(keys));
    }
}
