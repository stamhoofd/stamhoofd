import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { AuditLog, Document, DocumentTemplate } from '@stamhoofd/models';
import { SQL, SQLOrderBy, SQLWhereSign } from '@stamhoofd/node-sql';
import type { DataRetentionTermLookup } from '@stamhoofd/structures';
import {
    addDataRetentionMonths,
    DataRetentionAction,
    DataRetentionKey,
    DataRetentionObjectType,
    getDataRetentionTerm,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { AuditLogService } from '../AuditLogService.js';
import type { DeletionLogBatch, DeletionLogRef } from '../DeletionLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import type { DataRetentionPlannerSources } from './DataRetentionPlannerSources.js';
import type { DataRetentionDecision, DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { emptyDataRetentionContext, isDecisionDue } from './DataRetentionPlanner.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';

export type DocumentRetentionFacts = Pick<Document, 'id' | 'organizationId' | 'createdAt'> & {
    /**
     * The year of the template, or null when it has none (or the template is gone).
     */
    year: number | null;
    isFiscal: boolean;
};

/**
 * The end of the year the document was made for, in Belgian time: the first moment of the next year.
 */
export function getDocumentTermStart(
    facts: Pick<DocumentRetentionFacts, 'year' | 'createdAt'>,
): Date {
    if (!facts.year) {
        return facts.createdAt;
    }
    return Formatter.luxon(facts.createdAt)
        .set({ year: facts.year + 1, month: 1, day: 1 })
        .startOf('day')
        .toJSDate();
}

/**
 * Fiscal certificates and other documents have their own term. Nothing keeps a document.
 * Documents are always in the plan of their organization.
 */
export function planDocument(
    facts: DocumentRetentionFacts,
    lookup: DataRetentionTermLookup,
): DataRetentionDecision {
    const key = facts.isFiscal ? DataRetentionKey.FiscalDocuments : DataRetentionKey.OtherDocuments;
    const termMonths = getDataRetentionTerm(key, lookup, emptyDataRetentionContext);
    const startAt = getDocumentTermStart(facts);
    return {
        objectType: DataRetentionObjectType.Document,
        objectId: facts.id,
        organizationId: facts.organizationId,
        action: DataRetentionAction.Delete,
        key,
        keyName: null,
        fields: null,
        termMonths,
        startAt,
        dueAt: termMonths === null ? null : addDataRetentionMonths(startAt, termMonths),
        heldBy: [],
    };
}

export class DataRetentionDocumentPlanner implements DataRetentionObjectPlanner {
    readonly name = 'Document';
    readonly objectTypes = [DataRetentionObjectType.Document];

    private readonly templates = new Map<
        string,
        { year: number | null; isFiscal: boolean } | null
    >();

    private constructor(
        private readonly terms: DataRetentionTerms,
        /**
         * In userMode organization, only organizations that turned data retention on. Undefined for all documents.
         */
        private readonly organizationIds: string[] | undefined,
    ) {}

    static create(sources: DataRetentionPlannerSources): DataRetentionDocumentPlanner {
        return new DataRetentionDocumentPlanner(sources.terms, sources.organizationIds);
    }

    /**
     * Writes to the deletion log first, so the document is deleted again after a backup is restored.
     */
    static async delete(documentId: string, { log }: { log?: DeletionLogBatch } = {}) {
        await DeletionLogService.addToBatch(
            [{ type: 'retention-deleted-document', id: documentId }],
            log,
        );
        await AuditLogService.disable(async () => {
            await Document.delete().where('id', documentId);
            await AuditLog.delete().where('objectId', documentId);
        });
    }

    async planBatch(
        cursor: string | null,
        { executeAt, limit }: { executeAt: Date; now: Date; limit: number },
    ) {
        const query = Document.select('id', 'organizationId', 'templateId', 'createdAt').where(
            'id',
            SQLWhereSign.Greater,
            cursor ?? '',
        );
        if (this.organizationIds) {
            query.where('organizationId', this.organizationIds);
        }
        const documents = await query
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();
        if (documents.length === 0) {
            return null;
        }
        return {
            cursor: documents[documents.length - 1].id,
            decisions: (await this.planAll(documents)).filter((decision) =>
                isDecisionDue(decision, executeAt),
            ),
        };
    }

    async evaluate(items: DataRetentionPlannedItem[]) {
        const documents = await Document.select('id', 'organizationId', 'templateId', 'createdAt')
            .where(
                'id',
                items.map((item) => item.objectId),
            )
            .fetch();
        return await this.planAll(documents);
    }

    getDeletionLogEntries(item: DataRetentionPlannedItem): DeletionLogRef[] {
        return [{ type: 'retention-deleted-document', id: item.objectId }];
    }

    async execute(
        item: DataRetentionPlannedItem,
        _fields: unknown,
        { log }: { log: DeletionLogBatch },
    ) {
        await DataRetentionDocumentPlanner.delete(item.objectId, { log });
    }

    private async planAll(documents: Document[]) {
        await this.loadTemplates(documents.map((document) => document.templateId));
        return documents.map((document) => {
            const template = this.templates.get(document.templateId) ?? null;
            return planDocument(
                {
                    id: document.id,
                    organizationId: document.organizationId,
                    createdAt: document.createdAt,
                    year: template?.year ?? null,
                    isFiscal: template?.isFiscal ?? false,
                },
                this.terms.getOrganizationLookup(document.organizationId),
            );
        });
    }

    private async loadTemplates(templateIds: string[]) {
        const missing = [...new Set(templateIds)].filter((id) => !this.templates.has(id));
        if (missing.length === 0) {
            return;
        }
        const templates = await DocumentTemplate.select('id', 'year', 'privateSettings')
            .where('id', missing)
            .fetch();
        for (const id of missing) {
            const template = templates.find((t) => t.id === id);
            this.templates.set(
                id,
                template
                    ? {
                          year: template.year || null,
                          isFiscal: template.privateSettings.templateDefinition.type === 'fiscal',
                      }
                    : null,
            );
        }
    }
}
