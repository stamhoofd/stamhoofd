import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { AuditLog } from '@stamhoofd/models';
import { Database, DatabaseInstance, Migration } from '@stamhoofd/node-database';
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
    let deadlocks = 0;
    let skippedError: unknown;
    // A set, because a batch is read again after a deadlock
    const skippedIds = new Set<string>();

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
            } catch (error) {
                skippedError ??= error;
                skippedIds.add(row[AuditLog.table]['id'] as string);
            }
        }

        // One commit per batch is a lot faster than one per log
        try {
            await Database.beginTransaction(async () => {
                for (const log of changed) {
                    await log.save();
                }
            });
        } catch (error) {
            // Deleting a user or organization also updates its logs. MySQL rolled this batch back: read it again
            if (DatabaseInstance.isDeadlockError(error) && deadlocks < 3) {
                deadlocks++;
                continue;
            }
            throw error;
        }
        deadlocks = 0;
        updated += changed.length;
        lastId = rows[rows.length - 1][AuditLog.table]['id'] as string;
    }

    if (skippedIds.size > 0) {
        void reportException({
            error: new Error('Audit logs that can contain sensitive values cannot be read'),
            boundary: 'backend.seed.remove_audit_log_sensitive_values',
            logger,
            body: 'Skipped audit logs that cannot be read',
            attributes: {
                count: skippedIds.size,
                auditLogIds: [...skippedIds].slice(0, 100),
                errorType: errorDiagnostics(skippedError).errorType,
            },
        });
    }

    return { updated, skipped: skippedIds.size };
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
