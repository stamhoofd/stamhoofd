import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { DocumentTemplate } from '@stamhoofd/models';
import { FiscalDocumentYearHelper } from '@stamhoofd/utility';

import { Context } from '../../../../helpers/Context.js';
import { DocumentRenderService } from '../../../../services/DocumentRenderService.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = Buffer;

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class GetDocumentTemplateXMLEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/document-templates/@id/xml',
            { id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.canManageDocuments(organization.id))) {
            throw Context.auth.error();
        }

        const template = await DocumentTemplate.getByID(request.params.id);
        if (!template || !(await Context.auth.canAccessDocumentTemplate(template))) {
            throw Context.auth.notFoundOrNoAccess($t('%EK'));
        }

        if (
            template.privateSettings.templateDefinition.type === 'fiscal' &&
            !new FiscalDocumentYearHelper().isXmlExportSupported(template.year)
        ) {
            throw new SimpleError({
                code: 'xml_export_not_supported',
                message:
                    'Fiscal documents from income year 2026 onwards can no longer be exported as XML',
                human: $t('%ZzJ'),
            });
        }

        // Update documents
        const xml = await DocumentRenderService.getRenderedXml(template, organization);
        if (!xml) {
            throw new SimpleError({
                code: 'failed_generating',
                message: $t(
                    'Er ging iets mis bij het aanmaken van het document. Probeer later opnieuw en neem contact met ons op als het probleem blijft herhalen.',
                ),
            });
        }

        const response = new Response(Buffer.from(xml, 'utf8'));
        response.headers['content-type'] = 'text/plain; charset=utf-8'; // avoid JS execution
        response.headers['content-length'] = Buffer.byteLength(xml, 'utf8').toString();
        return response;
    }
}
