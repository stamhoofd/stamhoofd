import { logs, SeverityNumber } from '@opentelemetry/api';
import { AutomaticDeletionService } from '../services/AutomaticDeletionService.js';
import { UploadedFileService } from '../services/UploadedFileService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

const logger = logs.getLogger('@stamhoofd/backend');

let lastRunDate: number | null = null;

registerTenantCron('deleteUnusedUploadedFiles', deleteUnusedUploadedFilesCron);

/**
 * Runs every night at 5 AM, after the crons that delete members and anonymize organizations.
 */
export async function deleteUnusedUploadedFilesCron() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    const hour = now.getHours();

    // between 5 and 6 AM
    if (hour !== 5 && STAMHOOFD.environment !== 'development') {
        return;
    }

    await deleteUnusedUploadedFiles(now, { dryRun: await AutomaticDeletionService.isDryRun() });
    lastRunDate = now.getDate();
}

/**
 * A dry run still updates which resources refer to which files, otherwise it can't tell which files
 * are unused. It only logs the files it would delete.
 */
export async function deleteUnusedUploadedFiles(now: Date, options: { dryRun?: boolean } = {}) {
    await UploadedFileService.checkReferences();
    await UploadedFileService.deleteReferencesOfDeletedResources();
    const deleted = await UploadedFileService.deleteUnusedFiles(now, options);
    if (options.dryRun) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: '[Dry run] Would delete unused uploaded files',
            attributes: { count: deleted },
        });
    } else {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Deleted unused uploaded files',
            attributes: { count: deleted },
        });
    }
}
