import { AuditLog } from '@stamhoofd/models';
import { registerTenantCron } from './helpers/registerTenantCron.js';

let lastRunDate: number | null = null;

registerTenantCron('clearOldAuditLogIps', clearOldAuditLogIps);

/**
 * IP addresses in the audit logs are only kept for 2 years. Runs every night at 5 AM.
 */
export async function clearOldAuditLogIps() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    const hour = now.getHours();

    // between 5 and 6 AM
    if (hour !== 5 && STAMHOOFD.environment !== 'development') {
        return;
    }

    const cleared = await clearAuditLogIpsOlderThanTwoYears(now);
    console.debug(`Cleared the IP address of ${cleared} audit logs.`);

    lastRunDate = now.getDate();
}

export async function clearAuditLogIpsOlderThanTwoYears(now: Date): Promise<number> {
    const twoYearsAgo = new Date(now);
    twoYearsAgo.setFullYear(twoYearsAgo.getFullYear() - 2);

    const result = await AuditLog.update()
        .set('ip', null)
        .where('createdAt', '<', twoYearsAgo)
        .where('ip', '!=', null)
        .update();

    return result.changedRows;
}
