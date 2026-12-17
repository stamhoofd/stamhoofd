import { Organization, Platform, RegistrationPeriod } from '@stamhoofd/models';
import type { Platform as PlatformStruct } from '@stamhoofd/structures';
import { DATA_RETENTION_FEATURE_FLAG } from '@stamhoofd/structures';

import { DataRetentionExistingRecords } from './DataRetentionExistingRecords.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';

export type DataRetentionPeriods = Map<string, { startDate: Date; endDate: Date }>;

/**
 * What the planners of one call of the cron, or of one request, all need: loaded once and shared between them.
 * Never keep it longer: a question that was added since the existing records were loaded would be seen as deleted.
 */
export class DataRetentionPlannerSources {
    private existingRecords: Promise<DataRetentionExistingRecords> | null = null;

    private constructor(
        readonly terms: DataRetentionTerms,
        readonly platform: PlatformStruct,
        /**
         * In userMode organization, only organizations that turned data retention on. Undefined for all organizations.
         */
        readonly organizationIds: string[] | undefined,
        readonly periods: DataRetentionPeriods,
    ) {}

    static async load(): Promise<DataRetentionPlannerSources> {
        const periods: DataRetentionPeriods = new Map();
        for (const period of await RegistrationPeriod.select(
            'id',
            'startDate',
            'endDate',
        ).fetch()) {
            periods.set(period.id, { startDate: period.startDate, endDate: period.endDate });
        }
        return new DataRetentionPlannerSources(
            await DataRetentionTerms.load(),
            await Platform.getSharedStruct(),
            STAMHOOFD.userMode === 'organization' ? await loadEnabledOrganizationIds() : undefined,
            periods,
        );
    }

    /**
     * Reads every organization and group, so only loaded when the first member or order is evaluated.
     */
    async getExistingRecords(): Promise<DataRetentionExistingRecords> {
        this.existingRecords ??= DataRetentionExistingRecords.load();
        return await this.existingRecords;
    }
}

/**
 * In userMode organization, data retention only runs for organizations that turned it on.
 */
async function loadEnabledOrganizationIds(): Promise<string[]> {
    const organizations = await Organization.select('id', 'privateMeta').fetch();
    return organizations
        .filter((organization) =>
            organization.privateMeta.featureFlags.includes(DATA_RETENTION_FEATURE_FLAG),
        )
        .map((organization) => organization.id);
}
