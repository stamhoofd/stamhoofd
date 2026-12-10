import { sendSuccessHeartbeat } from '@stamhoofd/node-application';
import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import { logs, SeverityNumber } from '@opentelemetry/api';
import { registerCron } from '@stamhoofd/crons';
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
let lastFullBackup: Date | null = null;
const backupStartTime = '02:00';
const backupEndTime = '05:00';

async function createBackups() {
    const now = new Date();

    if (lastFullBackup && Formatter.date(now, true) === Formatter.date(lastFullBackup, true)) {
        fullBackup.skip();
        return;
    }

    // Check time
    if (Formatter.timeIso(now) < backupStartTime || Formatter.timeIso(now) > backupEndTime) {
        fullBackup.skip();
        return;
    }

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Creating full backup' });
    if (!(await backup())) return;

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Full backup created' });
    lastFullBackup = now;
    await sendSuccessHeartbeat(STAMHOOFD.FULL_BACKUP_HEARTBEAT_URL);
}

async function backupBinLogs() {
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Backing up binlogs' });
    if (await binlogs.run(backupBinlogs)) {
        await sendSuccessHeartbeat(STAMHOOFD.BINLOG_BACKUP_HEARTBEAT_URL);
    }
}

let lastClean = new Date(0); // on boot
const cleanInterval = 1000 * 60 * 60 * 4; // every 4 hours

async function clean() {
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
    }
}

registerCron('createBackups', createBackups);
registerCron('backupBinLogs', backupBinLogs);

registerCron('clean', clean);
