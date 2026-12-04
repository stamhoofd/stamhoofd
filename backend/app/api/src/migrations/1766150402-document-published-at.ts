import { Migration } from '@stamhoofd/node-database';
import { DocumentTemplate } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { DocumentStatus } from '@stamhoofd/structures';

export async function initPublishedAtForPublishedDocuments() {
    await SQL.update(DocumentTemplate.table)
        .set('publishedAt', SQL.column('createdAt'))
        .where('publishedAt', null)
        .where('status', DocumentStatus.Published)
        .update();
}

export default new Migration(async () => {
    Migration.output.log('');
    Migration.output.log('Start init published at for published documents.');
    await initPublishedAtForPublishedDocuments();

    return Promise.resolve();
});
