import { UploadedFileService } from '../services/UploadedFileService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

let lastRunDate: number | null = null;

registerTenantCron('deleteUnusedUploadedFiles', deleteUnusedUploadedFilesCron);

/**
 * Runs every night at 5 AM, after the crons that delete members and anonymize organizations.
 */
async function deleteUnusedUploadedFilesCron() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    const hour = now.getHours();

    // between 5 and 6 AM
    if (hour !== 5 && STAMHOOFD.environment !== 'development') {
        return;
    }

    await deleteUnusedUploadedFiles(now);
    lastRunDate = now.getDate();
}

export async function deleteUnusedUploadedFiles(now: Date) {
    await UploadedFileService.checkReferences();
    await UploadedFileService.deleteReferencesOfDeletedResources();
    const deleted = await UploadedFileService.deleteUnusedFiles(now);
    console.debug(`Deleted ${deleted} unused uploaded files.`);
}
