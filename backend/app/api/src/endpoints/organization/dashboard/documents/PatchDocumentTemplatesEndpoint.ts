import { logs } from '@opentelemetry/api';
import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { Document, DocumentTemplate } from '@stamhoofd/models';
import { isAbortedError } from '@stamhoofd/queues';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    DocumentStatus,
    DocumentTemplatePrivate,
    FiscalOrganiser,
    FiscalOrganiserField,
} from '@stamhoofd/structures';
import { FiscalDocumentYearHelper } from '@stamhoofd/utility';

import { SQL, SQLWhereSign } from '@stamhoofd/node-sql';
import { Context } from '../../../../helpers/Context.js';
import { DocumentTemplateAutomaticUpdates } from '../../../../helpers/DocumentTemplateAutomaticUpdates.js';
import { BelcotaxDocumentStateService } from '../../../../services/belcotax/BelcotaxDocumentStateService.js';
import { BelcotaxJsonlService } from '../../../../services/belcotax/BelcotaxJsonlService.js';
import { isBelcotaxEnabled } from '../../../../services/belcotax/isBelcotaxEnabled.js';
import { BelcotaxConnectionService } from '../../../../services/belcotax/connection/BelcotaxConnectionService.js';

const logger = logs.getLogger('@stamhoofd/backend');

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
            this.throwErrorIfMissingFiscalCompanyNumber(template, DocumentStatus.Draft);
            this.throwErrorIfPublishingIncompleteFiscalTemplate(template, DocumentStatus.Draft);
            await this.throwErrorIfBelcotaxConnectionMissing(template);

            await template.save();

            // todo: Generate documents (maybe in background)
            template.buildAll().catch((error) => {
                if (isAbortedError(error)) return;
                void reportException({
                    error,
                    boundary: 'backend.document.rebuild_template',
                    logger,
                    body: 'Failed to rebuild documents for template',
                });
            });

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
            const previousStatus = template.status;
            const previousUpdatesEnabled = template.updatesEnabled;
            const previousCompanyNumber = FiscalOrganiser.getCompanyNumber(
                template.settings.fieldAnswers,
            );
            const previousIsDeFactoAssociation = FiscalOrganiser.isDeFactoAssociation(
                template.settings.fieldAnswers,
            );
            const previousYear = template.year;
            const previousType = template.privateSettings.templateDefinition.type;

            const isRestoring = template.deletedAt !== null;

            if (isRestoring) {
                if (patch.deletedAt !== null) {
                    throw new SimpleError({
                        code: 'document_template_deleted',
                        message: 'Document template is deleted',
                        human: $t('%aAZ'),
                    });
                }

                template.deletedAt = null;
                template.status = DocumentStatus.Published;
                // The cron that stops automatic changes skipped the template while it was deleted
                template.updatesEnabled = !DocumentTemplateAutomaticUpdates.hasEnded(
                    template,
                    new Date(),
                );
            }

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
                        human: $t('%aAa'),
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

            const type = template.privateSettings.templateDefinition.type;
            if (
                previousStatus === DocumentStatus.Published &&
                (previousType === 'fiscal' || type === 'fiscal') &&
                (template.year !== previousYear || type !== previousType)
            ) {
                // The certificates that were issued already carry the year, and Belcotax cancels a fiche by its year
                throw new SimpleError({
                    code: 'fiscal_template_locked',
                    message: 'The year and type of a published fiscal template cannot change',
                    human: $t(
                        'Het jaar en het soort document kan je enkel wijzigen zolang de fiscale attesten een klad zijn.',
                    ),
                    field: template.year !== previousYear ? 'year' : undefined,
                });
            }

            if (shouldCheckIfAlreadyHasFiscalDocument || isRestoring) {
                await this.throwErrorIfAddMoreThanOneFiscalDocumentInYear(template, {
                    isRestoring,
                });
            }

            if (
                previousStatus === DocumentStatus.Published &&
                template.privateSettings.templateDefinition.type === 'fiscal' &&
                FiscalOrganiser.getCompanyNumber(template.settings.fieldAnswers) !==
                    previousCompanyNumber
            ) {
                // The certificates that were issued already carry this company number
                throw new SimpleError({
                    code: 'company_number_locked',
                    message: 'The company number of a published fiscal template cannot change',
                    human: $t(
                        'Het ondernemingsnummer kan je enkel wijzigen zolang de fiscale attesten een klad zijn.',
                    ),
                    field: FiscalOrganiserField.CompanyNumber,
                });
            }
            if (
                previousStatus === DocumentStatus.Published &&
                template.privateSettings.templateDefinition.type === 'fiscal' &&
                FiscalOrganiser.isDeFactoAssociation(template.settings.fieldAnswers) !==
                    previousIsDeFactoAssociation
            ) {
                // It decides whether the company number is a company number or a reference number
                throw new SimpleError({
                    code: 'company_number_locked',
                    message:
                        'Whether the organiser of a published fiscal template is a de facto association cannot change',
                    human: $t(
                        'Of de organisator een feitelijke vereniging is, kan je enkel wijzigen zolang de fiscale attesten een klad zijn.',
                    ),
                    field: FiscalOrganiserField.DeFactoAssociation,
                });
            }
            if (!isRestoring) {
                this.throwErrorIfMissingFiscalCompanyNumber(template, previousStatus);
            }
            this.throwErrorIfPublishingIncompleteFiscalTemplate(template, previousStatus);
            // Publishing, restoring or switching automatic changes back on starts keeping Belcotax up to date
            if (
                previousStatus === DocumentStatus.Draft ||
                isRestoring ||
                (!previousUpdatesEnabled && template.updatesEnabled)
            ) {
                await this.throwErrorIfBelcotaxConnectionMissing(template);
            }

            // Deleting a locked template is allowed, so restoring it has to be as well
            await template.save({ forceSave: isRestoring });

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

            if (template.deletedAt) {
                continue;
            }

            if (template.status === DocumentStatus.Draft) {
                await template.delete();
                continue;
            }

            // Without certificates in Belcotax there is nothing to cancel
            const inBelcotax = await Document.select('id')
                .where('templateId', template.id)
                .andWhere('belcotaxHash', '!=', null)
                .first(false);
            if (inBelcotax) {
                await this.throwErrorIfBelcotaxConnectionMissing(template);
            }

            // Members may already have downloaded these documents, so they are kept and the template can be restored
            template.deletedAt = new Date();
            await template.save({ forceSave: true });
        }

        return new Response(updatedTemplates);
    }

    /**
     * A published template keeps the company number it was published with (see company_number_locked), so only
     * drafts and the template that is being published are checked.
     */
    private throwErrorIfMissingFiscalCompanyNumber(
        template: DocumentTemplate,
        previousStatus: DocumentStatus,
    ) {
        if (
            previousStatus === DocumentStatus.Published ||
            template.privateSettings.templateDefinition.type !== 'fiscal' ||
            template.isLocked
        ) {
            return;
        }
        FiscalOrganiser.validateCompanyNumber(template.settings.fieldAnswers, template.year);
    }

    /**
     * From income year 2026 the certificates are sent to the Belcotax API. The organiser, contact person and certifier
     * are answers of the template that members cannot fix, so they do not make the certificates incomplete:
     * publishing is the last moment to ask for them.
     */
    private throwErrorIfPublishingIncompleteFiscalTemplate(
        template: DocumentTemplate,
        previousStatus: DocumentStatus,
    ) {
        if (
            template.status !== DocumentStatus.Published ||
            previousStatus === DocumentStatus.Published ||
            template.privateSettings.templateDefinition.type !== 'fiscal' ||
            new FiscalDocumentYearHelper().isXmlExportSupported(template.year)
        ) {
            return;
        }

        const issues = BelcotaxJsonlService.getTemplateIssues({
            id: template.id,
            year: template.year,
            fieldAnswers: template.settings.fieldAnswers,
        });
        if (issues.length === 0) {
            return;
        }
        throw new SimpleError({
            code: 'incomplete_fiscal_template',
            message:
                'A fiscal template needs complete organiser, contact and certifier data before it can be published',
            human:
                $t(
                    'De fiscale attesten kunnen nog niet gepubliceerd worden. Vul eerst de instellingen van de fiscale attesten aan:',
                ) +
                ' ' +
                issues.map((issue) => issue.message).join(' '),
        });
    }

    /**
     * Sending a published fiscal template to Belcotax from now on, or cancelling its fiches when it is deleted, needs a
     * working connection. A published template can not start or stop being sent: its year and type are locked.
     */
    private async throwErrorIfBelcotaxConnectionMissing(template: DocumentTemplate) {
        if (
            template.status !== DocumentStatus.Published ||
            !BelcotaxDocumentStateService.isSentToBelcotax(template)
        ) {
            return;
        }
        if (!(await isBelcotaxEnabled(Context.organization ?? null))) {
            return;
        }
        await BelcotaxConnectionService.requireWorkingConnection(template);
    }

    private async throwErrorIfAddMoreThanOneFiscalDocumentInYear(
        template: DocumentTemplate,
        { isRestoring = false }: { isRestoring?: boolean } = {},
    ): Promise<void> {
        if (template.privateSettings.templateDefinition.type !== 'fiscal') {
            return;
        }

        let query = SQL.select()
            .from(SQL.table(DocumentTemplate.table))
            .where(SQL.column('organizationId'), template.organizationId)
            .where(SQL.column('year'), template.year)
            .where(SQL.column('deletedAt'), null)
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
            if (isRestoring) {
                throw new SimpleError({
                    code: 'double_fiscal_document',
                    field: 'year',
                    message:
                        'This year already has another fiscal document, so this one can not be restored',
                    human: $t('%aCK', { year: template.year.toString() }),
                });
            }
            throw new SimpleError({
                code: 'double_fiscal_document',
                field: 'year',
                message: 'This year already has a fiscal document',
                human: $t('%1IS'),
            });
        }
    }
}
