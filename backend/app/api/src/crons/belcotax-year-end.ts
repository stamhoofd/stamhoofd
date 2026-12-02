import { BelcotaxYearEndService } from '../services/belcotax/BelcotaxYearEndService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

let lastRunDate: number | null = null;

registerTenantCron('belcotaxYearEnd', belcotaxYearEnd);

/**
 * Checks every night between 3 and 4 AM. Every template is only closed once, so also a night that was missed on
 * 1 March is caught up.
 */
async function belcotaxYearEnd() {
    const now = new Date();
    if (now.getDate() === lastRunDate) {
        return;
    }
    if (now.getHours() !== 3 && STAMHOOFD.environment !== 'development') {
        return;
    }
    lastRunDate = now.getDate();

    await BelcotaxYearEndService.run(now);
}
