import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { Document, DocumentTemplate } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DocumentStatus, DocumentTemplatePrivate } from '@stamhoofd/structures';

import { SQL, SQLWhereSign } from '@stamhoofd/node-sql';
import { Context } from '../../../../helpers/Context.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = PatchableArrayAutoEncoder<DocumentTemplatePrivate>;
type ResponseBody = DocumentTemplatePrivate[];

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class PatchDocumentTemplatesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new PatchableArrayDecoder(
        DocumentTemplatePrivate as Decoder<DocumentTemplatePrivate>,
        DocumentTemplatePrivate.patchType() as Decoder<
            AutoEncoderPatchType<DocumentTemplatePrivate>
        >,
        StringDecoder,
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/document-templates',
            {},
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.canManageDocuments(organization.id, PermissionLevel.Write))) {
            throw Context.auth.error();
        }

        const updatedTemplates: DocumentTemplatePrivate[] = [];

        for (const { put } of request.body.getPuts()) {
            // Creating new templates
            const template = new DocumentTemplate();
            template.privateSettings = put.privateSettings;
            template.settings = put.settings;
            template.status = put.status;
            template.html = put.html;
            template.updatesEnabled = put.updatesEnabled;
            template.year = put.year;
            template.organizationId = organization.id;

            await this.throwErrorIfAddMoreThanOneFiscalDocumentInYear(template);

            await template.save();

            // todo: Generate documents (maybe in background)
            template.buildAll().catch(console.error);

            // Return in response
            updatedTemplates.push(template.getPrivateStructure());
        }

        for (const patch of request.body.getPatches()) {
            const template = await DocumentTemplate.getByID(patch.id);
            if (
                !template ||
                !(await Context.auth.canAccessDocumentTemplate(template, PermissionLevel.Full))
            ) {
                throw Context.auth.notFoundOrNoAccess($t('%EP'));
            }

            let shouldCheckIfAlreadyHasFiscalDocument = false;

            if (patch.isLocked !== undefined) {
                template.isLocked = patch.isLocked;
            }

            if (patch.privateSettings) {
                const patchType = patch.privateSettings.templateDefinition?.type;

                // only check if type has changed and new type is fiscal
                shouldCheckIfAlreadyHasFiscalDocument =
                    patchType !== undefined &&
                    template.privateSettings.templateDefinition.type !== patchType &&
                    patchType === 'fiscal';

                template.privateSettings.patchOrPut(patch.privateSettings);
            }

            if (patch.settings) {
                template.settings.patchOrPut(patch.settings);
            }

            if (patch.status) {
                // Members may already have downloaded the published documents, so they must not disappear again
                if (
                    template.status === DocumentStatus.Published &&
                    patch.status !== DocumentStatus.Published
                ) {
                    throw new SimpleError({
                        code: 'document_template_already_published',
                        field: 'status',
                        message: 'A published document template cannot be unpublished',
                        human: $t(
                            'Een gepubliceerd document kan niet meer terug naar klad worden gezet.',
                        ),
                    });
                }
                template.status = patch.status;
            }

            if (patch.updatesEnabled !== undefined) {
                template.updatesEnabled = patch.updatesEnabled;
            }

            if (patch.html) {
                template.html = patch.html;
            }

            if (patch.year) {
                if (shouldCheckIfAlreadyHasFiscalDocument === false) {
                    shouldCheckIfAlreadyHasFiscalDocument = template.year !== patch.year;
                }

                template.year = patch.year;
            }

            if (shouldCheckIfAlreadyHasFiscalDocument) {
                await this.throwErrorIfAddMoreThanOneFiscalDocumentInYear(template);
            }

            await template.save();

            if (patch.isLocked !== undefined) {
                await Document.update()
                    .where('templateId', template.id)
                    .set('isLocked', template.isLocked)
                    .update();
            }

            // Update documents
            await template.buildAll();

            // Return in response
            updatedTemplates.push(template.getPrivateStructure());
        }

        for (const id of request.body.getDeletes()) {
            const template = await DocumentTemplate.getByID(id);
            if (
                !template ||
                !(await Context.auth.canAccessDocumentTemplate(template, PermissionLevel.Full))
            ) {
                throw new SimpleError({
                    code: 'not_found',
                    message: 'Template not found',
                    human: $t('%EQ'),
                });
            }

            await template.delete();
        }

        return new Response(updatedTemplates);
    }

    private async throwErrorIfAddMoreThanOneFiscalDocumentInYear(
        template: DocumentTemplate,
    ): Promise<void> {
        if (template.privateSettings.templateDefinition.type !== 'fiscal') {
            return;
        }

        let query = SQL.select()
            .from(SQL.table(DocumentTemplate.table))
            .where(SQL.column('organizationId'), template.organizationId)
            .where(SQL.column('year'), template.year)
            .where(
                SQL.jsonExtract(SQL.column('privateSettings'), '$.value.templateDefinition.type'),
                'fiscal',
            );

        // id is not set if put
        if (template.id) {
            query = query.where(SQL.column('id'), SQLWhereSign.NotEqual, template.id);
        }

        const result = await query.limit(1).count();

        if (result > 0) {
            throw new SimpleError({
                code: 'double_fiscal_document',
                field: 'year',
                message: 'This year already has a fiscal document',
                human: $t('%1IS'),
            });
        }
    }
}
