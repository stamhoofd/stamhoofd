import { logs, SeverityNumber } from '@opentelemetry/api';
/**
 * Recalculate the hasFutureEvents flag for all organizations.
 *
 * The flag can go stale over time: an event's end date passes without anyone
 * touching the organization, so it keeps reporting future events it no longer
 * has (or vice versa). Recomputing it nightly keeps it accurate.
 */

import { registerTenantCron } from './helpers/registerTenantCron.js';
import { Organization } from '@stamhoofd/models';

const logger = logs.getLogger('@stamhoofd/backend');

let lastRunDate: number | null = null;

registerTenantCron('updateOrganizationFutureEvents', updateOrganizationFutureEvents);

function shouldRun() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return false;
    }

    const hour = now.getHours();

    // between 3 and 5 AM - except in development
    if ((hour < 3 || hour >= 5) && STAMHOOFD.environment !== 'development') {
        return false;
    }

    return true;
}

async function updateOrganizationFutureEvents() {
    if (!shouldRun()) {
        return;
    }

    lastRunDate = new Date().getDate();

    logger.emit({
        severityNumber: SeverityNumber.DEBUG,
        body: 'Updating hasFutureEvents for all organizations',
    });
    await Organization.updateFutureEventsForOrganizations('all');
}
