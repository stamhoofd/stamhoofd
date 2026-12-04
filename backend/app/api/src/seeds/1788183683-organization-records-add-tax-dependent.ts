import { Migration } from '@stamhoofd/node-database';
import { Group, Organization, Platform } from '@stamhoofd/models';
import { SeedTools } from '../helpers/SeedTools.js';

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        Migration.output.log('skipped in tests');
        return;
    }

    // for these platforms the data for tax certificates should always be on
    if (['keeo', 'ravot'].includes(STAMHOOFD.platformName.toLowerCase())) {
        const platform = await Platform.getForEditing();
        platform.config.recordsConfiguration.taxCertificates = true;
        await platform.save();
        await Platform.clearCache();

        Migration.output.log(
            'Enabled tax certificate data on the platform: ' + STAMHOOFD.platformName,
        );
        return;
    }

    if (STAMHOOFD.userMode === 'platform') {
        Migration.output.log(
            'Skipped seed organization-records-add-tax-dependent for platform: ' +
                STAMHOOFD.platformName,
        );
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
