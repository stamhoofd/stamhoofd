import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { RegistrationInvitation } from '@stamhoofd/models';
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

import { loadEnabledOrganizationIds } from './DataRetentionMemberPlanner.js';
import type { DataRetentionDecision, DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { isDecisionDue } from './DataRetentionPlanner.js';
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
        buildDataRetentionContext({ platformCategories: [], organizationCategories: [], groups: [] }),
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
        dueAt: termMonths === null ? null : addDataRetentionMonths(invitation.createdAt, termMonths),
        heldBy: [],
    };
}

export class DataRetentionInvitationPlanner implements DataRetentionObjectPlanner {
    readonly objectTypes = [DataRetentionObjectType.RegistrationInvitation];

    private constructor(
        private readonly terms: DataRetentionTerms,
        /**
         * In userMode organization, only organizations that turned data retention on. Undefined for all invitations.
         */
        private readonly organizationIds: string[] | undefined,
    ) {}

    static async create(): Promise<DataRetentionInvitationPlanner> {
        return new DataRetentionInvitationPlanner(
            await DataRetentionTerms.load(),
            STAMHOOFD.userMode === 'organization' ? await loadEnabledOrganizationIds() : undefined,
        );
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

    async execute(item: DataRetentionPlannedItem) {
        await RegistrationInvitation.delete().where('id', item.objectId);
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
