import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { BelcotaxConnection, BelcotaxSubmission } from '@stamhoofd/models';
import type { BelcotaxSubmission as BelcotaxSubmissionStruct } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';

import { Context } from '../../../../helpers/Context.js';
import { getBelcotaxTemplate } from './GetDocumentTemplateBelcotaxEndpoint.js';

type Params = { id: string; submissionId: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = BelcotaxSubmissionStruct;

/**
 * The result of a bulk that an administrator sent for this template
 */
export class GetDocumentTemplateBelcotaxSubmissionEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/document-templates/@id/belcotax/submissions/@submissionId',
            { id: String, submissionId: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const template = await getBelcotaxTemplate(request.params.id);
        const connection = await BelcotaxConnection.getForTemplate(template);
        const submission = await BelcotaxSubmission.getByID(request.params.submissionId);

        // A bulk of the platform connection without organization contains documents of other organizations
        if (
            !connection ||
            !submission ||
            submission.connectionId !== connection.id ||
            submission.organizationId !== template.organizationId
        ) {
            throw Context.auth.notFoundOrNoAccess();
        }
        return new Response(submission.getStructure());
    }
}
