import { Model } from '@stamhoofd/node-database';
import {
    BelcotaxConnection,
    BelcotaxSubmission,
    Document,
    DocumentTemplate,
} from '@stamhoofd/models';
import { DocumentStatus } from '@stamhoofd/structures';
import { BelcotaxTemplateStatus } from '@stamhoofd/structures/belcotax/BelcotaxTemplateStatus.js';

import { BelcotaxJsonlService } from './BelcotaxJsonlService.js';

/**
 * Fields of a template that change the fiches of its documents, or whether they should be in Belcotax at all
 */
const templateFields = ['settings', 'privateSettings', 'status', 'deletedAt', 'year'];

const documentFields = ['data', 'status', 'templateId'];

/**
 * Keeps `belcotaxExpectedHash` of every document equal to the hash of the fiche Belcotax should have. Comparing it
 * with `belcotaxHash` (what Belcotax accepted) tells which documents still have to be sent or cancelled, so an edit
 * that is undone again leaves nothing to send.
 */
export class BelcotaxDocumentStateService {
    static isSentToBelcotax(template: DocumentTemplate) {
        return (
            template.privateSettings.templateDefinition.type === 'fiscal' &&
            BelcotaxJsonlService.isSupportedYear(template.year)
        );
    }

    private static isExpectedInBelcotax(template: DocumentTemplate) {
        return (
            this.isSentToBelcotax(template) &&
            template.status !== DocumentStatus.Draft &&
            !template.deletedAt
        );
    }

    /**
     * Null for a document that Belcotax should not have: deleted, or of a draft or deleted template
     */
    static getExpectedHashes(
        template: DocumentTemplate,
        documents: Document[],
    ): Map<string, string | null> {
        const result = new Map<string, string | null>(documents.map((d) => [d.id, null]));
        if (!this.isExpectedInBelcotax(template)) {
            return result;
        }

        const included = documents.filter((d) => d.status !== DocumentStatus.Deleted);
        const hashes = BelcotaxJsonlService.hashes(
            { id: template.id, year: template.year, fieldAnswers: template.settings.fieldAnswers },
            included.map((d) => ({ id: d.id, fieldAnswers: d.data.fieldAnswers })),
        );
        for (const [id, hash] of hashes) {
            result.set(id, hash);
        }
        return result;
    }

    static async updateDocument(document: Document, template?: DocumentTemplate | null) {
        template = template ?? (await DocumentTemplate.getByID(document.templateId));
        if (!template) {
            return;
        }
        const hash = this.getExpectedHashes(template, [document]).get(document.id) ?? null;
        await this.storeExpectedHash(document, hash);
    }

    static async updateTemplate(template: DocumentTemplate) {
        if (!this.isExpectedInBelcotax(template)) {
            await Document.update()
                .set('belcotaxExpectedHash', null)
                .where('templateId', template.id)
                .andWhere('belcotaxExpectedHash', '!=', null)
                .update();
            return;
        }
        await this.updateDocuments(
            template,
            await Document.select().where('templateId', template.id).fetch(),
        );
    }

    /**
     * Only writes the documents whose expected hash changed, so running it again changes nothing
     */
    static async updateDocuments(template: DocumentTemplate, documents: Document[]) {
        const hashes = this.getExpectedHashes(template, documents);
        for (const document of documents) {
            await this.storeExpectedHash(document, hashes.get(document.id) ?? null);
        }
    }

    /**
     * Without save(): a locked document still follows its template, and its updatedAt should not change
     */
    private static async storeExpectedHash(document: Document, hash: string | null) {
        if (document.belcotaxExpectedHash === hash) {
            return;
        }
        await Document.update().set('belcotaxExpectedHash', hash).where('id', document.id).update();
        document.belcotaxExpectedHash = hash;
        document.markSaved({ belcotaxExpectedHash: hash });
    }

    static async getTemplateStatus(template: DocumentTemplate): Promise<BelcotaxTemplateStatus> {
        const pending = () =>
            Document.select()
                .where('templateId', template.id)
                .andWhere(Document.whereBelcotaxPending());

        const connection = await BelcotaxConnection.getForTemplate(template);
        return BelcotaxTemplateStatus.create({
            pendingCount: await pending().count(),
            problemCount: await pending().andWhere('status', DocumentStatus.MissingData).count(),
            connectionProblem: !connection || connection.hasAuthProblem,
            submissionInProgress: connection
                ? !!(await BelcotaxSubmission.getInProgress(connection.id))
                : false,
        });
    }

    static listening = false;

    static listen() {
        if (this.listening) {
            return;
        }
        this.listening = true;
        Model.modelEventBus.addListener(this, async (event) => {
            try {
                if (event.model instanceof Document) {
                    if (
                        event.type === 'created' ||
                        (event.type === 'updated' &&
                            documentFields.some((f) => f in event.changedFields))
                    ) {
                        await this.updateDocument(event.model);
                    }
                    return;
                }
                if (
                    event.model instanceof DocumentTemplate &&
                    event.type === 'updated' &&
                    templateFields.some((f) => f in event.changedFields)
                ) {
                    await this.updateTemplate(event.model);
                }
            } catch (e) {
                console.error('Failed to update the expected Belcotax hash', e);
            }
        });
    }
}
