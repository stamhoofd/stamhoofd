import { DataRetentionPolicy } from '@stamhoofd/models';
import type { DataRetentionTermLookup } from '@stamhoofd/structures';
import {
    DataRetentionTerm,
    getDataRetentionReviewedLookupKey,
    getDataRetentionRecordCategoryKey,
    getDataRetentionRecordKey,
} from '@stamhoofd/structures';

import { TenantContext } from '../../helpers/TenantContext.js';

const RECORD_KEY_PREFIXES = [getDataRetentionRecordCategoryKey(''), getDataRetentionRecordKey('')];

/**
 * All stored terms of the tenant, loaded once so the planner does not query per object.
 */
export class DataRetentionTerms {
    private readonly recordLookups = new Map<string, DataRetentionTermLookup>();
    /**
     * Built once per organization: planners ask for it per member, order, invitation and account.
     */
    private readonly organizationLookups = new Map<string, DataRetentionTermLookup>();
    private platformLookup: DataRetentionTermLookup | null = null;

    /**
     * Whether any level set a term after last checked. Without one, the planner does not need to load when data was checked.
     */
    get hasReviewedTerms(): boolean {
        return [this.platformTerms, ...this.organizationTerms.values()].some((terms) =>
            terms.some((term) => term.reviewedMonths !== null),
        );
    }

    private constructor(
        private readonly platformTerms: DataRetentionTerm[],
        private readonly organizationTerms: Map<string, DataRetentionTerm[]>,
    ) {}

    static async load(): Promise<DataRetentionTerms> {
        const rows = await DataRetentionPolicy.select()
            .where('tenantId', TenantContext.currentOrRoot.tenantId)
            .fetch();

        const platformTerms: DataRetentionTerm[] = [];
        const organizationTerms = new Map<string, DataRetentionTerm[]>();
        for (const row of rows) {
            const term = DataRetentionTerm.create({
                key: row.key,
                months: row.months,
                reviewedMonths: row.reviewedMonths,
            });
            if (row.organizationId === null) {
                platformTerms.push(term);
                continue;
            }
            const list = organizationTerms.get(row.organizationId) ?? [];
            list.push(term);
            organizationTerms.set(row.organizationId, list);
        }
        return new DataRetentionTerms(platformTerms, organizationTerms);
    }

    /**
     * The terms of the plan of this level, as they are recorded with the plan. For an organization, these are all its
     * own terms. For the platform, these are its own terms and the terms organizations set for their record categories.
     */
    getPlanTerms(planOrganizationId: string | null): DataRetentionTerm[] {
        if (planOrganizationId !== null) {
            return this.organizationTerms.get(planOrganizationId) ?? [];
        }
        return [
            ...this.platformTerms,
            ...[...this.organizationTerms.values()]
                .flat()
                .filter((term) =>
                    RECORD_KEY_PREFIXES.some((prefix) => term.key.startsWith(prefix)),
                ),
        ];
    }

    /**
     * The terms that apply to members in the plan of this level. For an organization, these are all its own terms,
     * so they also cover its orders. Within a platform, the platform sets the terms of members: the terms organizations
     * set for their record categories are in getRecordLookup.
     */
    getMemberLookup(planOrganizationId: string | null): DataRetentionTermLookup {
        return planOrganizationId === null
            ? this.getPlatformLookup()
            : this.getOrganizationLookup(planOrganizationId);
    }

    /**
     * The terms that apply to the record categories of one owner: the platform (null) or an organization, including
     * the record categories of its groups.
     *
     * Ids of record categories and records are chosen by the client, so another organization can use the same id.
     * Its terms must never apply to these categories: only the terms of the owner and the platform are combined.
     */
    getRecordLookup(
        planOrganizationId: string | null,
        ownerOrganizationId: string | null,
    ): DataRetentionTermLookup {
        if (planOrganizationId !== null || ownerOrganizationId === null) {
            return this.getMemberLookup(planOrganizationId);
        }
        let lookup = this.recordLookups.get(ownerOrganizationId);
        if (!lookup) {
            const ownTerms = (this.organizationTerms.get(ownerOrganizationId) ?? []).filter(
                (term) => RECORD_KEY_PREFIXES.some((prefix) => term.key.startsWith(prefix)),
            );
            // The terms of the platform come last, so they win for the ids of its own record categories
            lookup =
                ownTerms.length === 0
                    ? this.getPlatformLookup()
                    : toLookup([...ownTerms, ...this.platformTerms]);
            this.recordLookups.set(ownerOrganizationId, lookup);
        }
        return lookup;
    }

    /**
     * The terms the platform sets itself, e.g. of its own emails and audit logs.
     */
    getPlatformLookup(): DataRetentionTermLookup {
        this.platformLookup ??= toLookup(this.platformTerms);
        return this.platformLookup;
    }

    /**
     * The terms of the data of one level: the platform (null) or an organization, e.g. its documents, emails and audit logs.
     */
    getLevelLookup(organizationId: string | null): DataRetentionTermLookup {
        return organizationId === null
            ? this.getPlatformLookup()
            : this.getOrganizationLookup(organizationId);
    }

    /**
     * The terms an organization sets itself, e.g. of its orders.
     */
    getOrganizationLookup(organizationId: string): DataRetentionTermLookup {
        let lookup = this.organizationLookups.get(organizationId);
        if (!lookup) {
            lookup = toLookup(this.organizationTerms.get(organizationId) ?? []);
            this.organizationLookups.set(organizationId, lookup);
        }
        return lookup;
    }
}

export function toLookup(terms: DataRetentionTerm[]): DataRetentionTermLookup {
    const map = new Map<string, number | null>();
    for (const term of terms) {
        map.set(term.key, term.months);
        map.set(getDataRetentionReviewedLookupKey(term.key), term.reviewedMonths);
    }
    return (key) => map.get(key);
}
