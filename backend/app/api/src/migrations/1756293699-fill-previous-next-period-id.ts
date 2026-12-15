import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { Organization, Platform } from '@stamhoofd/models';
import { RegistrationPeriodService } from '@stamhoofd/models/services/RegistrationPeriodService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment == 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    if (STAMHOOFD.userMode === 'platform') {
        await RegistrationPeriodService.updatePreviousNextPeriods(null);
    } else {
        for await (const organization of Organization.select().all()) {
            await RegistrationPeriodService.updatePreviousNextPeriods(organization.id);
        }
    }
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Updated periods' });

    // Now update platform
    const platform = await Platform.getForEditing();
    await platform.setPreviousPeriodId();
    await platform.save();

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Updated platform' });

    // Do something here
    return Promise.resolve();
});
