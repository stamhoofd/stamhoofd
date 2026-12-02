import {
    BelcotaxConnection,
    BelcotaxSubmission,
    Document,
    DocumentTemplate,
} from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { DocumentStatus } from '@stamhoofd/structures';
import { BelcotaxSubmissionStatus } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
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

type BelcotaxDocumentState = {
    /**
     * Null when Belcotax has nothing and should have nothing for this document
     */
    upToDate: boolean | null;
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
    static async getStates(documents: Document[]): Promise<Map<string, BelcotaxDocumentState>> {
        const templateIds = [...new Set(documents.map((d) => d.templateId))];
        const templates = templateIds.length ? await DocumentTemplate.getByIDs(...templateIds) : [];

        const result = new Map<string, BelcotaxDocumentState>();
        for (const template of templates) {
            const hash = this.expectedHasher(template);
            for (const document of documents.filter((d) => d.templateId === template.id)) {
                const expectedHash = hash(document);
                const upToDate = this.isUpToDate(expectedHash, document.belcotaxHash);
                result.set(document.id, {
                    upToDate,
                    refused:
                        upToDate === false &&
                        this.isRefused(expectedHash, document.belcotaxRefusedHash),
                });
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
        const refusedDocumentIds: string[] = [];
        const sendableIds = new Set<string>();
        for await (const pending of this.getPendingDocuments(template)) {
            pendingCount += pending.length;
            for (const { document, expectedHash, refused } of pending) {
                // A cancellation is sent whatever the status
                if (expectedHash !== null && document.status === DocumentStatus.MissingData) {
                    problemCount++;
                } else if (refused) {
                    refusedDocumentIds.push(document.id);
                } else {
                    sendableIds.add(document.id);
                }
            }
        }

        const templateIssues = this.isExpectedInBelcotax(template)
            ? BelcotaxJsonlService.getTemplateIssues({
                  id: template.id,
                  year: template.year,
                  fieldAnswers: template.settings.fieldAnswers,
              })
            : [];

        const connection = await BelcotaxConnection.getForTemplate(template);
        const last = connection
            ? await BelcotaxSubmission.getLast(connection.id, template.organizationId)
            : null;
        return BelcotaxTemplateStatus.create({
            pendingCount,
            problemCount,
            refusedDocumentIds,
            lastSubmissionRejected:
                last?.status === BelcotaxSubmissionStatus.Rejected &&
                last.documents.some((d) => sendableIds.has(d.documentId)),
            templateIssues: templateIssues.map((issue) => issue.message),
            connectionProblem: !connection || connection.hasAuthProblem,
            submissionInProgress: connection
                ? !!(await BelcotaxSubmission.getInProgress(connection.id))
                : false,
        });
    }
}
