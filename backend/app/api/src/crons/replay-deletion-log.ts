import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { Member, Organization } from '@stamhoofd/models';
import { AutomaticDeletionService } from '../services/AutomaticDeletionService.js';
import { DeletionLogService } from '../services/DeletionLogService.js';
import { MemberDeletionService } from '../services/MemberDeletionService.js';
import { OrganizationAnonymizationService } from '../services/OrganizationAnonymizationService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

const logger = logs.getLogger('@stamhoofd/backend');

let lastRunDate: number | null = null;

registerTenantCron('replayDeletionLog', replayDeletionLogCron);

/**
 * Runs every night at 3 AM.
 */
export async function replayDeletionLogCron() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    const hour = now.getHours();

    // between 3 and 4 AM
    if (hour !== 3 && STAMHOOFD.environment !== 'development') {
        return;
    }

    lastRunDate = now.getDate();
    await replayDeletionLog(now, { dryRun: await AutomaticDeletionService.isDryRun() });
}

/**
 * Deleted members and anonymized organizations come back when a database backup is restored.
 * This deletes them again. A dry run only logs what it would delete.
 */
export async function replayDeletionLog(now: Date, options: { dryRun?: boolean } = {}) {
    const keepAfter = new Date(now.getTime() - DeletionLogService.keepDays * 24 * 60 * 60 * 1000);
    const memberIds: string[] = [];

    for (const entry of await DeletionLogService.getAll()) {
        if (entry.deletedAt < keepAfter) {
            if (!options.dryRun) {
                await DeletionLogService.remove(entry);
            }
            continue;
        }

        if (entry.type === 'member') {
            memberIds.push(entry.id);
            continue;
        }

        try {
            const organization = await Organization.getByID(entry.id);
            if (organization && !organization.anonymizedAt) {
                if (options.dryRun) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: '[Dry run] Would anonymize restored organization again',
                    });
                    continue;
                }
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Anonymizing restored organization again',
                });
                await OrganizationAnonymizationService.anonymize(organization);
            }
        } catch (e) {
            void reportException('backend.deletion_log.anonymize_organization', e);
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Failed to anonymize restored organization',
                attributes: { errorType: errorDiagnostics(e).errorType },
            });
        }
    }

    for (let i = 0; i < memberIds.length; i += 500) {
        const restored = await Member.select('id')
            .where('id', memberIds.slice(i, i + 500))
            .fetch();

        for (const { id } of restored) {
            if (options.dryRun) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: '[Dry run] Would delete restored member again',
                });
                continue;
            }

            try {
                const member = await Member.getByIdWithUsersAndRegistrations(id);
                if (member) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Deleting restored member again',
                    });
                    await MemberDeletionService.delete([member]);
                }
            } catch (e) {
                void reportException('backend.deletion_log.delete_member', e);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to delete restored member',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
        }
    }
}
