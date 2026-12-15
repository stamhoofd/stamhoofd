import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { Platform } from '@stamhoofd/models';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    const platform = await Platform.getForEditing();

    if (!platform.config.featureFlags.includes('uitpas')) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Platform does not have the uitpas feature flag, nothing to migrate',
        });
        return;
    }

    // The uitpas (UiTPAS social tariff on webshops) feature flag is now controlled
    // per organization instead of platform-wide. Remove it from the platform config
    // so it no longer implicitly enables the feature for every organization.
    platform.config.featureFlags = platform.config.featureFlags.filter((f) => f !== 'uitpas');
    await platform.save();
    await Platform.clearCache();

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Removed the uitpas feature flag from the platform config',
    });
});
