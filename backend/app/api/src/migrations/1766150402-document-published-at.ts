import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { DocumentTemplate } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { DocumentStatus } from '@stamhoofd/structures';

const logger = logs.getLogger('@stamhoofd/backend');

export async function initPublishedAtForPublishedDocuments() {
    await SQL.update(DocumentTemplate.table)
        .set('publishedAt', SQL.column('createdAt'))
        .where('publishedAt', null)
        .where('status', DocumentStatus.Published)
        .update();
}

export default new Migration(async () => {
    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Start init published at for published documents.',
    });
    await initPublishedAtForPublishedDocuments();

    return Promise.resolve();
});
