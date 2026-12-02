import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import type { BelcotaxSubmission } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { BelcotaxSubmitRequest } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';

import { Context } from '../../../../helpers/Context.js';
import { BelcotaxSubmissionService } from '../../../../services/belcotax/BelcotaxSubmissionService.js';
import { BelcotaxConnectionService } from '../../../../services/belcotax/connection/BelcotaxConnectionService.js';
import { getBelcotaxTemplate } from './GetDocumentTemplateBelcotaxEndpoint.js';

type Params = { id: string };
type Query = undefined;
type Body = BelcotaxSubmitRequest;
type ResponseBody = BelcotaxSubmission;

/**
 * Sends the pending documents of one fiscal template, or one of them, to Belcotax now, instead of waiting for the nightly bulk
 */
export class SubmitDocumentTemplateBelcotaxEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    bodyDecoder = BelcotaxSubmitRequest as Decoder<BelcotaxSubmitRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/document-templates/@id/belcotax/submit',
            { id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const template = await getBelcotaxTemplate(request.params.id);
        const connection = await BelcotaxConnectionService.requireWorkingConnection(template);

        // Also for the platform connection: an administrator only sends the documents of their own organization
        const submission = await BelcotaxSubmissionService.submit(
            connection,
            template.organizationId,
            {
                templateId: template.id,
                documentIds: request.body.documentId ? [request.body.documentId] : undefined,
                userId: Context.user?.id ?? null,
            },
        );

        if (!submission) {
            throw new SimpleError({
                code: 'belcotax_nothing_to_send',
                message: 'Nothing of this template has to be sent to Belcotax',
                human: $t('Er is niets om door te sturen naar Belcotax.'),
                statusCode: 400,
            });
        }
        return new Response(submission.getStructure());
    }
}
