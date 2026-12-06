import { AutomaticDeletionService } from '../services/AutomaticDeletionService.js';
import { OrganizationTerminationService } from '../services/OrganizationTerminationService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

let lastRunDate: number | null = null;

registerTenantCron('terminateInactiveOrganizations', terminateInactiveOrganizations);

/**
 * Announces and terminates organizations that are inactive for 2 years, and anonymizes terminated
 * organizations. Runs every night at 4 AM.
 */
export async function terminateInactiveOrganizations() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    const hour = now.getHours();

    // between 4 and 5 AM
    if (hour !== 4 && STAMHOOFD.environment !== 'development') {
        return;
    }

    lastRunDate = now.getDate();
    await OrganizationTerminationService.run(now, {
        dryRun: await AutomaticDeletionService.isDryRun(),
    });
}
