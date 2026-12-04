import { Migration } from '@stamhoofd/node-database';
import { Organization, Platform } from '@stamhoofd/models';
import { RegistrationPeriodService } from '@stamhoofd/models/services/RegistrationPeriodService.js';

export default new Migration(async () => {
    if (STAMHOOFD.environment == 'test') {
        Migration.output.log('skipped in tests');
        return;
    }

    Migration.output.log('');

    if (STAMHOOFD.userMode === 'platform') {
        await RegistrationPeriodService.updatePreviousNextPeriods(null);
    } else {
        for await (const organization of Organization.select().all()) {
            await RegistrationPeriodService.updatePreviousNextPeriods(organization.id);
        }
    }
    Migration.output.log('Updated periods');

    // Now update platform
    const platform = await Platform.getForEditing();
    await platform.setPreviousPeriodId();
    await platform.save();

    Migration.output.log('Updated platform');

    // Do something here
    return Promise.resolve();
});
