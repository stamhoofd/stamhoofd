import { logs, SeverityNumber } from '@opentelemetry/api';
import { Database, Migration } from '@stamhoofd/node-database';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Adds the indexes the payments table of an organization needs, while the API keeps running.
 *
 * The date indexes contain the same columns as the sort of the table, so MySQL reads the first page
 * from the index instead of sorting all payments of the organization. The status index is for the count
 * and for lists with few results, such as the open transfers.
 */
async function addPaymentIndexes() {
    try {
        // LOCK=NONE makes MySQL fail when it can't add the indexes while payments are being written
        await Database.instance.statement(
            `ALTER TABLE \`payments\`
                ADD INDEX \`organizationId_createdAt_id\` (\`organizationId\`, \`createdAt\`, \`id\`),
                ADD INDEX \`organizationId_paidAt_createdAt_id\` (\`organizationId\`, \`paidAt\`, \`createdAt\`, \`id\`),
                ADD INDEX \`organizationId_status_price\` (\`organizationId\`, \`status\`, \`price\`),
                ALGORITHM=INPLACE, LOCK=NONE`,
        );
    } catch (e) {
        // The migration already added them, or MySQL finished the statement after a restart had already
        // stopped an earlier run of this seed
        if (e.code !== 'ER_DUP_KEYNAME') {
            throw e;
        }
    }
}

/**
 * Only for servers with 1,000 payments or more: the API is stopped while migrations run, and adding these
 * indexes can take minutes. Other servers and tests get them from the migration
 * `1797898072-index-payments`, so this seed can be removed once it has run on all servers.
 */
export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    await addPaymentIndexes();
});
