import { Platform } from '@stamhoofd/models';

/**
 * The automatic deletions (old IP addresses and email addresses, inactive organizations, unused
 * files, deletions that came back with a backup) only run when the platform has this feature flag.
 * Without it they are a dry run: they log what they would do, and delete or email nothing.
 */
export class AutomaticDeletionService {
    static readonly featureFlag = 'automatic-deletions';

    static async isDryRun(): Promise<boolean> {
        // Read from the database and not from the cache of this process: switching the flag off
        // has to stop the deletions of every process
        const platform = await Platform.getForEditing();
        return !platform.config.featureFlags.includes(this.featureFlag);
    }
}
