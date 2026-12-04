import { Platform } from '@stamhoofd/models';
import { AutomaticDeletionService } from './AutomaticDeletionService.js';

describe('AutomaticDeletionService', () => {
    async function setFeatureFlag(enabled: boolean) {
        const platform = await Platform.getForEditing();
        platform.config.featureFlags = platform.config.featureFlags.filter(
            (flag) => flag !== AutomaticDeletionService.featureFlag,
        );
        if (enabled) {
            platform.config.featureFlags.push(AutomaticDeletionService.featureFlag);
        }
        await platform.save();
    }

    afterEach(async () => {
        await setFeatureFlag(false);
    });

    test('is a dry run until the platform has the feature flag', async () => {
        expect(await AutomaticDeletionService.isDryRun()).toBe(true);

        await setFeatureFlag(true);
        expect(await AutomaticDeletionService.isDryRun()).toBe(false);

        await setFeatureFlag(false);
        expect(await AutomaticDeletionService.isDryRun()).toBe(true);
    });
});
