import { logs, SeverityNumber } from '@opentelemetry/api';
import { Database, Migration } from '@stamhoofd/node-database';
import { EmailTemplate } from '@stamhoofd/models';
import { promises as fs } from 'fs';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    // Check if total email templates is 0
    const firstEmailTemplate = await EmailTemplate.select()
        .where('organizationId', null)
        .first(false);
    if (firstEmailTemplate) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skipped, email templates already exist',
        });
        return;
    }

    // Insert defaults
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Inserting default email templates' });
    const sqlStatement = await fs.readFile(
        import.meta.dirname + '/data/default-email-templates.sql',
        { encoding: 'utf-8' },
    );
    await Database.statement(sqlStatement);

    // Do something here
    return Promise.resolve();
});
