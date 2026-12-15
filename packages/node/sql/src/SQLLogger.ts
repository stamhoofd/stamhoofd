import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Database } from '@stamhoofd/node-database';

const logger = logs.getLogger('@stamhoofd/node-sql');

class StaticSQLLogger {
    slowQueryThresholdMs: number | null = null;
    explainAllAndLogInefficient = false;

    private async isFullTableScan(query: string, params: any[]): Promise<boolean> {
        // Run an EXPLAIN on the query to see what is going on
        try {
            const explainQuery = 'EXPLAIN ' + query;
            const [explainRows] = await Database.select(explainQuery, params, { nestTables: true });
            return explainRows[0]?.['']?.type === 'ALL';
        } catch {
            const message = 'Error running EXPLAIN on slow query';
            // Driver errors can include SQL and binding values in their messages.
            void reportException('backend.database.explain', new Error(message));
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: message,
            });
        }
        return false;
    }

    async log<T>(queryPromise: Promise<T>, query: string, params: any[]): Promise<T> {
        const timed = this.slowQueryThresholdMs !== null || this.explainAllAndLogInefficient;
        const startTime = timed ? process.hrtime.bigint() : undefined;
        let result: T;
        try {
            result = await queryPromise;
        } catch (error) {
            logger.emit({
                eventName: 'database.query.failed',
                severityNumber: SeverityNumber.ERROR,
            });
            throw error;
        }

        if (startTime === undefined) {
            return result;
        }
        const elapsedTimeMs = Number(process.hrtime.bigint() - startTime) / 1000 / 1000;

        if (this.slowQueryThresholdMs !== null && elapsedTimeMs > this.slowQueryThresholdMs) {
            logger.emit({
                eventName: 'database.query.slow',
                severityNumber: SeverityNumber.WARN,
                attributes: { elapsedMs: elapsedTimeMs },
            });
        }

        if (this.explainAllAndLogInefficient) {
            const fullTableScan = await this.isFullTableScan(query, params);
            if (fullTableScan && (this.slowQueryThresholdMs === null || elapsedTimeMs >= 20)) {
                logger.emit({
                    eventName: 'database.query.full-table-scan',
                    severityNumber: SeverityNumber.WARN,
                    body: 'Detected a full table scan',
                    attributes: { elapsedMs: elapsedTimeMs },
                });
            }
        }

        return result;
    }
}

export const SQLLogger = new StaticSQLLogger();
