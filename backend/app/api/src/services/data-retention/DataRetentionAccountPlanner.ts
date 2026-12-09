import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { AuditLog, User } from '@stamhoofd/models';
import type { DataRetentionTermLookup } from '@stamhoofd/structures';
import {
    addDataRetentionMonths,
    buildDataRetentionContext,
    DATA_RETENTION_ACCOUNT_ACTIVITY_TRACKED_SINCE,
    DataRetentionAction,
    DataRetentionHoldReason,
    DataRetentionKey,
    DataRetentionObjectType,
    getDataRetentionTerm,
} from '@stamhoofd/structures';

import { AuditLogService } from '../AuditLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { UserAccountService } from '../UserAccountService.js';
import type { AccountRetentionFacts } from './DataRetentionFactsLoader.js';
import { DataRetentionFactsLoader } from './DataRetentionFactsLoader.js';
import { loadEnabledOrganizationIds } from './DataRetentionMemberPlanner.js';
import type { DataRetentionDecision, DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { isDecisionDue } from './DataRetentionPlanner.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';

/**
 * The last sign in. Without one since DATA_RETENTION_ACCOUNT_ACTIVITY_TRACKED_SINCE, that date (or the creation date when it is later).
 */
export function getAccountTermStart(facts: Pick<AccountRetentionFacts, 'lastActiveAt' | 'createdAt'>): Date {
    if (facts.lastActiveAt) {
        return facts.lastActiveAt;
    }
    return facts.createdAt > DATA_RETENTION_ACCOUNT_ACTIVITY_TRACKED_SINCE
        ? facts.createdAt
        : DATA_RETENTION_ACCOUNT_ACTIVITY_TRACKED_SINCE;
}

/**
 * Within a platform, accounts are shared between organizations and in the plan of the platform.
 * In userMode organization, in the plan of their organization. Null when the account is in no plan.
 */
export function getAccountPlanLevel(facts: Pick<AccountRetentionFacts, 'organizationId'>): { organizationId: string | null } | null {
    if (STAMHOOFD.userMode === 'platform') {
        return { organizationId: null };
    }
    return facts.organizationId ? { organizationId: facts.organizationId } : null;
}

/**
 * Accounts with administrator permissions, a linked member or an open balance are never deleted: heldBy says why.
 * These are not recorded in the plan; heldBy only cancels a planned account that became one of these.
 */
export function planAccount(
    facts: AccountRetentionFacts,
    organizationId: string | null,
    lookup: DataRetentionTermLookup,
): DataRetentionDecision {
    const termMonths = getDataRetentionTerm(
        DataRetentionKey.Accounts,
        lookup,
        buildDataRetentionContext({ platformCategories: [], organizationCategories: [], groups: [] }),
    );
    const startAt = getAccountTermStart(facts);
    const heldBy: DataRetentionHoldReason[] = [];
    if (facts.hasAdminPermissions) {
        heldBy.push(DataRetentionHoldReason.AdminAccount);
    }
    if (facts.hasLinkedMember) {
        heldBy.push(DataRetentionHoldReason.LinkedMember);
    }
    if (facts.hasOpenBalance) {
        heldBy.push(DataRetentionHoldReason.OpenBalance);
    }
    return {
        objectType: DataRetentionObjectType.User,
        objectId: facts.id,
        organizationId,
        action: DataRetentionAction.Delete,
        key: DataRetentionKey.Accounts,
        keyName: null,
        fields: null,
        termMonths,
        startAt,
        dueAt: termMonths === null ? null : addDataRetentionMonths(startAt, termMonths),
        heldBy,
    };
}

export class DataRetentionAccountPlanner implements DataRetentionObjectPlanner {
    readonly objectTypes = [DataRetentionObjectType.User];

    private constructor(
        private readonly loader: DataRetentionFactsLoader,
        private readonly terms: DataRetentionTerms,
        /**
         * In userMode organization, only organizations that turned data retention on. Undefined for all accounts.
         */
        private readonly organizationIds: string[] | undefined,
    ) {}

    static async create(): Promise<DataRetentionAccountPlanner> {
        return new DataRetentionAccountPlanner(
            await DataRetentionFactsLoader.create(),
            await DataRetentionTerms.load(),
            STAMHOOFD.userMode === 'organization' ? await loadEnabledOrganizationIds() : undefined,
        );
    }

    /**
     * Balance items, payments, orders and emails keep their data: their userId is set to null (ON DELETE SET NULL).
     */
    static async delete(userId: string) {
        await DeletionLogService.add('retention-deleted-user', userId);
        const user = await User.getByID(userId);
        await AuditLogService.disable(async () => {
            if (user) {
                await UserAccountService.delete(user);
            }
            await AuditLog.delete().where('objectId', userId);
        });
    }

    async planBatch(
        cursor: string | null,
        { executeAt, limit }: { executeAt: Date; now: Date; limit: number },
    ) {
        if (this.organizationIds?.length === 0) {
            return null;
        }
        const batch = await this.loader.loadAccountBatch(cursor, limit, this.organizationIds);
        if (!batch) {
            return null;
        }
        return {
            cursor: batch.lastId,
            // Kept accounts are never deleted, so they are not in the plan, not even as held
            decisions: this.planAll(batch.facts).filter(
                (decision) => isDecisionDue(decision, executeAt) && decision.heldBy.length === 0,
            ),
        };
    }

    async evaluate(items: DataRetentionPlannedItem[]) {
        return this.planAll(
            await this.loader.loadAccountsByIds(items.map((item) => item.objectId)),
        );
    }

    async execute(item: DataRetentionPlannedItem) {
        await DataRetentionAccountPlanner.delete(item.objectId);
    }

    private planAll(factsList: AccountRetentionFacts[]) {
        return factsList.flatMap((facts) => {
            const level = getAccountPlanLevel(facts);
            if (!level) {
                return [];
            }
            const lookup =
                level.organizationId === null
                    ? this.terms.getMemberLookup(null)
                    : this.terms.getOrganizationLookup(level.organizationId);
            return [planAccount(facts, level.organizationId, lookup)];
        });
    }
}
