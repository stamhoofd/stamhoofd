import { BelcotaxDailyService } from '../services/belcotax/BelcotaxDailyService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

let lastRunDate: number | null = null;

registerTenantCron('belcotaxDaily', belcotaxDaily);

/**
 * Runs every night between 2 and 3 AM. Not in development, where it would send to the Belcotax environment that is
 * configured there; "Nu doorsturen" sends on request.
 */
async function belcotaxDaily() {
    const now = new Date();
    if (now.getDate() === lastRunDate) {
        return;
    }
    if (now.getHours() !== 2 || STAMHOOFD.environment === 'development') {
        return;
    }
    lastRunDate = now.getDate();

    await BelcotaxDailyService.run();
}
