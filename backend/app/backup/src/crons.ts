import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import { logs, SeverityNumber } from '@opentelemetry/api';
import { registerCron } from '@stamhoofd/crons';
import type { CronJobResult } from '@stamhoofd/crons';
import {
    backup,
    backupBinlogs,
    cleanBackups,
    cleanBinaryLogBackups,
    fullBackup,
} from './helpers/backup.js';
import { Formatter } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/backend-backup');

const binlogs = new WorkerMetrics('backup_binlogs');
const cleanup = new WorkerMetrics('backup_clean');
let lastFullBackup: { day: string; completed: boolean } | undefined;
const backupStartTime = '02:00';
const backupEndTime = '05:00';

/** A busy queue consumes the day's slot but does not complete the scheduled dump. */
async function createBackups(): Promise<CronJobResult> {
    const now = new Date();
    const day = Formatter.dateIso(now);

    if (lastFullBackup?.day === day) {
        fullBackup.skip();
        return lastFullBackup.completed ? 'already_completed' : 'not_due';
    }

    // Check time
    if (Formatter.timeIso(now) < backupStartTime || Formatter.timeIso(now) > backupEndTime) {
        fullBackup.skip();
        return 'outside_window';
    }

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Creating full backup' });
    const completed = await backup();
    lastFullBackup = { day, completed };
    if (!completed) {
        return 'already_running';
    }
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Full backup created' });
}

/** Check available binlogs on every tick, including when there is nothing to upload. */
async function backupBinLogs(): Promise<void> {
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Backing up binlogs' });
    await binlogs.run(backupBinlogs);
}

let lastClean = new Date(0); // on boot
const cleanInterval = 1000 * 60 * 60 * 4; // every 4 hours

/** Both retention passes must return before the four-hour cooldown starts. */
async function clean(): Promise<CronJobResult> {
    const now = new Date();

    if (now.getTime() - lastClean.getTime() > cleanInterval) {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Cleaning backups' });
        await cleanup.run(async () => {
            await cleanBackups();
            await cleanBinaryLogBackups();
        });
        lastClean = now;
    } else {
        cleanup.skip();
        return 'not_due';
    }
}

registerCron('createBackups', createBackups, { trackObligation: true });
registerCron('backupBinLogs', backupBinLogs, { trackObligation: true });

registerCron('clean', clean, { trackObligation: true });
