import { Database, Migration } from '@stamhoofd/node-database';

/**
 * Adds the indexes for the payments table of an organization on servers with few payments and in tests.
 *
 * Other servers get the same indexes from the seed `1797893666-index-payments`: the API is stopped while
 * migrations run, and adding indexes to a large table can take minutes.
 */
export default new Migration(async () => {
    if (STAMHOOFD.environment !== 'test') {
        const [payments] = await Database.select('SELECT `id` FROM `payments` LIMIT 1000');
        if (payments.length >= 1000) {
            return;
        }
    }

    try {
        await Database.statement(
            `ALTER TABLE \`payments\`
                ADD INDEX \`organizationId_createdAt_id\` (\`organizationId\`, \`createdAt\`, \`id\`),
                ADD INDEX \`organizationId_paidAt_createdAt_id\` (\`organizationId\`, \`paidAt\`, \`createdAt\`, \`id\`),
                ADD INDEX \`organizationId_status_price\` (\`organizationId\`, \`status\`, \`price\`)`,
        );
    } catch (e) {
        // The seed already added them, or MySQL finished the statement after the API stopped during an earlier
        // run, before the migration was marked as executed
        if (e.code !== 'ER_DUP_KEYNAME') {
            throw e;
        }
    }
});
