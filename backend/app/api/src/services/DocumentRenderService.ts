import { logs } from '@opentelemetry/api';
import {
    errorDiagnostics,
    isSimpleError,
    isSimpleErrors,
    reportException,
} from '@stamhoofd/common-errors';
import type { Document, Organization } from '@stamhoofd/models';
import { DocumentTemplate, Platform } from '@stamhoofd/models';
import { render } from '@stamhoofd/models/helpers/Handlebars.js';
import type { Platform as PlatformStruct, RecordAnswer } from '@stamhoofd/structures';
import { DocumentStatus, Version } from '@stamhoofd/structures';
import { Sorter } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/backend');

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Renders documents and document templates into HTML/XML.
 */
export class DocumentRenderService {
    /**
     * Build the handlebars context of a single document.
     */
    static buildDocumentContext(
        document: Document,
        template: DocumentTemplate,
        organization: Organization,
        platform: PlatformStruct,
    ) {
        // Convert the field answers in a simplified javascript object
        const data: Record<string, any> = {
            id: document.id,
            name: document.data.name,
            number: document.number,
            created_at: document.createdAt,
            organization: this.buildOrganizationContext(template, organization),
        };
        const platformLogo =
            platform.config.logoDocuments ??
            platform.config.horizontalLogo ??
            platform.config.squareLogo;
        const organizationLogo = organization.meta.horizontalLogo ?? organization.meta.squareLogo;
        const logo = organizationLogo || platformLogo;

        if (organizationLogo) {
            data['organization'] = {
                ...data['organization'],
                logo: organizationLogo.encode({ version: Version }) ?? null,
            };
        }

        if (platformLogo) {
            data['platform'] = {
                logo: platformLogo.encode({ version: Version }) ?? null,
            };
        }

        if (logo) {
            data['logo'] = logo.encode({ version: Version }) ?? null;
        }

        // A document only gets the template-wide answers when it is built, so it can miss answers added later on
        this.assignFieldAnswers(data, template.settings.fieldAnswers.values());
        this.assignFieldAnswers(data, document.data.fieldAnswers.values());
        this.assignFullContactName(data);
        return data;
    }

    /**
     * The organiser of a fiscal certificate only comes from the answers of its template: a later change to the
     * organization settings must not change certificates that were issued. Locked (v1) templates and other types
     * still fall back to the organization settings.
     */
    private static buildOrganizationContext(
        template: DocumentTemplate,
        organization: Organization,
    ): Record<string, any> {
        if (template.privateSettings.templateDefinition.type === 'fiscal' && !template.isLocked) {
            return {};
        }
        return {
            name: organization.name,
            companyName: organization.meta.companies[0]?.fullName || organization.name,
            companyNumber: organization.meta.companies[0]?.companyNumber || null,
            address: organization.address,
            companyAddress: organization.meta.companies[0]?.address ?? organization.address,
        };
    }

    /**
     * Field ids are dot separated paths into the context, e.g. 'registration.price'.
     * They are user input, so keys that reach the prototype chain are rejected.
     */
    private static assignFieldAnswers(
        data: Record<string, any>,
        fieldAnswers: Iterable<RecordAnswer>,
    ) {
        for (const field of fieldAnswers) {
            const keys = field.settings.id.split('.');
            if (keys.some((key) => !key || FORBIDDEN_KEYS.has(key))) {
                throw new Error('Invalid field id');
            }
            const lastKey = keys.pop()!;
            let current = data;
            for (const key of keys) {
                if (!Object.hasOwn(current, key) || !current[key]) {
                    current[key] = {};
                }
                current = current[key];

                if (typeof current !== 'object') {
                    throw new Error('Invalid field type');
                }
            }
            current[lastKey] = field.objectValue;
        }
    }

    /**
     * Custom layouts can still print the single contact name that was split for income year 2026. A document can keep
     * an outdated answer of that field until it is built again, so the separate names win.
     */
    private static assignFullContactName(data: Record<string, any>) {
        const name = [data.organization?.contactFirstName, data.organization?.contactLastName]
            .filter((part) => !!part)
            .join(' ');
        if (name) {
            data.organization.contactName = name;
        }
    }

    /**
     * Build the handlebars context of a whole template.
     *
     * Note that this writes: an XML export is the moment the numbering becomes final, so any gaps
     * left by deleted documents are closed and the new numbers are saved.
     */
    private static async buildTemplateContext(
        template: DocumentTemplate,
        organization: Organization,
    ) {
        // Convert the field answers in a simplified javascript object
        const documents = (await template.buildAll({ generateNumbers: true }))
            .filter((d) => d.status === DocumentStatus.Published && !!d.number)
            .sort((a, b) => Sorter.byNumberValue(b.number ?? 0, a.number ?? 0));

        // Check numbers are strictly increasing
        let lastNumber = 0;
        for (const document of documents) {
            if (document.number !== lastNumber + 1) {
                document.number = lastNumber + 1;
                await document.save();
            }
            lastNumber = document.number;
        }

        const platform = await Platform.getSharedStruct();

        const data: Record<string, any> = {
            id: template.id,
            created_at: template.createdAt,
            documents: documents.map((d) =>
                this.buildDocumentContext(d, template, organization, platform),
            ),
            organization: this.buildOrganizationContext(template, organization),
        };

        this.assignFieldAnswers(data, template.settings.fieldAnswers.values());
        this.assignFullContactName(data);

        return data;
    }

    /**
     * Render a document with the html of the template it belongs to.
     */
    static async getRenderedHtml(
        document: Document,
        organization: Organization,
    ): Promise<string | null> {
        const template = await DocumentTemplate.getByID(document.templateId);
        if (!template) {
            return null;
        }

        return await this.getRenderedHtmlForTemplate(document, organization, template);
    }

    private static async getRenderedHtmlForTemplate(
        document: Document,
        organization: Organization,
        template: DocumentTemplate,
    ): Promise<string | null> {
        try {
            const platform = await Platform.getSharedStruct();
            const context = this.buildDocumentContext(document, template, organization, platform);
            const renderedHtml = await render(template.html, context);
            return renderedHtml;
        } catch (e) {
            void reportException({
                error: e,
                boundary: 'backend.document.render_html',
                logger,
                body: 'Failed to render document HTML',
                attributes: { errorType: errorDiagnostics(e).errorType },
            });
            return null;
        }
    }

    /**
     * Render the XML export of a template, containing all its published documents.
     *
     * Unlike getRenderedHtml this rethrows SimpleErrors: building the context finalises the document
     * numbering, and a failure there (a locked document for example) has to reach the user instead of
     * silently turning into a missing export.
     */
    static async getRenderedXml(
        template: DocumentTemplate,
        organization: Organization,
    ): Promise<string | null> {
        if (!template.privateSettings.templateDefinition.xmlExport) {
            return null;
        }

        try {
            const context = await this.buildTemplateContext(template, organization);
            const renderedHtml = await render(
                template.privateSettings.templateDefinition.xmlExport,
                context,
            );
            return renderedHtml;
        } catch (e) {
            if (isSimpleError(e) || isSimpleErrors(e)) {
                throw e;
            }
            void reportException({
                error: e,
                boundary: 'backend.document.render_xml',
                logger,
                body: 'Failed to render document XML',
                attributes: { errorType: errorDiagnostics(e).errorType },
            });
            return null;
        }
    }
}
