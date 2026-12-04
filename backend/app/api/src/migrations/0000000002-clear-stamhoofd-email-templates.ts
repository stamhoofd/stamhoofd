import { Migration } from '@stamhoofd/node-database';
import { EmailTemplate } from '@stamhoofd/models';

export default new Migration(async () => {
    if (
        STAMHOOFD.environment !== 'development' &&
        STAMHOOFD.platformName.toLowerCase() !== 'stamhoofd'
    ) {
        Migration.output.log('Skipped');
        return;
    }

    Migration.output.log('Deleting all default email templates');
    await EmailTemplate.delete().where('organizationId', null);
});
