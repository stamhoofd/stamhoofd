import { BelcotaxConnection, Document, DocumentTemplate } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { DocumentStatus } from '@stamhoofd/structures';
import { BelcotaxTemplateStatus } from '@stamhoofd/structures/belcotax/BelcotaxTemplateStatus.js';

import { BelcotaxJsonlService } from './BelcotaxJsonlService.js';

type BelcotaxStateInput = Pick<Document, 'id' | 'status' | 'data'>;

export type BelcotaxPendingDocument = {
    /**
     * Only has the columns the state depends on
     */
    document: Document;
    /**
     * Hash of the fiche Belcotax should have, null when it should have none
     */
    expectedHash: string | null;
    /**
     * Belcotax refused exactly this fiche or cancellation before
     */
    refused: boolean;
};

const batchSize = 500;

/**
 * Compares what Belcotax accepted for a document (`belcotaxHash`) with the fiche it should have, to tell which
 * documents still have to be sent or cancelled. The fiche it should have is computed each time and never stored: a
 * stored hash goes stale when the conversion changes, and the certificates would be sent again every night.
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
    private static expectedHasher(
        template: DocumentTemplate,
    ): (document: BelcotaxStateInput) => string | null {
        if (!this.isExpectedInBelcotax(template)) {
            return () => null;
        }
        const hash = BelcotaxJsonlService.hasher({
            id: template.id,
            year: template.year,
            fieldAnswers: template.settings.fieldAnswers,
        });
        return (document) =>
            document.status === DocumentStatus.Deleted
                ? null
                : hash({ id: document.id, fieldAnswers: document.data.fieldAnswers });
    }

    static getExpectedHashes(
        template: DocumentTemplate,
        documents: BelcotaxStateInput[],
    ): Map<string, string | null> {
        const hash = this.expectedHasher(template);
        return new Map(documents.map((d) => [d.id, hash(d)]));
    }

    /**
     * Null when Belcotax has nothing and should have nothing for this document
     */
    static isUpToDate(expectedHash: string | null, belcotaxHash: string | null): boolean | null {
        if (expectedHash === null && belcotaxHash === null) {
            return null;
        }
        return expectedHash === belcotaxHash;
    }

    static isRefused(expectedHash: string | null, belcotaxRefusedHash: string | null) {
        return belcotaxRefusedHash === (expectedHash ?? Document.belcotaxCancellationHash);
    }

    /**
     * For documents of any template
     */
    static async getUpToDate(documents: Document[]): Promise<Map<string, boolean | null>> {
        const templateIds = [...new Set(documents.map((d) => d.templateId))];
        const templates = templateIds.length ? await DocumentTemplate.getByIDs(...templateIds) : [];

        const result = new Map<string, boolean | null>();
        for (const template of templates) {
            const hash = this.expectedHasher(template);
            for (const document of documents.filter((d) => d.templateId === template.id)) {
                result.set(document.id, this.isUpToDate(hash(document), document.belcotaxHash));
            }
        }
        return result;
    }

    /**
     * The documents of a template whose fiche in Belcotax differs from what it should be, in batches ordered by id
     */
    static async *getPendingDocuments(
        template: DocumentTemplate,
        { documentIds }: { documentIds?: string[] } = {},
    ): AsyncGenerator<BelcotaxPendingDocument[]> {
        const query = Document.select(
            'id',
            'templateId',
            'status',
            'belcotaxHash',
            'belcotaxRefusedHash',
            'data',
        ).where('templateId', template.id);
        if (documentIds) {
            query.andWhere('id', documentIds);
        }

        // A document that Belcotax should not have is only pending when Belcotax has it
        if (this.isExpectedInBelcotax(template)) {
            query.andWhere(
                SQL.where('status', '!=', DocumentStatus.Deleted).or('belcotaxHash', '!=', null),
            );
        } else {
            query.andWhere('belcotaxHash', '!=', null);
        }

        const hash = this.expectedHasher(template);
        for await (const documents of query.limit(batchSize).allBatched()) {
            const pending: BelcotaxPendingDocument[] = [];
            for (const document of documents) {
                const expectedHash = hash(document);
                if (this.isUpToDate(expectedHash, document.belcotaxHash) === false) {
                    pending.push({
                        document,
                        expectedHash,
                        refused: this.isRefused(expectedHash, document.belcotaxRefusedHash),
                    });
                }
            }
            if (pending.length > 0) {
                yield pending;
            }
        }
    }

    static async getTemplateStatus(template: DocumentTemplate): Promise<BelcotaxTemplateStatus> {
        let pendingCount = 0;
        let problemCount = 0;
        for await (const pending of this.getPendingDocuments(template)) {
            pendingCount += pending.length;
            problemCount += pending.filter(
                ({ document, expectedHash }) =>
                    // A cancellation is sent whatever the status
                    expectedHash !== null && document.status === DocumentStatus.MissingData,
            ).length;
        }

        const connection = await BelcotaxConnection.getForTemplate(template);
        return BelcotaxTemplateStatus.create({
            pendingCount,
            problemCount,
            connectionProblem: !connection || connection.hasAuthProblem,
        });
    }
}
