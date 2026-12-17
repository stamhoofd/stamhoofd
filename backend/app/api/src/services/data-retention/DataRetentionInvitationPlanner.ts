import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { AuditLog, RegistrationInvitation } from '@stamhoofd/models';
import { SQL, SQLOrderBy, SQLWhereSign } from '@stamhoofd/node-sql';
import type { DataRetentionTermLookup } from '@stamhoofd/structures';
import {
    addDataRetentionMonths,
    DataRetentionAction,
    DataRetentionKey,
    DataRetentionObjectType,
    getDataRetentionTerm,
} from '@stamhoofd/structures';

import { AuditLogService } from '../AuditLogService.js';
import type { DeletionLogBatch, DeletionLogRef } from '../DeletionLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import type { DataRetentionPlannerSources } from './DataRetentionPlannerSources.js';
import type { DataRetentionDecision, DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { emptyDataRetentionContext, isDecisionDue } from './DataRetentionPlanner.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';

type InvitationFacts = Pick<RegistrationInvitation, 'id' | 'organizationId' | 'createdAt'>;

/**
 * Invitations are deleted after their term, counted from when they were created. Nothing holds them.
 * They are in the same plan as the members: of the platform, or of their organization in userMode organization.
 */
export function planInvitation(
    invitation: InvitationFacts,
    lookup: DataRetentionTermLookup,
): DataRetentionDecision {
    const termMonths = getDataRetentionTerm(
        DataRetentionKey.Invitations,
        lookup,
        emptyDataRetentionContext,
    );
    return {
        objectType: DataRetentionObjectType.RegistrationInvitation,
        objectId: invitation.id,
        organizationId: STAMHOOFD.userMode === 'platform' ? null : invitation.organizationId,
        action: DataRetentionAction.Delete,
        key: DataRetentionKey.Invitations,
        keyName: null,
        fields: null,
        termMonths,
        startAt: invitation.createdAt,
        dueAt:
            termMonths === null ? null : addDataRetentionMonths(invitation.createdAt, termMonths),
        heldBy: [],
    };
}

export class DataRetentionInvitationPlanner implements DataRetentionObjectPlanner {
    readonly name = 'RegistrationInvitation';
    readonly objectTypes = [DataRetentionObjectType.RegistrationInvitation];

    private constructor(
        private readonly terms: DataRetentionTerms,
        /**
         * In userMode organization, only organizations that turned data retention on. Undefined for all invitations.
         */
        private readonly organizationIds: string[] | undefined,
    ) {}

    static create(sources: DataRetentionPlannerSources): DataRetentionInvitationPlanner {
        return new DataRetentionInvitationPlanner(sources.terms, sources.organizationIds);
    }

    async planBatch(
        cursor: string | null,
        { executeAt, limit }: { executeAt: Date; now: Date; limit: number },
    ) {
        const query = RegistrationInvitation.select('id', 'organizationId', 'createdAt').where(
            'id',
            SQLWhereSign.Greater,
            cursor ?? '',
        );
        if (this.organizationIds) {
            query.where('organizationId', this.organizationIds);
        }
        const invitations = await query
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(limit)
            .fetch();
        if (invitations.length === 0) {
            return null;
        }
        return {
            cursor: invitations[invitations.length - 1].id,
            decisions: this.planAll(invitations).filter((decision) =>
                isDecisionDue(decision, executeAt),
            ),
        };
    }

    async evaluate(items: DataRetentionPlannedItem[]) {
        const invitations = await RegistrationInvitation.select('id', 'organizationId', 'createdAt')
            .where(
                'id',
                items.map((item) => item.objectId),
            )
            .fetch();
        return this.planAll(invitations);
    }

    /**
     * Its audit logs name the member, so they go with it.
     */
    static async delete(invitationId: string, { log }: { log?: DeletionLogBatch } = {}) {
        // Logged first: a restored backup deletes the invitation again
        await DeletionLogService.addToBatch(
            [{ type: 'retention-deleted-invitation', id: invitationId }],
            log,
        );
        await AuditLogService.disable(async () => {
            await RegistrationInvitation.delete().where('id', invitationId);
            await AuditLog.delete().where('objectId', invitationId);
        });
    }

    getDeletionLogEntries(item: DataRetentionPlannedItem): DeletionLogRef[] {
        return [{ type: 'retention-deleted-invitation', id: item.objectId }];
    }

    async execute(
        item: DataRetentionPlannedItem,
        _fields: unknown,
        { log }: { log: DeletionLogBatch },
    ) {
        await DataRetentionInvitationPlanner.delete(item.objectId, { log });
    }

    private planAll(invitations: InvitationFacts[]) {
        return invitations.map((invitation) =>
            planInvitation(
                invitation,
                this.terms.getMemberLookup(
                    STAMHOOFD.userMode === 'platform' ? null : invitation.organizationId,
                ),
            ),
        );
    }
}
