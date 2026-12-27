import { logs, SeverityNumber } from '@opentelemetry/api';
import { AttendanceService } from '../services/AttendanceService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

const logger = logs.getLogger('@stamhoofd/backend');

let lastRunDate: number | null = null;

registerTenantCron('clearOldAttendanceReasons', clearOldAttendanceReasons);

/**
 * The reason why a member is absent is only kept for a year after the event. Runs every night at 4 AM.
 */
export async function clearOldAttendanceReasons() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    if (now.getHours() !== 4 && STAMHOOFD.environment !== 'development') {
        return;
    }

    const cleared = await AttendanceService.clearOldReasons(now);
    logger.emit({
        severityNumber: SeverityNumber.DEBUG,
        body: 'Cleared old attendance reasons',
        attributes: { count: cleared },
    });

    lastRunDate = now.getDate();
}
