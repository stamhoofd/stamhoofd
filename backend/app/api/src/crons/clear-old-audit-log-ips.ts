import { logs, SeverityNumber } from '@opentelemetry/api';
import { AuditLog } from '@stamhoofd/models';
import { AutomaticDeletionService } from '../services/AutomaticDeletionService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

const logger = logs.getLogger('@stamhoofd/backend');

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

    const dryRun = await AutomaticDeletionService.isDryRun();
    const cleared = await clearAuditLogIpsOlderThanTwoYears(now, { dryRun });
    if (dryRun) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: '[Dry run] Would clear the IP address of audit logs',
            attributes: { count: cleared },
        });
    } else {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Cleared the IP address of audit logs',
            attributes: { count: cleared },
        });
    }

    lastRunDate = now.getDate();
}

/**
 * Returns the number of audit logs. A dry run only counts them.
 */
export async function clearAuditLogIpsOlderThanTwoYears(
    now: Date,
    options: { dryRun?: boolean } = {},
): Promise<number> {
    const twoYearsAgo = new Date(now);
    twoYearsAgo.setFullYear(twoYearsAgo.getFullYear() - 2);

    if (options.dryRun) {
        return await AuditLog.select()
            .where('createdAt', '<', twoYearsAgo)
            .where('ip', '!=', null)
            .count();
    }

    const result = await AuditLog.update()
        .set('ip', null)
        .where('createdAt', '<', twoYearsAgo)
        .where('ip', '!=', null)
        .update();

    return result.changedRows;
}
