import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { EncryptionKey as EncryptionKeyStruct } from '@stamhoofd/structures';
import { ApproveEncryptionKeyRequest } from '@stamhoofd/structures';

import { EncryptionKeyApprovalService } from '../../../services/EncryptionKeyApprovalService.js';
import { EncryptionKeyService } from '../../../services/EncryptionKeyService.js';

type Params = { id: string };
type Query = undefined;
type Body = ApproveEncryptionKeyRequest;
type ResponseBody = EncryptionKeyStruct;

/**
 * Approve the pending key @id with an active key. See EncryptionKeyApprovalService.
 */
export class ApproveEncryptionKeyEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = ApproveEncryptionKeyRequest as Decoder<ApproveEncryptionKeyRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }
        const params = Endpoint.parseParameters(request.url, '/encryption-keys/@id/approve', {
            id: String,
        });
        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const { user, organization } = await EncryptionKeyService.authenticate({
            sensitive: true,
        });

        const key = await EncryptionKeyApprovalService.approve({
            organizationId: organization?.id ?? null,
            pendingKeyId: request.params.id,
            user,
            body: request.body,
        });

        const [struct] = await EncryptionKeyService.getStructures([key]);
        return new Response(struct);
    }
}
