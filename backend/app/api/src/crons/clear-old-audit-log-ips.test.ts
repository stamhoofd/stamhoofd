import { Database } from '@stamhoofd/node-database';
import { AuditLog } from '@stamhoofd/models';
import { clearAuditLogIpsOlderThanTwoYears } from './clear-old-audit-log-ips.js';

const DAY = 24 * 60 * 60 * 1000;

describe('cron.clear-old-audit-log-ips', () => {
    async function createLog(createdAt: Date) {
        const log = new AuditLog();
        log.organizationId = null;
        log.description = 'Test';
        log.ip = '203.0.113.5';
        await log.save();

        await Database.update('UPDATE `audit_logs` SET `createdAt` = ? WHERE `id` = ?', [
            createdAt,
            log.id,
        ]);
        return log;
    }

    test('clears the IP address of audit logs older than 2 years and keeps the log', async () => {
        const now = new Date();
        const oldLog = await createLog(new Date(now.getTime() - 2 * 366 * DAY));
        const recentLog = await createLog(new Date(now.getTime() - 700 * DAY));

        await clearAuditLogIpsOlderThanTwoYears(now);

        const savedOldLog = (await AuditLog.getByID(oldLog.id))!;
        expect(savedOldLog.ip).toBeNull();
        expect(savedOldLog.description).toBe('Test');
        expect((await AuditLog.getByID(recentLog.id))!.ip).toBe('203.0.113.5');
    });

    test('a dry run counts the audit logs and keeps their IP address', async () => {
        const now = new Date();
        await clearAuditLogIpsOlderThanTwoYears(now);
        const oldLog = await createLog(new Date(now.getTime() - 2 * 366 * DAY));
        await createLog(new Date(now.getTime() - 700 * DAY));

        expect(await clearAuditLogIpsOlderThanTwoYears(now, { dryRun: true })).toBe(1);

        expect((await AuditLog.getByID(oldLog.id))!.ip).toBe('203.0.113.5');
    });
});
