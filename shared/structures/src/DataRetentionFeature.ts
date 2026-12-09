export const DATA_RETENTION_FEATURE_FLAG = 'data-retention';

/**
 * Without this flag, plans are recorded and shown, but never executed, and administrators get no email.
 * This lets us compare the numbers on production before anything is erased.
 */
export const DATA_RETENTION_EXECUTE_FEATURE_FLAG = 'data-retention-execute';

/**
 * Without this flag, payments, invoices and balance items are only counted: they are not in the plans, and the counts
 * only go to the logs and the webmaster. This lets us compare the numbers on production before they are announced.
 */
export const DATA_RETENTION_PAYMENTS_FEATURE_FLAG = 'data-retention-payments';

/**
 * Whether the data retention settings are available, for an organization or for the platform level (organizationFeatureFlags null).
 *
 * The platform has to allow it first. Within a platform, the terms of the platform apply to the data of every organization,
 * so every organization can see and extend them. In userMode organization there is no platform level, and an organization
 * only uses it after turning on its own flag.
 */
export function isDataRetentionEnabled({
    platformFeatureFlags,
    organizationFeatureFlags,
}: {
    platformFeatureFlags: string[];
    organizationFeatureFlags: string[] | null;
}): boolean {
    if (!platformFeatureFlags.includes(DATA_RETENTION_FEATURE_FLAG)) {
        return false;
    }
    if (STAMHOOFD.userMode === 'platform') {
        return true;
    }
    return organizationFeatureFlags?.includes(DATA_RETENTION_FEATURE_FLAG) ?? false;
}

export function isDataRetentionExecutionEnabled(platformFeatureFlags: string[]): boolean {
    return (
        platformFeatureFlags.includes(DATA_RETENTION_FEATURE_FLAG) &&
        platformFeatureFlags.includes(DATA_RETENTION_EXECUTE_FEATURE_FLAG)
    );
}

export function isDataRetentionPaymentsEnabled(platformFeatureFlags: string[]): boolean {
    return (
        platformFeatureFlags.includes(DATA_RETENTION_FEATURE_FLAG) &&
        platformFeatureFlags.includes(DATA_RETENTION_PAYMENTS_FEATURE_FLAG)
    );
}
