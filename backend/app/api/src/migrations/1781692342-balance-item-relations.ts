import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        // The backfill is covered directly by BalanceItemRelationsBackfiller.test.ts
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    // Imported dynamically so the migration loader does not need to resolve the helper at link time.
    const { backfillBalanceItemRelations } =
        await import('../helpers/BalanceItemRelationsBackfiller.js');
    await backfillBalanceItemRelations();
});
