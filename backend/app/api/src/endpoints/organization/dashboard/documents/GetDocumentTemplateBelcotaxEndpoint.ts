import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { DocumentTemplate } from '@stamhoofd/models';
import { BelcotaxFeatureFlag } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import type { BelcotaxTemplateStatus } from '@stamhoofd/structures/belcotax/BelcotaxTemplateStatus.js';

import { Context } from '../../../../helpers/Context.js';
import { BelcotaxDocumentStateService } from '../../../../services/belcotax/BelcotaxDocumentStateService.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = BelcotaxTemplateStatus;

/**
 * How many documents of a fiscal template still have to be sent to (or cancelled in) Belcotax
 */
export class GetDocumentTemplateBelcotaxEndpoint extends Endpoint<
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
            '/organization/document-templates/@id/belcotax',
            { id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const template = await getBelcotaxTemplate(request.params.id);
        return new Response(await BelcotaxDocumentStateService.getTemplateStatus(template));
    }
}

/**
 * A fiscal template this administrator can access, whose documents are sent to the Belcotax API
 */
export async function getBelcotaxTemplate(id: string) {
    const organization = await Context.setOrganizationScope();
    await Context.authenticate();

    if (!(await Context.auth.canManageDocuments(organization.id))) {
        throw Context.auth.error();
    }

    const template = await DocumentTemplate.getByID(id);
    if (!template || !(await Context.auth.canAccessDocumentTemplate(template))) {
        throw Context.auth.notFoundOrNoAccess($t('%EK'));
    }

    if (
        !(await Context.checkFeatureFlag(BelcotaxFeatureFlag)) ||
        !BelcotaxDocumentStateService.isSentToBelcotax(template)
    ) {
        throw new SimpleError({
            code: 'not_available',
            message: 'This template is not sent to the Belcotax API',
            human: $t('Deze attesten worden niet via Stamhoofd naar Belcotax verstuurd.'),
            statusCode: 400,
        });
    }
    return template;
}
