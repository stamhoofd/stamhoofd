import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { Document, DocumentTemplate, Member, Registration } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DocumentStatus, Document as DocumentStruct } from '@stamhoofd/structures';
import { DocumentService } from '../../../../services/DocumentService.js';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = PatchableArrayAutoEncoder<DocumentStruct>;
type ResponseBody = DocumentStruct[];

export class PatchDocumentEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new PatchableArrayDecoder(
        DocumentStruct as Decoder<DocumentStruct>,
        DocumentStruct.patchType() as Decoder<AutoEncoderPatchType<DocumentStruct>>,
        StringDecoder,
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/organization/documents', {});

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

        const updatedDocuments: Document[] = [];

        for (const patch of request.body.getPatches()) {
            const document = await Document.getByID(patch.id);
            if (
                !document ||
                !(await Context.auth.canAccessDocument(document, PermissionLevel.Write))
            ) {
                throw Context.auth.notFoundOrNoAccess($t('%EK'));
            }

            if (document.isLocked) {
                throw new SimpleError({
                    code: 'locked',
                    message: 'Document is locked',
                    human: $t('%1Uc'),
                });
            }

            if (patch.data) {
                document.data.patchOrPut(patch.data);
            }

            if (patch.status === DocumentStatus.Deleted) {
                const template = await this.getTemplate(document);
                await template.deleteDocument(document);
                if (document.existsInDatabase) {
                    updatedDocuments.push(document);
                }
                continue;
            }

            if (patch.status && document.status === DocumentStatus.Deleted) {
                await this.checkRestorable(document);
            }

            if (patch.status && document.status !== DocumentStatus.MissingData) {
                document.status = patch.status;
            }

            if (
                document.status === DocumentStatus.Draft ||
                document.status === DocumentStatus.Published
            ) {
                const template = await this.getTemplate(document);
                document.status = template.status;
            }

            await DocumentService.updateData(document);
            await document.save();

            // Return in response
            updatedDocuments.push(document);
        }

        for (const { put } of request.body.getPuts()) {
            // Create a new document
            const template = await DocumentTemplate.getByID(put.templateId);
            if (
                !template ||
                !(await Context.auth.canAccessDocumentTemplate(template, PermissionLevel.Write))
            ) {
                throw new SimpleError({
                    code: 'not_found',
                    message: 'Document template not found',
                    human: $t('%EM'),
                });
            }
            const document = new Document();
            document.organizationId = organization.id;
            document.templateId = template.id;
            document.status = put.status;
            document.data = put.data;

            if (
                document.status === DocumentStatus.Draft ||
                document.status === DocumentStatus.Published
            ) {
                document.status = template.status;
            }

            if (put.registrationId) {
                const registration = await Registration.getByID(put.registrationId);
                if (!registration) {
                    throw new SimpleError({
                        code: 'not_found',
                        message: 'Registration not found',
                        human: $t('%EN'),
                    });
                }
                document.registrationId = put.registrationId;
                put.memberId = registration.memberId;
            }
            if (put.memberId) {
                const member = await Member.getByIdWithUsersAndRegistrations(put.memberId);
                if (
                    !member ||
                    !(await Context.auth.canAccessMember(member, PermissionLevel.Read))
                ) {
                    throw new SimpleError({
                        code: 'not_found',
                        message: 'Member not found',
                        human: $t('%EO'),
                    });
                }
                document.memberId = put.memberId;
            }

            await DocumentService.updateData(document);
            await document.save();

            // Return in response
            updatedDocuments.push(document);
        }

        return new Response(await AuthenticatedStructures.documents(updatedDocuments));
    }

    /**
     * A registration that matches again after a deletion gets a new document. Restoring the deleted one
     * next to it would give the registration two active documents (for example two numbered certificates).
     */
    private async checkRestorable(document: Document) {
        if (!document.registrationId) {
            return;
        }
        const others = await Document.where(
            {
                templateId: document.templateId,
                registrationId: document.registrationId,
                status: { sign: '!=', value: DocumentStatus.Deleted },
                id: { sign: '!=', value: document.id },
            },
            { limit: 1 },
        );
        if (others.length > 0) {
            throw new SimpleError({
                code: 'document_replaced',
                message: 'This registration already has another document for the same template',
                human: $t(
                    'Dit document kan niet teruggezet worden omdat er voor deze inschrijving intussen al een nieuw document werd aangemaakt.',
                ),
                field: 'status',
            });
        }
    }

    private async getTemplate(document: Document) {
        const template = await DocumentTemplate.getByID(document.templateId);
        if (!template) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Document not found',
                human: $t('%EL'),
            });
        }
        return template;
    }
}
