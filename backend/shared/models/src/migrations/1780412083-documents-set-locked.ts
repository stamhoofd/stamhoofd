import { logs, SeverityNumber } from '@opentelemetry/api';
import { Database, Migration } from '@stamhoofd/node-database';

const logger = logs.getLogger('@stamhoofd/models');

export default new Migration(async () => {
    if (STAMHOOFD.userMode === 'platform') {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skipped set documents locked for userMode platform.',
        });
        return Promise.resolve();
    }

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Start locking document templates.' });
    await Database.statement(
        `update document_templates set isLocked = 1 where status = 'Published';`,
    );

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Start locking documents.' });
    await Database.statement(`update documents set isLocked = 1 where status = 'Published';`);

    return Promise.resolve();
});
