import { logs, SeverityNumber } from '@opentelemetry/api';
import { Database, Migration } from '@stamhoofd/node-database';

const logger = logs.getLogger('@stamhoofd/models');

/**
 * If the charset of the leads table is not converted this results
 * in foreign keys constraint errors in other migrations.
 *
 * todo: will we keep the leads table after the migration?
 */
export default new Migration(async () => {
    if (
        STAMHOOFD.userMode === 'platform' &&
        (STAMHOOFD.environment === 'production' || STAMHOOFD.environment === 'staging')
    ) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skipped update leads charset for userMode platform in production.',
        });
        return Promise.resolve();
    }

    const hasTable = await tableExists('leads');
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Has leads table: ' + hasTable });

    if (hasTable) {
        await convertTable('leads');
    }

    return Promise.resolve();
});

async function tableExists(tableName: string): Promise<boolean> {
    const [rows] = await Database.select(
        `
        SELECT COUNT(*) as count
        FROM information_schema.tables
        WHERE table_schema = DATABASE()
        AND table_name = ?
        `,
        [tableName],
    );

    const count = rows[0]['']['count'];

    if (typeof count !== 'number') {
        throw new Error('count is not a number');
    }

    return count > 0;
}

async function convertTable(name: string): Promise<void> {
    await Database.beginTransaction(async () => {
        await Database.statement('set foreign_key_checks=0;');

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Start converting table charset',
        });
        await Database.statement(
            'ALTER TABLE `' +
                name +
                '` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;',
        );

        await Database.statement('set foreign_key_checks=1;');
    });
}
