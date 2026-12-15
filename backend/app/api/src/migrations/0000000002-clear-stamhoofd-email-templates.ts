import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { EmailTemplate } from '@stamhoofd/models';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (
        STAMHOOFD.environment !== 'development' &&
        STAMHOOFD.platformName.toLowerCase() !== 'stamhoofd'
    ) {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Skipped' });
        return;
    }

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Deleting all default email templates',
    });
    await EmailTemplate.delete().where('organizationId', null);
});
