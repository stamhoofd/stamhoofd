import { Database, Migration } from '@stamhoofd/node-database';

export default new Migration(async () => {
    Migration.output.log('');

    if (STAMHOOFD.userMode === 'platform') {
        Migration.output.log('Skipped set documents locked for userMode platform.');
        return Promise.resolve();
    }

    Migration.output.log('Start locking document templates.');
    await Database.statement(
        `update document_templates set isLocked = 1 where status = 'Published';`,
    );

    Migration.output.log('Start locking documents.');
    await Database.statement(`update documents set isLocked = 1 where status = 'Published';`);

    return Promise.resolve();
});
