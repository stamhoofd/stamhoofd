import { DataRetentionPolicy } from '@stamhoofd/models';
import type { DataRetentionTermLookup } from '@stamhoofd/structures';
import {
    DataRetentionTerm,
    getDataRetentionRecordCategoryKey,
    getDataRetentionRecordKey,
} from '@stamhoofd/structures';

import { TenantContext } from '../../helpers/TenantContext.js';

const RECORD_KEY_PREFIXES = [getDataRetentionRecordCategoryKey(''), getDataRetentionRecordKey('')];

/**
 * All stored terms of the tenant, loaded once so the planner does not query per object.
 */
export class DataRetentionTerms {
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
            const term = DataRetentionTerm.create({ key: row.key, months: row.months });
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
     * The terms that apply to members in the plan of this level. For an organization, these are all its own terms,
     * so they also cover its orders.
     *
     * Within a platform, the platform sets the terms of members, and organizations only set the terms of their own
     * record categories. Ids of record categories and records are unique, so those terms can be combined in one lookup.
     * In userMode organization, only the terms of the organization of the member apply.
     */
    getPlanTerms(planOrganizationId: string | null): DataRetentionTerm[] {
        if (planOrganizationId !== null) {
            return this.organizationTerms.get(planOrganizationId) ?? [];
        }
        return [
            ...this.platformTerms,
            ...[...this.organizationTerms.values()]
                .flat()
                .filter((term) => RECORD_KEY_PREFIXES.some((prefix) => term.key.startsWith(prefix))),
        ];
    }

    getMemberLookup(planOrganizationId: string | null): DataRetentionTermLookup {
        return toLookup(this.getPlanTerms(planOrganizationId));
    }

    /**
     * The terms the platform sets itself, e.g. of its own emails and audit logs.
     */
    getPlatformLookup(): DataRetentionTermLookup {
        return toLookup(this.platformTerms);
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
        return toLookup(this.organizationTerms.get(organizationId) ?? []);
    }
}

export function toLookup(terms: DataRetentionTerm[]): DataRetentionTermLookup {
    const map = new Map<string, number | null>(terms.map((term) => [term.key, term.months]));
    return (key) => map.get(key);
}
