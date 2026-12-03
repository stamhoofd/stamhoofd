import { registerCron } from '@stamhoofd/crons';
import { EmailAddress } from '@stamhoofd/email';
import { AutomaticDeletionService } from '../services/AutomaticDeletionService.js';

let lastRunDate: number | null = null;

registerCron('deleteOldEmailAddresses', deleteOldEmailAddresses);

/**
 * Bounces, spam complaints and unsubscribes are only kept until 2 years after the last time we
 * tried to email the address. Runs every night at 5 AM.
 */
export async function deleteOldEmailAddresses() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    const hour = now.getHours();

    // between 5 and 6 AM
    if (hour !== 5 && STAMHOOFD.environment !== 'development') {
        return;
    }

    if (await AutomaticDeletionService.isDryRun()) {
        const count = await EmailAddress.countNotAttemptedForTwoYears(now);
        console.log(`[Dry run] Would delete ${count} old email addresses.`);
    } else {
        const deleted = await EmailAddress.deleteNotAttemptedForTwoYears(now);
        console.debug(`Deleted ${deleted} old email addresses.`);
    }

    lastRunDate = now.getDate();
}
