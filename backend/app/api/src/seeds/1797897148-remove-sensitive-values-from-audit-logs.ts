import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { AuditLog } from '@stamhoofd/models';
import { Database, Migration } from '@stamhoofd/node-database';
import {
    QueryableModel,
    scalarToSQLExpression,
    SQL,
    SQLWhereLike,
    SQLWhereOr,
} from '@stamhoofd/node-sql';
import {
    getCensoredPatchList,
    hasCensoredValues,
    memberDetailsLogTypes,
} from '../audit-logs/censoredPatchItems.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Removes the security codes of members and the national register numbers of members and parents that were
 * stored in the changes of audit logs. Can be run again: logs without these values are not saved.
 *
 * Crons wait for this seed, so it goes through the table only once and does not count the rows first.
 */
async function removeSensitiveValuesFromAuditLogs() {
    const batchSize = 500;
    let lastId = '';
    let updated = 0;
    let skipped = 0;

    while (true) {
        if (QueryableModel.shutdownMigrations) {
            throw new Error('Stopping migration gracefully');
        }

        const rows = await SQL.select(SQL.wildcard(AuditLog.table))
            .from(SQL.table(AuditLog.table))
            .where(SQL.column('id'), '>', lastId)
            .where(SQL.column('type'), memberDetailsLogTypes)
            .where(
                new SQLWhereOr([
                    new SQLWhereLike(
                        SQL.column(AuditLog.table, 'patchList'),
                        scalarToSQLExpression('%securityCode%'),
                    ),
                    new SQLWhereLike(
                        SQL.column(AuditLog.table, 'patchList'),
                        scalarToSQLExpression('%nationalRegisterNumber%'),
                    ),
                ]),
            )
            .orderBy(SQL.column('id'))
            .limit(batchSize)
            .fetch();

        if (rows.length === 0) {
            break;
        }

        const changed: AuditLog[] = [];
        for (const row of rows) {
            // One by one: a row that can't be decoded doesn't stop the others
            try {
                const log = AuditLog.fromRow(row[AuditLog.table]);
                if (log && hasCensoredValues(log)) {
                    log.patchList = getCensoredPatchList(log);
                    changed.push(log);
                }
            } catch {
                skipped++;
            }
        }

        // One commit per batch is a lot faster than one per log
        await Database.beginTransaction(async () => {
            for (const log of changed) {
                await log.save();
            }
        });
        updated += changed.length;
        lastId = rows[rows.length - 1][AuditLog.table]['id'] as string;
    }

    if (skipped > 0) {
        void reportException({
            error: new Error('Audit logs that can contain sensitive values cannot be read'),
            boundary: 'backend.seed.remove_audit_log_sensitive_values',
            logger,
            body: 'Skipped audit logs that cannot be read',
            attributes: { count: skipped },
        });
    }

    return { updated, skipped };
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    const { updated } = await removeSensitiveValuesFromAuditLogs();
    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Removed sensitive values from audit logs',
        attributes: { count: updated },
    });
});
