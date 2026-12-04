import { logs, SeverityNumber } from '@opentelemetry/api';
import { registerTenantCron } from './helpers/registerTenantCron.js';
import { Email } from '@stamhoofd/models';
import { EmailStatus } from '@stamhoofd/structures';

const logger = logs.getLogger('@stamhoofd/backend');

let lastRunDate: number | null = null;

registerTenantCron('deleteOldEmailDrafts', deleteOldEmailDrafts);

/**
 * Run every night at 5 AM.
 */
export async function deleteOldEmailDrafts() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    const hour = now.getHours();

    // between 5 and 6 AM
    if (hour !== 5 && STAMHOOFD.environment !== 'development') {
        return;
    }

    // Clear old email drafts older than 7 days
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const result = await Email.delete()
        .where('status', EmailStatus.Draft)
        .where('createdAt', '<', sevenDaysAgo)
        .where('updatedAt', '<', sevenDaysAgo)
        .where('sentAt', null);

    logger.emit({
        severityNumber: SeverityNumber.DEBUG,
        body: 'Deleted old email drafts',
        attributes: { affectedRows: result.affectedRows },
    });

    lastRunDate = now.getDate();
}
