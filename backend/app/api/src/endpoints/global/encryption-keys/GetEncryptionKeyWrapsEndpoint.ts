import type { Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { EncryptionKeyWrap } from '@stamhoofd/structures';

import { EncryptionKeyApprovalService } from '../../../services/EncryptionKeyApprovalService.js';
import { EncryptionKeyService } from '../../../services/EncryptionKeyService.js';

type Params = { id: string };

class Query extends AutoEncoder {
    /**
     * The pending key that will be approved.
     */
    @field({ decoder: StringDecoder })
    for: string;
}
type Body = undefined;
type ResponseBody = EncryptionKeyWrap[];

/**
 * The wraps of an active key for all data that a pending key has to read, so the browser can wrap
 * them again for the pending key.
 */
export class GetEncryptionKeyWrapsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = Query as Decoder<Query>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }
        const params = Endpoint.parseParameters(request.url, '/encryption-keys/@id/wraps', {
            id: String,
        });
        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const { organization } = await EncryptionKeyService.authenticate({ sensitive: true });

        return new Response(
            await EncryptionKeyApprovalService.getWraps({
                organizationId: organization?.id ?? null,
                approvedByKeyId: request.params.id,
                pendingKeyId: request.query.for,
            }),
        );
    }
}
