import { Member, Organization } from '@stamhoofd/models';
import { DeletionLogService } from '../services/DeletionLogService.js';
import { MemberDeletionService } from '../services/MemberDeletionService.js';
import { OrganizationAnonymizationService } from '../services/OrganizationAnonymizationService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

let lastRunDate: number | null = null;

registerTenantCron('replayDeletionLog', replayDeletionLogCron);

/**
 * Runs every night at 3 AM.
 */
async function replayDeletionLogCron() {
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
    await replayDeletionLog(now);
}

/**
 * Deleted members and anonymized organizations come back when a database backup is restored.
 * This deletes them again.
 */
export async function replayDeletionLog(now: Date) {
    const keepAfter = new Date(now.getTime() - DeletionLogService.keepDays * 24 * 60 * 60 * 1000);
    const memberIds: string[] = [];

    for (const entry of await DeletionLogService.getAll()) {
        if (entry.deletedAt < keepAfter) {
            await DeletionLogService.remove(entry);
            continue;
        }

        if (entry.type === 'member') {
            memberIds.push(entry.id);
            continue;
        }

        try {
            const organization = await Organization.getByID(entry.id);
            if (organization && !organization.anonymizedAt) {
                console.warn('Anonymizing restored organization again', entry.id);
                await OrganizationAnonymizationService.anonymize(organization);
            }
        } catch (e) {
            console.error('Failed to anonymize restored organization', entry.id, e);
        }
    }

    for (let i = 0; i < memberIds.length; i += 500) {
        const restored = await Member.select('id')
            .where('id', memberIds.slice(i, i + 500))
            .fetch();

        for (const { id } of restored) {
            try {
                const member = await Member.getByIdWithUsersAndRegistrations(id);
                if (member) {
                    console.warn('Deleting restored member again', id);
                    await MemberDeletionService.delete([member]);
                }
            } catch (e) {
                console.error('Failed to delete restored member', id, e);
            }
        }
    }
}
