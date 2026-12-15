import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        // The conversion is covered directly by LegacyBillingConverter.test.ts
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    // Imported dynamically so the migration loader does not need to resolve the helper at link time.
    const { runConversion } = await import('../helpers/LegacyBillingConverter.js');
    await runConversion();
});
