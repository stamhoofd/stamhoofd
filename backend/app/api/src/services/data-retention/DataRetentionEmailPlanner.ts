import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { AuditLog, Email } from '@stamhoofd/models';
import { SQL, SQLOrderBy, SQLWhereSign } from '@stamhoofd/node-sql';
import type { DataRetentionTermLookup } from '@stamhoofd/structures';
import {
    addDataRetentionMonths,
    buildDataRetentionContext,
    DataRetentionAction,
    DataRetentionKey,
    DataRetentionObjectType,
    getDataRetentionTerm,
} from '@stamhoofd/structures';

import { AuditLogService } from '../AuditLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { loadEnabledOrganizationIds } from './DataRetentionMemberPlanner.js';
import type { DataRetentionDecision, DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { isDecisionDue } from './DataRetentionPlanner.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';

export type EmailRetentionFacts = Pick<Email, 'id' | 'organizationId' | 'sentAt' | 'createdAt'>;

const EMAIL_COLUMNS = ['id', 'organizationId', 'sentAt', 'createdAt'] as const;

/**
 * Emails are deleted after their term, counted from when they were sent (or created, for drafts). Nothing keeps them.
 * They are in the plan of their organization, or of the platform for emails of the platform.
 */
export function planEmail(facts: EmailRetentionFacts, lookup: DataRetentionTermLookup): DataRetentionDecision {
    const termMonths = getDataRetentionTerm(
        DataRetentionKey.Emails,
        lookup,
        buildDataRetentionContext({ platformCategories: [], organizationCategories: [], groups: [] }),
    );
    const startAt = facts.sentAt ?? facts.createdAt;
    return {
        objectType: DataRetentionObjectType.Email,
        objectId: facts.id,
        organizationId: facts.organizationId,
        action: DataRetentionAction.Delete,
        key: DataRetentionKey.Emails,
        keyName: null,
        fields: null,
        termMonths,
        startAt,
        dueAt: termMonths === null ? null : addDataRetentionMonths(startAt, termMonths),
        heldBy: [],
    };
}

export class DataRetentionEmailPlanner implements DataRetentionObjectPlanner {
    readonly objectTypes = [DataRetentionObjectType.Email];

    private constructor(
        private readonly terms: DataRetentionTerms,
        /**
         * In userMode organization, only organizations that turned data retention on: there is no platform level.
         * Undefined for all emails.
         */
        private readonly organizationIds: string[] | undefined,
    ) {}

    static async create(): Promise<DataRetentionEmailPlanner> {
        return new DataRetentionEmailPlanner(
            await DataRetentionTerms.load(),
            STAMHOOFD.userMode === 'organization' ? await loadEnabledOrganizationIds() : undefined,
        );
    }

    /**
     * Deletes the email with its recipients (ON DELETE CASCADE). Unsubscribes and bounces are stored per email address and stay.
     * Attachments are uploaded files: UploadedFileService deletes them when nothing refers to them anymore.
     */
    static async delete(emailId: string) {
        await DeletionLogService.add('retention-deleted-email', emailId);
        await AuditLogService.disable(async () => {
            await Email.delete().where('id', emailId);
            await AuditLog.delete().where('objectId', emailId);
        });
    }

    async planBatch(
        cursor: string | null,
        { executeAt, limit }: { executeAt: Date; now: Date; limit: number },
    ) {
        const query = Email.select(...EMAIL_COLUMNS).where('id', SQLWhereSign.Greater, cursor ?? '');
        if (this.organizationIds) {
            query.where('organizationId', this.organizationIds);
        }
        const emails = await query
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();
        if (emails.length === 0) {
            return null;
        }
        return {
            cursor: emails[emails.length - 1].id,
            decisions: this.planAll(emails).filter((decision) => isDecisionDue(decision, executeAt)),
        };
    }

    async evaluate(items: DataRetentionPlannedItem[]) {
        const emails = await Email.select(...EMAIL_COLUMNS)
            .where(
                'id',
                items.map((item) => item.objectId),
            )
            .fetch();
        return this.planAll(emails);
    }

    async execute(item: DataRetentionPlannedItem) {
        await DataRetentionEmailPlanner.delete(item.objectId);
    }

    private planAll(emails: EmailRetentionFacts[]) {
        return emails.map((email) => planEmail(email, this.terms.getLevelLookup(email.organizationId)));
    }
}
