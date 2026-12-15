import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { Webshop } from '@stamhoofd/models';
import { SeedTools } from '../helpers/SeedTools.js';

const logger = logs.getLogger('@stamhoofd/backend');

export async function startWebshopRecordsConfigurationMigration() {
    let realSave = 0;

    const result = await SeedTools.loop({
        batchSize: 100,
        query: Webshop.select(),
        useTransactionPerBatch: true,
        action: async (webshop: Webshop) => {
            if (
                await webshop.save({
                    skipMarkSaved: true,
                    skipSendEvents: true,
                })
            ) {
                realSave += 1;
            }
        },
    });
    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body:
            'Successfully fetched and saved ' +
            realSave +
            ' webshops of ' +
            result.total +
            ' looped webshops',
    });
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    if (STAMHOOFD.platformName.toLowerCase() !== 'stamhoofd') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Skipped for this deployment' });
        return;
    }

    await startWebshopRecordsConfigurationMigration();
});
