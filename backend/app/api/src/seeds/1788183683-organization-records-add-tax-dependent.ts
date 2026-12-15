import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { Group, Organization, Platform } from '@stamhoofd/models';
import { SeedTools } from '../helpers/SeedTools.js';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    // for these platforms the data for tax certificates should always be on
    if (['keeo', 'ravot'].includes(STAMHOOFD.platformName.toLowerCase())) {
        const platform = await Platform.getForEditing();
        platform.config.recordsConfiguration.taxCertificates = true;
        await platform.save();
        await Platform.clearCache();

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Enabled tax certificate data on the platform',
        });
        return;
    }

    if (STAMHOOFD.userMode === 'platform') {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skipped enabling tax certificate data for this deployment',
        });
        return;
    }

    await SeedTools.loop({
        query: Organization.select(),
        batchSize: 100,
        action: async (organization) => {
            if (organization.meta.recordsConfiguration.nationalRegisterNumber) {
                organization.meta.recordsConfiguration.taxCertificates = true;

                await organization.save({
                    skipMarkSaved: true,
                    skipSendEvents: true,
                });
            } else {
                // Groups inherit the setting from the organization, so they only matter while the
                // organization itself asks nothing
                const groups = await Group.select()
                    .where('organizationId', organization.id)
                    .where('deletedAt', null)
                    .fetch();

                for (const group of groups) {
                    if (!group.settings.recordsConfiguration.nationalRegisterNumber) {
                        continue;
                    }

                    group.settings.recordsConfiguration.taxCertificates = true;
                    await group.save();
                }
            }
        },
    });

    return Promise.resolve();
});
